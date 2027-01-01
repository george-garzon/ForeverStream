"use client";

import { usePathname } from "next/navigation";
/** The sidebar. `guides` leaves out the ones about switched-off features. */
export function DocsNav({ guides }: { guides: { slug: string; name: string }[] }) {
  const links = [{ href: "/docs", name: "Overview" }, ...guides.map((g) => ({ href: `/docs/${g.slug}`, name: g.name }))];
  const path = usePathname().replace(/\/$/, "");
  return (
    <nav className="docs-nav" aria-label="Documentation">
      <p>Guides</p>
      <ul>
        {links.map((l) => (
          <li key={l.href}><a href={l.href} aria-current={path === l.href ? "page" : undefined}>{l.name}</a></li>
        ))}
      </ul>
      <p>Reference</p>
      <ul>
        <li><a href="/self-host">Install guide</a></li>
        <li><a href="/self-host#api">API</a></li>
        <li><a href="/extension">Chrome extension</a></li>
      </ul>
    </nav>
  );
}
