"use client";

import { useEffect, useRef, useState } from "react";

export function VodPlayer({ src, poster, title }: { src: string; poster: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  // An error can come before this code is running to hear it.
  useEffect(() => { if (video.current?.error) setFailed(true); }, []);
  return (
    <div className="ch-player">
      <video ref={video} src={src} poster={poster ?? undefined} aria-label={title} controls playsInline preload="metadata" onError={() => setFailed(true)} />
      {failed && <p role="alert">This video can&apos;t play right now. Reload the page, or try another browser: some recordings use a format not every browser supports.</p>}
    </div>
  );
}
