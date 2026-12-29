import { currentAccount, readJson, reply } from "../../../accounts";
import { addCollection, channelOf, hostedFolder, Problem, removeCollection, renameCollection, renameVideo, saveChannel, showVideos, sortVideos, sync } from "../../../channels";

/** Every change an owner makes to their channel page: { action, ... }. */
export async function POST(request: Request) {
  const account = await currentAccount();
  if (!account) return reply(401, "Log in first.");
  if (!hostedFolder(account)) return reply(403, "Channel pages are for customers whose video storage we host.");
  const body = await readJson(request, 100_000);
  if (!body) return reply(400, "The request could not be read.");
  const id = typeof body.id === "string" ? body.id : "";
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : [];
  try {
    if (body.action === "save") {
      const first = !channelOf(account.id);
      saveChannel(account.id, body);
      // The page is made even if the storage is slow or down; the videos follow on a later look.
      if (first) await sync(account).catch((err) => console.error(`[channels] ${(err as Error).message}`));
    } else if (body.action === "sync") {
      try {
        await sync(account);
      } catch (err) {
        console.error(`[channels] ${(err as Error).message}`);
        return reply(502, "We couldn't read your storage just now. Try again in a minute.");
      }
    } else if (body.action === "add-collection") addCollection(account.id, body.name);
    else if (body.action === "rename-collection") renameCollection(account.id, id, body.name);
    else if (body.action === "remove-collection") removeCollection(account.id, id);
    else if (body.action === "rename-video") renameVideo(account.id, id, body.title);
    else if (body.action === "show" || body.action === "hide") showVideos(account.id, ids, body.action === "show");
    else if (body.action === "put-in" || body.action === "take-out") sortVideos(account.id, ids, id, body.action === "put-in");
    else return reply(400, "That can't be done from here.");
  } catch (err) {
    if (err instanceof Problem) return reply(400, err.message);
    throw err;
  }
  return reply(200);
}
