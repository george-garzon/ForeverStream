"use client";

import { useEffect, useState } from "react";
import { Wordmark } from "./Logo";
import { IconGitHub } from "./Icons";
import { ThemeToggle } from "./ThemeToggle";
import { REPO_URL } from "../site";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#how", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: "/self-host", label: "Self-host" },
  { href: "/#hosted", label: "Hosted" },
  { href: "/extension", label: "Extension" },
  { href: "/#faq", label: "FAQ" },
];

/** `accountsOpen` is the ACCOUNTS feature switch, read on the server. */
export function Nav({ hosted, accountsOpen }: { hosted: boolean; accountsOpen: boolean }) {
  const [floating, setFloating] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(/(^|; )fs_signed_in=1/.test(document.cookie)), []);
  useEffect(() => {
    const onScroll = () => setFloating(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="nav-wrap">
      <nav className={`nav${floating ? " is-floating" : ""}`} aria-label="Main">
        <Wordmark />
        <ul className="nav-links">
          {links.filter((l) => hosted || l.href !== "/#hosted").map((l) => (
            <li key={l.href}>
              <a href={l.href}>{l.label}</a>
            </li>
          ))}
        </ul>
        <div className="nav-actions">
          <a className="btn btn-text btn-sm" href={REPO_URL}>
            <IconGitHub /> GitHub
          </a>
          <ThemeToggle />
          {!hosted ? (
            <a className="btn btn-dark btn-sm" href="/self-host">Self-host free</a>
          ) : signedIn ? (
            <a className="btn btn-dark btn-sm" href="/account">Account</a>
          ) : (
            <>
              <a className="btn btn-secondary btn-sm" href="/login">Log in</a>
              {accountsOpen && <a className="btn btn-dark btn-sm" href="/register">Register</a>}
            </>
          )}
        </div>
      </nav>
    </div>
  );
}
