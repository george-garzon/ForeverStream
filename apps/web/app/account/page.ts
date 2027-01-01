// A .ts file on purpose: a static export has no server for accounts, and it only builds .tsx pages.
import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../accounts";
import { hostedFolder } from "../channels";
import { AccountView } from "../components/AccountView";
import { HostedDashboard } from "../components/HostedDashboard";
import type { First } from "../hosted";
import { sampleSource } from "../hosted-sample";
import { isOn } from "../features";
import { first, hostFor } from "../hosting";

export const metadata: Metadata = { title: "Your account" };

export default async function Page() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  const channelPage = !!hostedFolder(account);
  const host = hostFor(account.email);
  const analytics = isOn("ANALYTICS");
  if (host) return createElement(HostedDashboard, { email: account.email, channelPage, analytics, first: await first(host) });
  // Previews the hosted plan with sample data, for this one address only.
  if (isOn("HOSTED_DASHBOARD") && account.email === process.env.HOSTED_PREVIEW_EMAIL?.trim().toLowerCase()) {
    const source = sampleSource();
    const sample = await source.account();
    const id = sample.channels[0].id;
    const start: First = { account: sample, status: { id, at: Date.now(), data: await source.status(id) } };
    return createElement(HostedDashboard, { email: account.email, sample: true, analytics, first: start });
  }
  return createElement(AccountView, { email: account.email, createdAt: account.createdAt, channelPage });
}
