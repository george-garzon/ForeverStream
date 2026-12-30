// A .ts file on purpose: a static export has no server for accounts, and it only builds .tsx pages.
import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../accounts";
import { AuthForm } from "../components/AuthForm";
import { ACCOUNTS_OPEN } from "../site";

export const metadata: Metadata = { title: "Register" };

export default async function Page() {
  if (await currentAccount()) redirect("/account");
  if (!ACCOUNTS_OPEN) redirect("/login");
  return createElement(AuthForm, { mode: "register" });
}
