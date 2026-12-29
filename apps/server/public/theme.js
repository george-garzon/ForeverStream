// Runs before the page is drawn, so it opens in the right colours. The desktop app keeps its own setting.
document.documentElement.classList.add("desktop");
if (!window.foreverstreamDesktop) {
  let theme = null;
  try {
    theme = localStorage.getItem("foreverstream.theme");
  } catch { /* storage is blocked: follow the system */ }
  if (theme === "light" || theme === "dark") document.documentElement.classList.add(`theme-${theme}`);
}
