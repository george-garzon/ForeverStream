"use client";

import { IconMoon, IconSun } from "./Icons";

/** Flips data-theme on <html> and remembers it; the script in layout.tsx applies it on the next load. CSS shows the right icon. */
export function ThemeToggle() {
  const toggle = () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {} // storage blocked: the choice lasts until the page is left
  };
  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label="Switch between light and dark mode" title="Light or dark mode">
      <IconMoon className="icon-moon" />
      <IconSun className="icon-sun" />
    </button>
  );
}
