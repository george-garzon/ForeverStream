import type { ReactNode } from "react";
import { DocsNav } from "./DocsNav";
import { DocsSearch } from "./DocsSearch";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="docs">
      <div className="docs-side">
        <DocsSearch />
        <DocsNav />
      </div>
      {children}
    </div>
  );
}
