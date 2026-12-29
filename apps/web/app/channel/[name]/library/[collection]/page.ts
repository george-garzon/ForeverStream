import { createElement } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { collectionBySlug, listVideos, VIDEO_SORTS } from "../../../../channels";
import { decoded, readQuery, visit, type Query } from "../../../../channel-visit";
import { ChannelVideos } from "../../../../components/ChannelPages";

interface Props { params: Promise<{ name: string; collection: string }>; searchParams: Query }

async function load(params: Props["params"]) {
  const { name, collection: slug } = await params;
  const channel = await visit(name);
  const collection = collectionBySlug(channel.accountId, decoded(slug));
  if (!collection) notFound();
  return { channel, collection };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { channel, collection } = await load(params);
  return { title: `${collection.name} · ${channel.name}`, description: `${collection.name} streams from ${channel.name}.` };
}

export default async function Page({ params, searchParams }: Props) {
  const { channel, collection } = await load(params);
  const query = await readQuery(searchParams, VIDEO_SORTS, "newest");
  return createElement(ChannelVideos, { channel, collection, query, list: listVideos(channel.accountId, { ...query, collection: collection.id }) });
}
