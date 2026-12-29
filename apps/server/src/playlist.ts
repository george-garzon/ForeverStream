import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PlayOrder } from "./config.js";
import type { Library, LibraryItem } from "./library.js";

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const dateOf = (i: LibraryItem) => Date.parse(i.originalDate ?? i.addedAt) || 0;

interface PlaylistState {
  rotation: string[];
  index: number;
  queue: string[];
  recent: string[];
  current: { id: string; positionSec: number } | null;
  /** The order and schedule block the rotation was made for. Saved, so a restart carries on in it. */
  builtFor: string | null;
}

/**
 * Decides what plays next. Order of priority: the manual queue, then a vote winner, then the rotation.
 * The rotation is rebuilt when it runs out (that is the loop) or when the order setting changes.
 */
export class Playlist {
  private state: PlaylistState = { rotation: [], index: 0, queue: [], recent: [], current: null, builtFor: null };
  private file: string;
  /** A schedule block on air: only its videos play, in its own order. */
  private block: { key: string; filter: (i: LibraryItem) => boolean; order: PlayOrder | null } | null = null;
  voteWinner: string | null = null;

  constructor(private library: Library, dataDir: string, private getOrder: () => PlayOrder, private getRepeatGap: () => number) {
    this.file = path.join(dataDir, "playlist.json");
    if (existsSync(this.file)) {
      try {
        this.state = { ...this.state, ...JSON.parse(readFileSync(this.file, "utf8")) };
      } catch {
        /* start fresh */
      }
    }
  }

  get queue(): string[] {
    return this.state.queue;
  }

  /** Where playback was when the server last stopped, so it can resume. */
  get resumePoint(): { id: string; positionSec: number } | null {
    return this.state.current;
  }

  savePosition(id: string, positionSec: number): void {
    this.state.current = { id, positionSec: Math.max(0, Math.floor(positionSec)) };
    this.persist();
  }

  enqueue(id: string): void {
    if (!this.library.get(id)) throw new Error("Not found");
    this.state.queue.push(id);
    this.persist();
  }

  dequeue(index: number): void {
    this.state.queue.splice(index, 1);
    this.persist();
  }

  /** Set or clear the schedule block. The rotation is rebuilt for it before the next video. */
  setBlock(block: { key: string; filter: (i: LibraryItem) => boolean; order: PlayOrder | null } | null): void {
    if ((block?.key ?? null) === (this.block?.key ?? null)) {
      this.block = block;
      return;
    }
    this.block = block;
    // After a restart the saved rotation may already be this block's.
    if (this.state.builtFor !== this.buildKey || this.state.rotation.length === 0) this.rebuild();
  }

  private get order(): PlayOrder {
    return this.block?.order ?? this.getOrder();
  }

  private get buildKey(): string {
    return `${this.order}|${this.block?.key ?? ""}`;
  }

  /** Videos the rotation draws from: the block's, or the whole library when there's no block or it has none. */
  private pool(): LibraryItem[] {
    const all = this.library.playable();
    if (!this.block) return all;
    const some = all.filter(this.block.filter);
    return some.length ? some : all;
  }

  /** Rebuild the rotation. With `afterId`, carry on from just after that item instead of the start. */
  rebuild(afterId?: string): void {
    const order = this.order;
    const items = this.pool();
    let ids: string[];
    switch (order) {
      case "newest":
        ids = [...items].sort((a, b) => dateOf(b) - dateOf(a)).map((i) => i.id);
        break;
      case "shuffle":
        ids = shuffle(items).map((i) => i.id);
        break;
      case "smart-shuffle": {
        // Least recently played first, with a little randomness inside each band.
        const sorted = shuffle(items).sort((a, b) => (Date.parse(a.lastPlayedAt ?? "") || 0) - (Date.parse(b.lastPlayedAt ?? "") || 0));
        ids = sorted.map((i) => i.id);
        break;
      }
      default:
        ids = [...items].sort((a, b) => dateOf(a) - dateOf(b)).map((i) => i.id);
    }
    this.state.rotation = ids;
    const at = afterId ? ids.indexOf(afterId) : -1;
    this.state.index = at >= 0 && order !== "shuffle" && order !== "smart-shuffle" ? at + 1 : 0;
    this.state.builtFor = this.buildKey;
    this.persist();
  }

  /** Take in videos added or lost by a scan, without starting a shuffled rotation over. */
  refresh(playingId?: string): void {
    const order = this.order;
    if (this.state.builtFor !== this.buildKey || (order !== "shuffle" && order !== "smart-shuffle")) {
      this.rebuild(playingId ?? this.state.current?.id);
      return;
    }
    const inRotation = new Set(this.state.rotation);
    for (const item of this.pool()) {
      if (inRotation.has(item.id)) continue;
      const left = this.state.rotation.length - this.state.index;
      this.state.rotation.splice(this.state.index + Math.floor(Math.random() * (left + 1)), 0, item.id);
    }
    this.persist();
  }

  private ensureRotation(): void {
    if (this.state.builtFor !== this.buildKey || this.state.rotation.length === 0) this.rebuild(this.state.current?.id);
  }

  private isPlayable(id: string): boolean {
    const item = this.library.get(id);
    return !!item && item.enabled && !item.error && item.durationSec > 0;
  }

  private tooRecent(id: string): boolean {
    const gap = Math.floor(this.pool().length * this.getRepeatGap());
    return gap > 0 && this.state.recent.slice(-gap).includes(id);
  }

  /** Look ahead without consuming. */
  peek(): LibraryItem | null {
    for (const id of this.state.queue) if (this.isPlayable(id)) return this.library.get(id)!;
    if (this.voteWinner && this.isPlayable(this.voteWinner)) return this.library.get(this.voteWinner)!;
    this.ensureRotation();
    const { rotation, index } = this.state;
    for (let k = 0; k < rotation.length; k++) {
      const id = rotation[(index + k) % rotation.length];
      if (this.isPlayable(id)) return this.library.get(id)!;
    }
    return null;
  }

  /** Take the next item and advance. */
  next(): LibraryItem | null {
    while (this.state.queue.length) {
      const id = this.state.queue.shift()!;
      if (this.isPlayable(id)) return this.took(id);
    }
    if (this.voteWinner) {
      const id = this.voteWinner;
      this.voteWinner = null;
      if (this.isPlayable(id)) return this.took(id);
    }
    this.ensureRotation();
    for (let attempts = 0; attempts < 2; attempts++) {
      const { rotation } = this.state;
      while (this.state.index < rotation.length) {
        const id = rotation[this.state.index++];
        // On the second pass, take anything playable rather than stop the stream over repeats.
        if (this.isPlayable(id) && (attempts > 0 || this.order !== "smart-shuffle" || !this.tooRecent(id) || rotation.length < 3)) {
          return this.took(id);
        }
      }
      this.rebuild(); // end of the library: loop around
    }
    return null;
  }

  /** Random playable candidates for a chat vote, excluding the given id. */
  candidates(count: number, exclude: string | null): LibraryItem[] {
    return shuffle(this.library.playable().filter((i) => i.id !== exclude)).slice(0, count);
  }

  private took(id: string): LibraryItem {
    this.state.recent.push(id);
    this.state.recent = this.state.recent.slice(-500);
    this.persist();
    return this.library.get(id)!;
  }

  private persist(): void {
    writeFileSync(this.file, JSON.stringify(this.state));
  }
}
