import { createElement } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listVideos, watchable } from "../../../../channels";
import { visit } from "../../../../channel-visit";
import { ChannelWatch } from "../../../../components/ChannelPages";

interface Props { params: Promise<{ name: string; video: string }> }

async function load(params: Props["params"]) {
  const { name, video } = await params;
  const channel = await visit(name);
  const found = watchable(channel.accountId, video);
  if (!found) notFound();
  return { channel, ...found };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { channel, video } = await load(params);
  return { title: `${video.title} · ${channel.name}` };
}

export default async function Page({ params }: Props) {
  const found = await load(params);
  const more = listVideos(found.channel.accountId).items.filter((v) => v.id !== found.video.id).slice(0, 6);
  return createElement(ChannelWatch, { ...found, more });
}
