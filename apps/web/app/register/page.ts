// A .ts file on purpose: a static export has no server for accounts, and it only builds .tsx pages.
import { createElement } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentAccount } from "../accounts";
import { AuthForm } from "../components/AuthForm";

export const metadata: Metadata = { title: "Register" };

export default async function Page() {
  if (await currentAccount()) redirect("/account");
  return createElement(AuthForm, { mode: "register" });
}
