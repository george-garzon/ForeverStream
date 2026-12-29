// Pictures from the server. An <img> can't send the admin token, so with that sign-in they are fetched first.
const kept = new Map();

async function load(path, token) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`No picture (${res.status})`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob); // the page's security policy allows data: pictures
  });
}

async function show(img, path) {
  const token = localStorage.getItem("foreverstream.token");
  const key = `${token} ${path}`;
  if (!kept.has(key)) {
    if (kept.size >= 300) kept.delete(kept.keys().next().value);
    kept.set(key, load(path, token));
  }
  try {
    const data = await kept.get(key);
    if (img.dataset.path === path) img.src = data;
  } catch {
    kept.delete(key);
    if (img.dataset.path === path) img.dispatchEvent(new Event("error"));
  }
}

const near = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    near.unobserve(target);
    show(target, target.dataset.path);
  }
}, { rootMargin: "300px" });

/** Show the picture at `path`, now or (with `lazy`) once it's near the screen. A failure fires the image's error event. */
export function setPicture(img, path, { lazy = false } = {}) {
  img.dataset.path = path;
  if (!localStorage.getItem("foreverstream.token")) {
    if (lazy) img.loading = "lazy";
    img.src = path; // the app and cookie sign-ins need nothing extra
  } else if (lazy) near.observe(img);
  else show(img, path);
}
