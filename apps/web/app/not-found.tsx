import type { Metadata } from "next";
import { REPO_URL } from "./site";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="not-found">
      <h1>404</h1>
      <p className="not-found-title">Oops, we couldn&apos;t find this page</p>
      <p className="not-found-help">
        Please let the ForeverStream team know if this seems like a mistake:{" "}
        <a href={`${REPO_URL}/issues`}>open an issue</a>
      </p>
    </div>
  );
}
