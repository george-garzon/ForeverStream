"use client";

import { useEffect, useState } from "react";
import { Wordmark } from "./Logo";
import { IconGitHub } from "./Icons";
import { REPO_URL } from "../site";

const links = [
  { href: "/#features", label: "Features" },
  { href: "/#how", label: "How it works" },
  { href: "/self-host", label: "Self-host" },
  { href: "/extension", label: "Extension" },
  { href: "/#faq", label: "FAQ" },
];

export function Nav() {
  const [floating, setFloating] = useState(false);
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
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href}>{l.label}</a>
            </li>
          ))}
        </ul>
        <div className="nav-actions">
          <a className="btn btn-secondary btn-sm" href={REPO_URL}>
            <IconGitHub /> GitHub
          </a>
          <a className="btn btn-primary btn-sm" href="/self-host">
            Self-host free
          </a>
        </div>
      </nav>
    </div>
  );
}
