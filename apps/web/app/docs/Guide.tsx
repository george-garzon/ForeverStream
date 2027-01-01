import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SectionLabel } from "../components/SectionLabel";
import { features } from "../features";
import { GUIDES, shownGuides, type GuideSlug } from "./guides";

export interface Section {
  id: string;
  title: string;
  body: ReactNode;
}

const find = (slug: GuideSlug) => GUIDES.find((g) => g.slug === slug)!;

export function guideMetadata(slug: GuideSlug): Metadata {
  const g = find(slug);
  return { title: g.name, description: g.blurb };
}

/** Inline code: a file name, a command or something to type. */
export function C({ children }: { children: ReactNode }) {
  return <code className="inline">{children}</code>;
}

/** One feature guide: headline, contents, sections, then links to the guides before and after it. */
export function Guide({ slug, icon, tag, title, lede, sections }: {
  slug: GuideSlug; icon: ReactNode; tag?: string; title: string; lede: ReactNode; sections: Section[];
}) {
  // A guide about features that are all switched off isn't there, and the pager skips it.
  const shown = shownGuides(features());
  const at = shown.findIndex((g) => g.slug === slug);
  if (at < 0) notFound();
  const prev = shown[at - 1];
  const next = shown[at + 1];
  return (
    <article className={`doc tone-${shown[at].tone}`}>
      <SectionLabel icon={icon} tag={tag}>{shown[at].name}</SectionLabel>
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
      <nav className="docs-toc" aria-label="On this page">
        <ul>{sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ul>
      </nav>
      {sections.map((s) => (
        <section key={s.id}>
          <h2 id={s.id}>{s.title}</h2>
          {s.body}
        </section>
      ))}
      <nav className="docs-pager" aria-label="More guides">
        {prev && <a href={`/docs/${prev.slug}`}><small>Previous</small>{prev.name}</a>}
        {next && <a className="is-next" href={`/docs/${next.slug}`}><small>Next</small>{next.name}</a>}
      </nav>
    </article>
  );
}
