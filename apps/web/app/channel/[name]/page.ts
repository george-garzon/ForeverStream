// A .ts file on purpose: a static export has no server for channel pages, and it only builds .tsx pages.
import { createElement } from "react";
import type { Metadata } from "next";
import { listVideos, VIDEO_SORTS } from "../../channels";
import { readQuery, visit, type Query } from "../../channel-visit";
import { ChannelVideos } from "../../components/ChannelPages";

interface Props { params: Promise<{ name: string }>; searchParams: Query }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const channel = await visit((await params).name);
  return { title: channel.name, description: channel.about || `Past streams from ${channel.name}.` };
}

export default async function Page({ params, searchParams }: Props) {
  const channel = await visit((await params).name);
  const query = await readQuery(searchParams, VIDEO_SORTS, "newest");
  return createElement(ChannelVideos, { channel, query, list: listVideos(channel.accountId, query) });
}
