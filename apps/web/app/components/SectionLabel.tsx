import type { ReactNode } from "react";

/** The line above a section headline: a bare icon (or a live dot) and a short bold name, with an optional status tag. */
export function SectionLabel({ icon, tag, children }: { icon?: ReactNode; tag?: string; children: ReactNode }) {
  return (
    <p className="label">
      {icon ?? <span className="label-dot" />}
      {children}
      {tag && <span className="label-tag">{tag}</span>}
    </p>
  );
}
