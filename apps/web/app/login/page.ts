// A .ts file on purpose: a static export has no server for accounts, and it only builds .tsx pages.
import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../accounts";
import { AuthForm } from "../components/AuthForm";
import { ComingSoon } from "../components/ComingSoon";
import { isOn } from "../features";

export const metadata: Metadata = { title: "Log in" };

export default async function Page() {
  if (await currentAccount()) redirect("/account");
  if (!isOn("ACCOUNTS")) return createElement(ComingSoon);
  return createElement(AuthForm, { mode: "login" });
}
