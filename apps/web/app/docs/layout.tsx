import type { ReactNode } from "react";
import { DocsNav } from "./DocsNav";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="docs">
      <DocsNav />
      {children}
    </div>
  );
}
