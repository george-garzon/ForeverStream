import { createElement } from "react";
import type { Metadata } from "next";
import { COLLECTION_SORTS, listCollections } from "../../../channels";
import { readQuery, visit, type Query } from "../../../channel-visit";
import { ChannelLibrary } from "../../../components/ChannelPages";

interface Props { params: Promise<{ name: string }>; searchParams: Query }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await visit((await params).name);
  return { title: `Library · ${name}`, description: `Past streams from ${name}, sorted into collections.` };
}

export default async function Page({ params, searchParams }: Props) {
  const channel = await visit((await params).name);
  const query = await readQuery(searchParams, COLLECTION_SORTS, "recent");
  return createElement(ChannelLibrary, { channel, query, list: listCollections(channel.accountId, query) });
}
