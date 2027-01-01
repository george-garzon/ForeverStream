"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { IconSearch } from "../components/Icons";
import { search, searchTerms, splitMatches, type SearchEntry } from "./search";

function Marked({ text, query }: { text: string; query: string }) {
  return <>{splitMatches(text, query).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

/** Search box for the docs. Results show while you type; the index loads when the box is first used. */
export function DocsSearch({ hidden = [] }: { hidden?: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const loading = useRef(false);
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const results = useMemo(() => (index ? search(index, query) : []), [index, query]);
  const showPanel = open && searchTerms(query).length > 0;
  const showList = showPanel && results.length > 0;

  async function load() {
    if (index || loading.current) return;
    loading.current = true;
    setFailed(false);
    try {
      const res = await fetch("/docs/search.json");
      if (!res.ok) throw new Error(String(res.status));
      // The index is built with the site. Leave out guides whose features are switched off on this one.
      const entries: SearchEntry[] = await res.json();
      setIndex(entries.filter((e) => !hidden.some((h) => e.href === h || e.href.startsWith(`${h}#`))));
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
    }
  }

  // "/" jumps to the search box, unless you're already typing somewhere.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (showList) document.getElementById(`docs-hit-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, showList]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && showPanel) {
      e.preventDefault();
      setOpen(false);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && results.length) {
      e.preventDefault();
      if (!showList) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + results.length) % results.length);
    } else if (e.key === "Enter" && showList) {
      e.preventDefault();
      document.getElementById(`docs-hit-${active}`)?.click();
    }
  }

  const message = failed ? "Search couldn't load. Type again to retry."
    : !index ? "Loading…"
    : results.length ? `${results.length} ${results.length === 1 ? "result" : "results"}`
    : `Nothing matches “${query.trim()}”. Try fewer or shorter words.`;

  return (
    <div
      className="docs-search" role="search" ref={box}
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget)) setOpen(false); }}
    >
      <IconSearch />
      <input
        ref={input} type="search" placeholder="Search docs" autoComplete="off" spellCheck={false}
        role="combobox" aria-label="Search docs" aria-autocomplete="list" aria-expanded={showList} aria-controls="docs-hits"
        aria-activedescendant={showList ? `docs-hit-${active}` : undefined} aria-keyshortcuts="/"
        value={query}
        onFocus={() => { load(); setOpen(true); }}
        onChange={(e) => { load(); setQuery(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={onKeyDown}
      />
      {!query && <kbd aria-hidden="true">/</kbd>}
      <div className="docs-hits" hidden={!showPanel}>
        <div id="docs-hits" role="listbox" aria-label="Search results">
          {showList && results.map(({ entry, snippet }, i) => (
            <a
              key={entry.href} id={`docs-hit-${i}`} href={entry.href} role="option" aria-selected={i === active} tabIndex={-1}
              onMouseMove={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}
            >
              {entry.title !== entry.page && <small><Marked text={entry.page} query={query} /></small>}
              <strong><Marked text={entry.title} query={query} /></strong>
              {snippet && <span><Marked text={snippet} query={query} /></span>}
            </a>
          ))}
        </div>
        <p role="status" className={showList ? "sr-only" : undefined}>{showPanel ? message : ""}</p>
      </div>
    </div>
  );
}
