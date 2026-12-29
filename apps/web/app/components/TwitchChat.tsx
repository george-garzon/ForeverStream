"use client";

import { useEffect, useRef, useState } from "react";
import { IconPause, IconPlay, IconSmile } from "./Icons";

type Badge = "mod" | "sub" | "vip" | "bot";
export type ChatLine = { user: string; text: string; badges?: Badge[]; announce?: boolean };

const COLORS = ["#ff7f50", "#1e90ff", "#00ff7f", "#ff69b4", "#9acd32", "#daa520", "#5f9ea0", "#b38bff", "#ff6b6b", "#2ec4b6"];
const colorOf = (name: string) => COLORS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

const BADGES: Record<Badge, { color: string; path: string }> = {
  mod: { color: "#00ad03", path: "M12.500 3.500 6 10l2 2 6.500-6.500v-2zM5 10.500 7.500 13 6 14.500 3.500 12z" },
  sub: { color: "#8205b4", path: "m9 3 1.800 3.800 4.200.5-3.100 2.900.8 4.100L9 12.300l-3.700 2 .8-4.100L3 7.300l4.200-.5z" },
  vip: { color: "#e005b9", path: "M5.500 4h7L15.500 7.500 9 14.500 2.500 7.500z" },
  bot: { color: "#5b4bd6", path: "M4 6h10v7H4zM8.300 3h1.400v3H8.300z" },
};

const isEmoji = /(\p{Extended_Pictographic}\uFE0F?)/u;

function Line({ line }: { line: ChatLine }) {
  return (
    <li className={line.announce ? "tw-line tw-announce" : "tw-line"}>
      {line.badges?.map((b) => (
        <svg key={b} className="tw-badge" viewBox="0 0 18 18">
          <rect width="18" height="18" rx="3" fill={BADGES[b].color} />
          <path d={BADGES[b].path} fill="#fff" />
        </svg>
      ))}
      <b style={{ color: colorOf(line.user) }}>{line.user}</b>
      <span>: </span>
      {line.text.split(isEmoji).map((part, i) => (isEmoji.test(part) ? <span key={i} className="tw-emote">{part}</span> : part))}
    </li>
  );
}

/**
 * A simulated chat in the style of Twitch's: it plays `lines` in order, forever.
 * `pace` is the average gap in milliseconds. Hovering or the button pauses it; so does scrolling it off screen.
 */
export function TwitchChat({ lines, pace, start = 12, className = "" }: { lines: ChatLine[]; pace: number; start?: number; className?: string }) {
  const [count, setCount] = useState(start);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    seen.observe(root.current!);
    return () => seen.disconnect();
  }, []);

  const running = visible && !paused && !hover;
  useEffect(() => {
    if (!running) return;
    // Uneven gaps, so messages arrive in bursts like a real chat.
    const t = setTimeout(() => setCount((c) => c + 1), pace * (0.25 + Math.random() * 1.5));
    return () => clearTimeout(t);
  }, [running, count, pace]);

  const first = Math.max(0, count - 30);
  return (
    <div ref={root} className={`tw-chat ${className}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="tw-head">
        <span>Stream Chat</span>
        <button type="button" aria-label={paused ? "Resume the demo chat" : "Pause the demo chat"} onClick={() => setPaused(!paused)}>
          {paused ? <IconPlay size={16} /> : <IconPause size={16} />}
        </button>
      </div>
      <div className="tw-log" aria-hidden="true">
        <ul>
          {Array.from({ length: count - first }, (_, i) => first + i).map((n) => (
            <Line key={n} line={lines[n % lines.length]} />
          ))}
        </ul>
        {hover && !paused && <span className="tw-paused">Chat paused</span>}
      </div>
      <div className="tw-foot" aria-hidden="true">
        <div className="tw-input">Send a message <IconSmile size={16} /></div>
        <div className="tw-send">Chat</div>
      </div>
    </div>
  );
}
