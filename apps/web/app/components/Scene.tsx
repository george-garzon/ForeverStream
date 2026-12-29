/** The "video" inside product mockups: hills over a lake at first light. Original artwork, purely decorative. */
export function Scene({ id }: { id: string }) {
  const g = (name: string) => `${id}-${name}`;
  const fill = (name: string) => `url(#${g(name)})`;
  return (
    <svg className="scene" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#2f7fc4" />
          <stop offset=".5" stopColor="#8cc4e8" />
          <stop offset="1" stopColor="#fbe3b4" />
        </linearGradient>
        <radialGradient id={g("sun")}>
          <stop stopColor="#fff6da" />
          <stop offset=".25" stopColor="#ffe6a8" stopOpacity=".85" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={g("far")} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#7fa6cf" />
          <stop offset="1" stopColor="#c9cfcb" />
        </linearGradient>
        <linearGradient id={g("mid")} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#3f7f86" />
          <stop offset="1" stopColor="#7da878" />
        </linearGradient>
        <linearGradient id={g("lake")} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#f6dca9" />
          <stop offset=".35" stopColor="#79b3cf" />
          <stop offset="1" stopColor="#1f5f93" />
        </linearGradient>
        <linearGradient id={g("near")} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#2c5a4c" />
          <stop offset="1" stopColor="#12302f" />
        </linearGradient>
      </defs>
      <rect width="800" height="330" fill={fill("sky")} />
      <circle cx="560" cy="250" r="230" fill={fill("sun")} />
      <g fill="#fff" opacity=".85">
        <path d="M90 142c8-26 44-30 58-10 14-34 66-30 74 4 24-8 44 6 46 24H70c0-10 8-18 20-18Z" />
        <path d="M470 92c6-20 34-24 46-8 12-26 52-22 58 4 18-6 34 4 36 18H452c0-8 8-14 18-14Z" opacity=".75" />
      </g>
      <path d="M0 270 90 205l70 44 100-92 96 88 74-46 92 72 88-60 96 58 94-48v129H0Z" fill={fill("far")} />
      <path d="M0 300c90-48 170-40 250-8s170 34 270 4 200-34 280-8v60H0Z" fill={fill("mid")} />
      <rect y="322" width="800" height="178" fill={fill("lake")} />
      <g stroke="#fff3d0" strokeWidth="3" strokeLinecap="round" opacity=".7">
        <path d="M500 340h120M522 356h84M480 374h150M532 392h70M506 414h110" />
      </g>
      <path d="M0 392c110-24 190 0 290 40s180 52 270 68H0Z" fill={fill("near")} />
      <g fill="#173b35">
        <path d="m92 250 36 72h-20l30 58h-32v34H78v-34H46l30-58H56Z" />
        <path d="m190 306 26 52h-14l22 42h-24v26h-20v-26h-24l22-42h-14Z" />
      </g>
    </svg>
  );
}
