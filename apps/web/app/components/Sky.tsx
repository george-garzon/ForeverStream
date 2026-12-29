import type { CSSProperties } from "react";

/** Back to front. `at` is how far across the sky a cloud starts, `secs` how long it takes to cross. */
const CLOUDS = [
  { src: "wisp", ratio: 220 / 860, width: 320, top: 4, opacity: 0.55, secs: 280, at: 36 },
  { src: "bank", ratio: 330 / 1120, width: 360, top: 9, opacity: 0.55, secs: 300, at: 12 },
  { src: "wisp", ratio: 220 / 860, width: 260, top: 6, opacity: 0.5, secs: 250, at: 84 },
  { src: "cumulus-b", ratio: 430 / 860, width: 390, top: 20, opacity: 0.88, secs: 210, at: 88 },
  { src: "cumulus-b", ratio: 430 / 860, width: 310, top: 32, opacity: 0.85, secs: 220, at: 19 },
  { src: "cumulus-a", ratio: 500 / 1120, width: 580, top: 42, opacity: 0.96, secs: 175, at: 70 },
  { src: "bank", ratio: 330 / 1120, width: 540, top: 60, opacity: 0.9, secs: 185, at: 38 },
  { src: "wisp", ratio: 220 / 860, width: 430, top: 66, opacity: 0.8, secs: 230, at: 2 },
];

/** The hero's morning sky: clouds drifting right at their own speeds, under a slow sun and its rays. */
export function Sky() {
  return (
    <div className="sky" aria-hidden="true">
      <div className="clouds">
        {CLOUDS.map((c, i) => (
          <div
            key={i}
            className="cloud"
            style={{ top: `${c.top}%`, opacity: c.opacity, "--w": `${c.width}px`, "--at": `${c.at}%`, animationDuration: `${c.secs}s`, animationDelay: `${(-c.secs * c.at) / 100}s` } as CSSProperties}
          >
            <img src={`/clouds/${c.src}.webp`} alt="" width={c.width} height={Math.round(c.width * c.ratio)} decoding="async" draggable={false} />
          </div>
        ))}
        <div className="mist" />
      </div>
      <div className="sun" />
      <div className="rays" />
    </div>
  );
}
