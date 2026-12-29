"use client";

import { useState } from "react";
import { postJson } from "../post-json";

export function AccountView({ email, createdAt, channelPage }: { email: string; createdAt: number; channelPage: boolean }) {
  const [error, setError] = useState("");

  async function logOut() {
    try {
      await postJson("/api/account/logout", {});
      window.location.assign("/");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="doc">
      <h1>Your account</h1>
      <p className="lede">
        You are logged in as <span className="hl">{email}</span>, registered on{" "}
        {new Date(createdAt).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}.
      </p>
      <h2>{channelPage ? "Your channel page" : "Get a channel running"}</h2>
      <p>{channelPage ? "Put the videos we store for you on a public page, and sort them into collections." : "Tell us about your archive and we will host ForeverStream for you, or run it yourself for free."}</p>
      <div className="account-actions">
        {channelPage ? <a className="btn btn-primary" href="/account/channel">Set up your page</a> : (
          <>
            <a className="btn btn-primary" href="/#hosted">Ask about hosting</a>
            <a className="btn btn-secondary" href="/self-host">Install guide</a>
          </>
        )}
        <button className="btn btn-text" type="button" onClick={logOut}>Log out</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
