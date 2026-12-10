/**
 * Tiny RSS 2.0 / RSS 1.0 / Atom parser for news headlines. Pure and dependency
 * free; it reads only what the news feed shows: title, link, date, a short
 * summary and a category.
 */

export interface FeedItem {
  title: string;
  link: string;
  date: string | null; // ISO
  summary: string;
  category: string | null;
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  ndash: "–", mdash: "—", hellip: "…", reg: "®", copy: "©", trade: "™", euro: "€", pound: "£", yen: "¥",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[code.toLowerCase()] ?? m;
  });
}

const unCdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

/** Strip tags and collapse whitespace. Entities are decoded twice because feeds often double-escape. */
export function plainText(html: string): string {
  const once = decodeEntities(unCdata(html));
  return decodeEntities(
    once
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function truncate(s: string, max = 220): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

function tag(block: string, names: string[]): string | null {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i");
    const m = block.match(re);
    if (m) return m[1];
  }
  return null;
}

function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]);
  const pick = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => !/rel=/i.test(a)) ?? links[0];
  return pick?.match(/href=["']([^"']+)["']/i)?.[1] ?? null;
}

/** Only allow web links, so a feed can't inject javascript: URLs. */
export function safeUrl(raw: string | null): string | null {
  if (!raw) return null;
  const s = decodeEntities(unCdata(raw)).trim();
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function toIso(raw: string | null): string | null {
  if (!raw) return null;
  const t = Date.parse(plainText(raw));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function parseFeed(xml: string, limit = 40): FeedItem[] {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  const items: FeedItem[] = [];
  for (const b of blocks.slice(0, limit)) {
    const title = plainText(tag(b, ["title"]) ?? "");
    const rssLink = tag(b, ["link"]);
    const link = safeUrl(rssLink && rssLink.trim() ? rssLink : atomLink(b)) ?? safeUrl(tag(b, ["guid", "id"]));
    if (!title || !link) continue;
    items.push({
      title,
      link,
      date: toIso(tag(b, ["pubDate", "dc:date", "published", "updated"])),
      summary: truncate(plainText(tag(b, ["description", "summary", "content:encoded", "content"]) ?? "")),
      category: (() => {
        const c = tag(b, ["category", "dc:subject"]);
        return c ? plainText(c).split(",")[0].trim() || null : null;
      })(),
    });
  }
  return items;
}

/** Which currencies a headline is about, by keyword. */
const CURRENCY_WORDS: Record<string, RegExp> = {
  USD: /\b(usd|dollar|fed|fomc|powell|treasur(y|ies)|nfp|non-?farm|u\.s\.|united states|us (cpi|ppi|gdp|jobs|data|yields|retail|inflation|payrolls|economy|wholesale|existing|consumer|jobless))/i,
  EUR: /\b(eur|euro|ecb|lagarde|eurozone|euro area|germany|german|bund)/i,
  GBP: /\b(gbp|pound|sterling|cable|boe|bank of england|bailey|uk\b|britain|british)/i,
  JPY: /\b(jpy|yen|boj|bank of japan|ueda|japan|japanese)/i,
  AUD: /\b(aud|aussie|rba|reserve bank of australia|australia)/i,
  NZD: /\b(nzd|kiwi|rbnz|new zealand)/i,
  CAD: /\b(cad|loonie|boc|bank of canada|macklem|canada|canadian)/i,
  CHF: /\b(chf|franc|snb|swiss)/i,
  XAU: /\b(gold|xau)/i,
};

export function currenciesIn(text: string): string[] {
  return Object.entries(CURRENCY_WORDS)
    .filter(([, re]) => re.test(text))
    .map(([c]) => c);
}
