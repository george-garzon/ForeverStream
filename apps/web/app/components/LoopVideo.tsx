"use client";

import { useEffect, useRef, useState } from "react";

/** One of our own video files as a plain, silent loop. Visitors who prefer less motion get controls and press play. */
export function LoopVideo({ src, title }: { src: string; title: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [controls, setControls] = useState(false);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setControls(true);
    v.muted = true;
    // Play only while on screen; if the browser refuses, offer the controls.
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return v.pause();
      v.play().catch((err: Error) => err.name === "NotAllowedError" && setControls(true));
    });
    seen.observe(v);
    return () => seen.disconnect();
  }, []);
  return <video ref={video} className="loop-video" src={src} aria-label={title} muted loop playsInline preload="metadata" controls={controls} />;
}
