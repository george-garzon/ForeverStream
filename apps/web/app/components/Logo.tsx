/** ForeverStream mark: an endless loop with a play notch. Original artwork. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#17153a" />
      <path
        d="M9.5 20.5c-2.5 0-4.5-2-4.5-4.5s2-4.5 4.5-4.5c4.5 0 8.5 9 13 9 2.5 0 4.5-2 4.5-4.5s-2-4.5-4.5-4.5c-4.5 0-8.5 9-13 9Z"
        fill="none"
        stroke="url(#fs-g)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="22.5" cy="16" r="1.6" fill="#ff4d2e" />
      <defs>
        <linearGradient id="fs-g" x1="5" y1="11" x2="27" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a99cff" />
          <stop offset="1" stopColor="#f2a36b" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function Wordmark() {
  return (
    <a href="/" className="wordmark" aria-label="ForeverStream home">
      <LogoMark />
      <span>ForeverStream</span>
    </a>
  );
}
