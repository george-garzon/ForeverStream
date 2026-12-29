/** ForeverStream mark: the mascot's pixel smile on its black screen. Same drawing as public/icon.svg. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="77 84 1100 1100" aria-hidden="true">
      <rect x="77" y="84" width="1100" height="1100" rx="300" fill="#050505" />
      <path
        d="M379 272H458V332H495V397H529V530H495V595H458V651H379V595H343V530H309V397H343V332H379ZM797 272H876V332H913V397H947V530H913V595H876V651H797V595H761V530H727V397H761V332H797ZM213 700H292V772H370V836H461V900H792V836H884V772H962V700H1041V791H979V854H923V908H868V957H805V997H449V957H386V908H331V854H275V791H213Z"
        fill="#ffe7b7"
      />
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
