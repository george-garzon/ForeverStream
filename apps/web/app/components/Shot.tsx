/** A screenshot from public/shots, in the light or dark version that matches the page. The browser only loads the one it shows. */
export function Shot({ name, alt, width, height }: { name: string; alt: string; width: number; height: number }) {
  return (
    <>
      {["light", "dark"].map((theme) => (
        <img key={theme} className={`shot shot-${theme}`} src={`/shots/${name}-${theme}.webp`} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
      ))}
    </>
  );
}
