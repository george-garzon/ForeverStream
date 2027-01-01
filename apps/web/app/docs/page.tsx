import type { Metadata } from "next";
import type { ReactNode } from "react";
import { IconBroadcast, IconChat, IconClock, IconFilm, IconGauge, IconKey, IconLibrary, IconSpark, IconVote } from "../components/Icons";
import { SectionLabel } from "../components/SectionLabel";
import { features } from "../features";
import { shownGuides, type GuideSlug } from "./guides";

export const metadata: Metadata = {
  title: "Documentation",
  description: "How each part of ForeverStream works: library, destinations, live relay, recording, chat bot, analytics, clips and team.",
};

const icons: Record<GuideSlug, ReactNode> = {
  library: <IconLibrary />, broadcast: <IconBroadcast />, "on-air": <IconClock />, recording: <IconFilm />,
  chat: <IconChat />, analytics: <IconVote />, clips: <IconSpark />, team: <IconKey />,
};

export default function Docs() {
  return (
    <article className="doc tone-blue">
      <SectionLabel icon={<IconGauge />}>Documentation</SectionLabel>
      <h1>How each part works.</h1>
      <p className="lede">One guide per feature: what it does, how to set it up, and what to check when it doesn&apos;t behave.</p>
      <p>
        New here? Start with the <a href="/self-host">install guide</a>. It takes you from an empty machine to a channel on air. Come back here
        when you want to do more with it.
      </p>
      <ul className="docs-cards">
        {shownGuides(features()).map((g) => (
          <li key={g.slug} className={`tone-${g.tone}`}>
            <a href={`/docs/${g.slug}`}>
              <span className="f-icon">{icons[g.slug]}</span>
              <strong>{g.name}</strong>
              <span>{g.blurb}</span>
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}
