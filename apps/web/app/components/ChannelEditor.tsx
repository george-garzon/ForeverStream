"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import type { Channel, Video } from "../channels";
import { postJson } from "../post-json";

const PAGE = 50;
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });

const count = (n: number) => `${n} video${n === 1 ? "" : "s"}`;

/** Where a hosted customer sets up /channel/<name> and sorts their videos. */
export function ChannelEditor({ channel, videos, collections }: { channel: Channel | null; videos: Video[]; collections: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [slug, setSlug] = useState(channel?.slug ?? "");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState("");
  const busy = sending || refreshing;

  async function send(body: object, message: string): Promise<boolean> {
    setSending(true);
    setError("");
    setDone("");
    try {
      await postJson("/api/account/channel", body);
      startRefresh(() => router.refresh());
      setDone(message);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setSending(false);
    }
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void send({
      action: "save", slug, name: f.get("name"), about: f.get("about"), links: String(f.get("links")).split("\n"),
      published: f.get("published") === "on", showNew: f.get("showNew") === "on",
    }, "Saved.");
  }
  async function addCollection(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = new FormData(form).get("collection");
    if (await send({ action: "add-collection", name }, `Added ${name}.`)) form.reset();
  }
  function rename(action: "rename-collection" | "rename-video", id: string, old: string) {
    const next = window.prompt(action === "rename-video" ? "Video title" : "Collection name", old)?.trim();
    if (next && next !== old) void send({ action, id, name: next, title: next }, "Renamed.");
  }

  const matches = videos.filter((v) =>
    v.title.toLowerCase().includes(search.trim().toLowerCase()) &&
    (filter === "all" || (filter === "hidden" ? !v.shown : filter === "loose" ? !v.collections.length : v.collections.includes(filter))));
  const pages = Math.max(1, Math.ceil(matches.length / PAGE));
  const at = Math.min(page, pages - 1);
  const visible = matches.slice(at * PAGE, (at + 1) * PAGE);
  // Only what the current search shows can be changed, so nothing out of sight is touched.
  const chosen = matches.filter((v) => picked.has(v.id)).map((v) => v.id);
  const allPicked = matches.length > 0 && chosen.length === matches.length;
  const into = collections.find((c) => c.id === target) ?? collections[0];
  const nameOf = (id: string) => collections.find((c) => c.id === id)?.name ?? "";
  const some = count(chosen.length);
  const pick = (id: string, on: boolean) => setPicked((old) => {
    const next = new Set(old);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });

  return (
    <div className="container ch ch-edit tone-blue">
      <a className="ch-back" href="/account">Your account</a>
      <header className="ch-head">
        <h1>Your channel page</h1>
        <p>A public page with the videos we store for you.</p>
        {channel && <a className="btn btn-secondary btn-sm" href={`/channel/${channel.slug}`}>{channel.published ? "Open page" : "Preview page"}</a>}
      </header>

      <form className="card field ch-form" onSubmit={save}>
        <div className="field-row">
          <label className="field"><span>Channel name</span><input name="name" defaultValue={channel?.name} maxLength={60} required /></label>
          <label className="field">
            <span>Address</span>
            <input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, "-"))} maxLength={40} autoCapitalize="none" spellCheck={false} required aria-describedby="address-hint" />
          </label>
        </div>
        <p className="field-hint" id="address-hint">Your page is at /channel/{slug || "your-name"}.{channel && slug !== channel.slug && " Links to the old address will stop working."}</p>
        <label className="field"><span>About</span><textarea name="about" rows={2} maxLength={500} defaultValue={channel?.about} /></label>
        <label className="field"><span>Links, one per line</span><textarea name="links" rows={3} defaultValue={channel?.links.join("\n")} placeholder="twitch.tv/yourname" /></label>
        <label className="ch-check"><input type="checkbox" name="published" defaultChecked={channel?.published} /> <span>Publish the page<small>Until then, only you can open it.</small></span></label>
        <label className="ch-check"><input type="checkbox" name="showNew" defaultChecked={channel?.showNew} /> <span>Show new videos automatically<small>When this is off, new videos stay hidden until you show them.</small></span></label>
        <button className="btn btn-primary" type="submit" disabled={busy}>{channel ? "Save" : "Create page"}</button>
      </form>

      {channel && (
        <>
          <div className="ch-bar"><h2>Collections</h2></div>
          <div className="card">
            <form className="ch-find field" onSubmit={addCollection}>
              <input name="collection" placeholder="A game, a series or a topic" aria-label="New collection" maxLength={80} required />
              <button className="btn btn-secondary" type="submit" disabled={busy}>Add collection</button>
            </form>
            {collections.length > 0 && (
              <ul className="ch-rows">
                {collections.map((c) => (
                  <li key={c.id}>
                    <span className="ch-grow">{c.name}<small>{count(videos.filter((v) => v.collections.includes(c.id)).length)}</small></span>
                    <button className="btn btn-text btn-sm" type="button" disabled={busy} onClick={() => rename("rename-collection", c.id, c.name)}>Rename</button>
                    <button className="btn btn-text btn-sm" type="button" disabled={busy} onClick={() => window.confirm(`Remove the collection ${c.name}? Its videos stay.`) && send({ action: "remove-collection", id: c.id }, `Removed ${c.name}.`)}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="ch-bar">
            <h2>Videos <small>{videos.length}</small></h2>
            <button className="btn btn-secondary btn-sm" type="button" disabled={busy} onClick={() => send({ action: "sync" }, "Your videos are up to date.")}>Check for new videos</button>
          </div>
          <div className="card">
            <div className="ch-find field">
              <input type="search" placeholder="Search videos" aria-label="Search videos" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
              <select aria-label="Filter" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }}>
                <option value="all">All videos</option>
                <option value="loose">Not in a collection</option>
                <option value="hidden">Hidden</option>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="ch-bulk field">
              <label className="ch-check"><input type="checkbox" checked={allPicked} disabled={!matches.length} onChange={() => setPicked(allPicked ? new Set() : new Set(matches.map((v) => v.id)))} /> <span>{chosen.length ? `${some} selected` : `Select all ${matches.length}`}</span></label>
              <button className="btn btn-secondary btn-sm" type="button" disabled={busy || !chosen.length} onClick={() => send({ action: "show", ids: chosen }, `Showing ${some}.`)}>Show</button>
              <button className="btn btn-secondary btn-sm" type="button" disabled={busy || !chosen.length} onClick={() => send({ action: "hide", ids: chosen }, `Hid ${some}.`)}>Hide</button>
              {into && (
                <>
                  <select aria-label="Collection" value={into.id} onChange={(e) => setTarget(e.target.value)}>
                    {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <button className="btn btn-secondary btn-sm" type="button" disabled={busy || !chosen.length} onClick={() => send({ action: "put-in", id: into.id, ids: chosen }, `Added ${some} to ${into.name}.`)}>Add to collection</button>
                  <button className="btn btn-secondary btn-sm" type="button" disabled={busy || !chosen.length} onClick={() => send({ action: "take-out", id: into.id, ids: chosen }, `Took ${some} out of ${into.name}.`)}>Take out</button>
                </>
              )}
            </div>
            {visible.length ? (
              <ul className="ch-rows">
                {visible.map((v) => (
                  <li key={v.id}>
                    <label className="ch-check ch-grow">
                      <input type="checkbox" checked={picked.has(v.id)} onChange={(e) => pick(v.id, e.target.checked)} />
                      <span>{v.title}<small>{[day(v.date), v.shown ? "" : "Hidden", ...v.collections.map(nameOf)].filter(Boolean).join(" · ")}</small></span>
                    </label>
                    <button className="btn btn-text btn-sm" type="button" disabled={busy} aria-label={`Rename ${v.title}`} onClick={() => rename("rename-video", v.id, v.title)}>Rename</button>
                  </li>
                ))}
              </ul>
            ) : <p className="ch-empty">{videos.length ? "No videos match." : "No videos in your storage yet. Your recordings show up here after they are uploaded."}</p>}
            {pages > 1 && (
              <div className="ch-pager">
                <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
                <span>Page {at + 1} of {pages}</span>
                <button type="button" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>Next</button>
              </div>
            )}
          </div>
        </>
      )}

      <div className="ch-status" aria-live="polite">
        {error ? <p className="field-error">{error}</p> : done && <p className="ch-notice">{done}</p>}
      </div>
    </div>
  );
}
