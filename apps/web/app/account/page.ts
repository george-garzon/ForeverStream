// A .ts file on purpose: a static export has no server for accounts, and it only builds .tsx pages.
import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../accounts";
import { AccountView } from "../components/AccountView";
import { HostedDashboard } from "../components/HostedDashboard";

export const metadata: Metadata = { title: "Your account" };

export default async function Page() {
  const account = await currentAccount();
  if (!account) redirect("/login");
  // Previews the hosted plan with sample data, for this one address only.
  if (account.email === process.env.HOSTED_PREVIEW_EMAIL?.trim().toLowerCase()) return createElement(HostedDashboard, { email: account.email, now: Date.now() });
  return createElement(AccountView, { email: account.email, createdAt: account.createdAt });
}
