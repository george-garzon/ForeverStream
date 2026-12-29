"use client";

import { useEffect, useState } from "react";

/** Plays a YouTube Short in YouTube's own player, muted and looping. It waits for a click if the visitor prefers less motion. */
export function ShortPlayer({ id, title }: { id: string; title: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const query = new URLSearchParams({ autoplay: still ? "0" : "1", mute: "1", loop: "1", playlist: id, playsinline: "1", rel: "0", controls: still ? "1" : "0" });
    setSrc(`https://www.youtube-nocookie.com/embed/${id}?${query}`);
  }, [id]);
  return (
    <div className="short-player">
      {src && <iframe src={src} title={title} loading="lazy" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />}
    </div>
  );
}
