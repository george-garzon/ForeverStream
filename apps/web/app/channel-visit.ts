import { cache } from "react";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { currentAccount } from "./accounts";
import { channelBySlug, syncIfOld, type Channel } from "./channels";

/** The channel being visited, or a 404. Its owner can open it before it is published. */
export const visit = cache(async (name: string): Promise<Channel> => {
  await connection();
  const channel = channelBySlug(name);
  if (!channel) notFound();
  if (!channel.published && (await currentAccount())?.id !== channel.accountId) notFound();
  after(() => syncIfOld(channel.accountId));
  return channel;
});

export type Query = Promise<Record<string, string | string[] | undefined>>;

/** Search, sort and page from the address, with anything unexpected dropped. */
export async function readQuery<S extends string>(query: Query, sorts: Record<S, unknown>, usual: S): Promise<{ q: string; sort: S; page: number }> {
  const all = await query;
  const one = (k: string) => (typeof all[k] === "string" ? (all[k] as string) : "");
  return { q: one("q").trim().slice(0, 100), sort: Object.hasOwn(sorts, one("sort")) ? (one("sort") as S) : usual, page: Number(one("page")) || 1 };
}

/** Next gives letters outside ASCII still encoded. */
export function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
