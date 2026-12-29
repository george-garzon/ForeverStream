import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import Extension from "../extension/page";
import SelfHost from "../self-host/page";
import Analytics from "./analytics/page";
import Broadcast from "./broadcast/page";
import Chat from "./chat/page";
import Clips from "./clips/page";
import type { Section } from "./Guide";
import { GUIDES, type GuideSlug } from "./guides";
import Library from "./library/page";
import OnAir from "./on-air/page";
import Recording from "./recording/page";
import type { SearchEntry } from "./search";
import Team from "./team/page";

type Props = { children?: ReactNode; id?: string; className?: string };

const guidePages: Record<GuideSlug, () => ReactElement> = {
  library: Library, broadcast: Broadcast, "on-air": OnAir, recording: Recording,
  chat: Chat, analytics: Analytics, clips: Clips, team: Team,
};

const clean = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** The words inside a node. Table cells are kept apart with a dot. */
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!isValidElement<Props>(node)) return "";
  if (node.type === "tr") return Children.toArray(node.props.children).map(text).join(" · ");
  return text(node.props.children);
}

const LINES = new Set<unknown>(["p", "li", "tr", "pre", "h2", "h3"]);

/** Adds one line per paragraph, list item or table row. A heading with an id starts a new entry, so results can link to it. */
function walk(node: ReactNode, page: string, path: string, entries: SearchEntry[]) {
  if (Array.isArray(node)) return node.forEach((n) => walk(n, page, path, entries));
  if (!isValidElement<Props>(node) || node.type === "thead" || node.type === "h1") return;
  const { id, children } = node.props;
  if ((node.type === "h2" || node.type === "h3") && id) {
    entries.push({ page, title: clean(text(children)), href: `${path}#${id}`, lines: [] });
  } else if (LINES.has(node.type) || typeof children === "string") {
    const line = clean(text(children === undefined ? null : node));
    if (line) entries[entries.length - 1].lines.push(line);
  } else {
    walk(children, page, path, entries);
  }
}

function article(page: string, path: string, root: ReactElement): SearchEntry[] {
  const entries: SearchEntry[] = [{ page, title: page, href: path, lines: [] }];
  // The first child is the section label, which repeats the page name.
  walk(Children.toArray((root.props as Props).children).slice(1), page, path, entries);
  return entries;
}

/** Reads the text out of the pages themselves, so search always matches what they say. */
export function buildSearchIndex(): SearchEntry[] {
  return [
    ...GUIDES.flatMap((g) => {
      const { title, lede, sections } = guidePages[g.slug]().props as { title: string; lede: ReactNode; sections: Section[] };
      const path = `/docs/${g.slug}`;
      const entries: SearchEntry[] = [{ page: g.name, title: g.name, href: path, lines: [clean(title), clean(text(lede))] }];
      for (const s of sections) {
        entries.push({ page: g.name, title: s.title, href: `${path}#${s.id}`, lines: [] });
        walk(s.body, g.name, path, entries);
      }
      return entries;
    }),
    ...article("Install guide", "/self-host", SelfHost()),
    ...article("Chrome extension", "/extension", Extension()),
  ];
}
