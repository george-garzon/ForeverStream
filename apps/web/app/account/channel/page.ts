import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../../accounts";
import { channelOf, hostedFolder, ownerLibrary } from "../../channels";
import { ChannelEditor } from "../../components/ChannelEditor";

export const metadata: Metadata = { title: "Your channel page" };

export default async function Page() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  if (!hostedFolder(account)) redirect("/account");
  return createElement(ChannelEditor, { channel: channelOf(account.id), ...ownerLibrary(account.id) });
}
