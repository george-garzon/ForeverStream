/** One place a result can link to: a page, or a section of it. */
export interface SearchEntry {
  page: string;
  title: string;
  href: string;
  lines: string[];
}

export interface SearchResult {
  entry: SearchEntry;
  /** The line that matches best, cut down to the part around the match. */
  snippet: string;
}

const MAX_RESULTS = 8;
const SNIPPET = 110;
const FILLER = new Set("a an and are can do does for how i in is it my of on or the to what when where why with".split(" "));

/** Splits what was typed into words. Filler words only count when there is nothing else. */
export function searchTerms(query: string): string[] {
  const words = query.toLowerCase().replace(/[‘’]/g, "'").split(/\s+/).map((w) => w.replace(/[?,;"]+/g, "")).filter(Boolean);
  const useful = words.filter((w) => !FILLER.has(w));
  return [...new Set(useful.length ? useful : words)];
}

/** Matches the start of a word, or anywhere inside one once there are three letters to go on. */
function pattern(term: string) {
  const safe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return term.length < 3 ? `(?<![a-z0-9])${safe}` : safe;
}

/** 0 for no match, 1 inside a word, 2 at the start of one. */
function quality(term: string, value: string) {
  if (new RegExp(`(?<![a-z0-9])${pattern(term)}`, "i").test(value)) return 2;
  return new RegExp(pattern(term), "i").test(value) ? 1 : 0;
}

function cut(line: string, terms: string[]) {
  if (line.length <= SNIPPET) return line;
  const at = line.search(new RegExp(terms.map(pattern).join("|"), "i"));
  let start = at > SNIPPET / 2 ? line.indexOf(" ", at - SNIPPET / 3) + 1 : 0;
  if (start > at) start = at;
  let end = start + SNIPPET;
  if (end < line.length) end = Math.max(line.lastIndexOf(" ", end), Math.min(at + SNIPPET / 2, end));
  return `${start > 0 ? "…" : ""}${end < line.length ? `${line.slice(start, end).replace(/[\s.,:;·]+$/, "")}…` : line.slice(start)}`;
}

/** Entries that contain every word, best first. A match in a heading beats one in the text. */
export function search(index: SearchEntry[], query: string): SearchResult[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const found: (SearchResult & { score: number })[] = [];
  for (const entry of index) {
    const lineScores = entry.lines.map(() => 0);
    let score = 0;
    const all = terms.every((term) => {
      const body = entry.lines.reduce((best, line, i) => {
        const q = quality(term, line);
        lineScores[i] += q;
        return Math.max(best, q);
      }, 0);
      const best = Math.max(quality(term, entry.title) * 10, quality(term, entry.page) * 3, body * 2);
      score += best;
      return best > 0;
    });
    if (!all) continue;
    const top = Math.max(0, ...lineScores);
    // Words that appear together in one line are a better sign than words spread over a section.
    score += top;
    found.push({ entry, score, snippet: cut(entry.lines[lineScores.indexOf(top)] ?? "", terms) });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS);
}

/** Splits text so every second piece is a match, ready to wrap in <mark>. */
export function splitMatches(value: string, query: string): string[] {
  const terms = searchTerms(query).sort((a, b) => b.length - a.length);
  return terms.length ? value.split(new RegExp(`(${terms.map(pattern).join("|")})`, "gi")) : [value];
}
