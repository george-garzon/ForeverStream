"use client";

import { useEffect, useRef, useState } from "react";

const CLIP_MS = 40_000; // the clip runs 36 seconds, plus time to start

/**
 * Plays a Twitch clip in Twitch's own embed, muted, starting again when it ends.
 * Twitch asks for at least 400x300 with nothing on top, so narrow screens get a link instead.
 */
export function ClipPlayer({ clip, title }: { clip: string; title: string }) {
  const [src, setSrc] = useState("");
  const [round, setRound] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 641px)");
    const update = () => {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const query = new URLSearchParams({ clip, parent: window.location.hostname, autoplay: String(!still), muted: "true" });
      setSrc(wide.matches ? `https://clips.twitch.tv/embed?${query}` : "");
    };
    update();
    wide.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      clearTimeout(timer.current);
    };
  }, [clip]);

  const replayLater = () => {
    clearTimeout(timer.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    timer.current = setTimeout(() => {
      // Someone who clicked into the player is watching or has turned the sound on: leave it alone.
      if (document.activeElement !== frame.current) setRound((r) => r + 1);
    }, CLIP_MS);
  };

  return (
    <div className="mock-player">
      {src ? (
        <iframe key={round} ref={frame} src={src} title={title} allow="autoplay; fullscreen" allowFullScreen onLoad={replayLater} />
      ) : (
        <>
          <div className="wallpaper" />
          <a className="mock-watch" href={`https://clips.twitch.tv/${clip}`}>Watch the clip on Twitch</a>
        </>
      )}
    </div>
  );
}
