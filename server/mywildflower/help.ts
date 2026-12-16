/**
 * Help about using MyWildflower itself: the short articles in docs/help/*.md, searched by words. The connector's
 * mywildflower_app_help tool answers from them (host.ts). Questions about running a school belong to the Library.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface HelpArticle { file: string; title: string; keywords: string[]; body: string }

let cache: HelpArticle[] | null = null;

/** The articles, read once. The server runs from the repository folder (as for the platform's SQL files). */
export function helpArticles(dir = join(process.cwd(), "docs", "help")): HelpArticle[] {
  if (cache && dir === join(process.cwd(), "docs", "help")) return cache;
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md").sort();
  } catch {
    return [];
  }
  const out = files.map((file) => {
    const text = readFileSync(join(dir, file), "utf8");
    const lines = text.split("\n");
    const title = (lines[0] ?? "").replace(/^#\s*/, "").trim() || file;
    const kw = lines.find((l) => /^keywords:/i.test(l));
    const keywords = kw ? kw.replace(/^keywords:/i, "").split(",").map((k) => k.trim().toLowerCase()).filter(Boolean) : [];
    const body = lines.slice(1).filter((l) => !/^keywords:/i.test(l)).join("\n").trim();
    return { file, title, keywords, body };
  });
  if (dir === join(process.cwd(), "docs", "help")) cache = out;
  return out;
}

const STOP = new Set(["a", "an", "the", "i", "my", "me", "we", "our", "do", "does", "how", "what", "where", "is", "are", "can", "to", "of", "in", "on", "for", "it", "and", "or", "with", "this", "that", "be", "you", "your"]);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

/** The articles that best match the question, best first (all of them, by title only, when no question is given). */
export function searchHelp(question: string | undefined, limit = 3, articles = helpArticles()) {
  const q = words(question ?? "");
  if (!q.length) return { matches: [] as HelpArticle[], titles: articles.map((a) => a.title) };
  const phrase = (question ?? "").toLowerCase();
  const scored = articles
    .map((a) => {
      const title = words(a.title), body = words(a.body);
      let score = 0;
      for (const k of a.keywords) if (phrase.includes(k)) score += k.includes(" ") ? 6 : 4;
      for (const w of q) {
        if (title.includes(w)) score += 3;
        if (a.keywords.some((k) => k.split(/\s+/).includes(w))) score += 2;
        if (body.includes(w)) score += 1;
      }
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score);
  return { matches: scored.slice(0, limit).map((x) => x.a), titles: articles.map((a) => a.title) };
}
