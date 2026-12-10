/**
 * Interface translations. The English text is the key, so anything not listed
 * yet simply stays in English. Keep finance terms traders use in English
 * (CPI, NFP, PMI, pips, lot) as they are in French and Spanish trading too.
 */

export const LANGS = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
] as const;
export type Lang = (typeof LANGS)[number]["code"];

export type Dict = Record<string, string>;

/**
 * The French and Spanish dictionaries live in fr.json / es.json and are loaded
 * only when that language is picked, so English pages don't download them.
 */
export async function loadDict(lang: Lang): Promise<Dict> {
  if (lang === "fr") return (await import("./fr.json")).default as Dict;
  if (lang === "es") return (await import("./es.json")).default as Dict;
  return {};
}

// Numbers, money, percents, R multiples… are swapped for {0}, {1} so one entry
// like "{0} closed trades" covers every count.
const NUM = /[+\-−]?[$€£]?\d[\d,.:]*(?:%|[KMBR]\b|bp\b|x\b)?/g;

const DATE_WORD = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)\b/g;

// Entries with named holes ("Keep sizing up your A-grade setup: {name}.") become regexes.
const patternCache = new WeakMap<Dict, { re: RegExp; to: string; names: string[] }[]>();
function patterns(d: Dict) {
  let list = patternCache.get(d);
  if (!list) {
    list = [];
    for (const [k, to] of Object.entries(d)) {
      if (!/\{[a-z]\w*\}/.test(k)) continue;
      const names: string[] = [];
      const src = k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{([a-z]\w*)\\?\}/g, (_, n) => {
        names.push(n);
        return "(.+?)";
      });
      list.push({ re: new RegExp(`^${src}$`), to, names });
    }
    patternCache.set(d, list);
  }
  return list;
}

function lookup(d: Dict, text: string): string | null {
  if (d[text]) return d[text];
  // Keep the spaces around a phrase (" (offline)") and look up the words.
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const core = m[2];
  if (!core) return null;
  if (core !== text && d[core]) return m[1] + d[core] + m[3];
  const nums = core.match(NUM);
  if (nums) {
    let i = 0;
    const key = core.replace(NUM, () => `{${i++}}`);
    const to = d[key];
    if (to) return m[1] + to.replace(/\{(\d+)\}/g, (_, n) => nums[Number(n)] ?? "") + m[3];
  }
  // English day and month names inside dates ("Mon, Jun 22, 2026"): swap the names only.
  if (/\d/.test(core) && DATE_WORD.test(core)) {
    DATE_WORD.lastIndex = 0;
    const out = core.replace(DATE_WORD, (w) => d[`@${w}`] ?? w);
    DATE_WORD.lastIndex = 0;
    if (out !== core) return m[1] + out + m[3];
  }
  for (const p of patterns(d)) {
    const hit = p.re.exec(core);
    if (hit) {
      let out = p.to;
      p.names.forEach((n, j) => {
        out = out.replace(`{${n}}`, translate(d, hit[j + 1]));
      });
      return m[1] + out + m[3];
    }
  }
  return null;
}

/** Translate English UI text. Titles like "Currency strength · H1" are translated part by part. */
export function translate(d: Dict | null | undefined, text: string): string {
  if (!d || !text) return text;
  const hit = lookup(d, text);
  if (hit != null) return hit;
  if (text.includes(" · ")) return text.split(" · ").map((p) => lookup(d, p) ?? p).join(" · ");
  return text;
}

export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v);
