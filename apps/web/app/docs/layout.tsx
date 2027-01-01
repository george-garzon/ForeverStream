import type { ReactNode } from "react";
import { DocsNav } from "./DocsNav";
import { DocsSearch } from "./DocsSearch";
import { features } from "../features";
import { GUIDES, shownGuides } from "./guides";

export default function DocsLayout({ children }: { children: ReactNode }) {
  const shown = shownGuides(features());
  const hidden = GUIDES.filter((g) => !shown.includes(g)).map((g) => `/docs/${g.slug}`);
  return (
    <div className="docs">
      <div className="docs-side">
        <DocsSearch hidden={hidden} />
        <DocsNav guides={shown.map((g) => ({ slug: g.slug, name: g.name }))} />
      </div>
      {children}
    </div>
  );
}
