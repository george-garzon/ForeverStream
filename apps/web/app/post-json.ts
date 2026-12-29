/** Posts JSON to the site's own API. Throws an Error with a message fit to show. */
export async function postJson(url: string, body: object): Promise<void> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("You seem to be offline. Check your connection and try again.");
  });
  if (res.ok) return;
  const data = await res.json().catch(() => null);
  throw new Error(data?.error ?? "Something went wrong. Try again in a minute.");
}
