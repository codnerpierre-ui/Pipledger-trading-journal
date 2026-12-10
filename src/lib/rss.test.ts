import { describe, expect, it } from "vitest";
import { currenciesIn, decodeEntities, parseFeed, plainText, safeUrl, truncate } from "./rss";

const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>X</title>
<item>
  <title><![CDATA[FOMC preview: what markets price &amp; why]]></title>
  <link>https://investinglive.com/central-banks/fomc-preview/</link>
  <pubDate>Wed, 09 Dec 2026 08:56:03 GMT</pubDate>
  <description><![CDATA[<p>The Fed is <b>expected</b> to hold.</p><script>alert(1)</script>]]></description>
  <category><![CDATA[Central Banks]]></category>
</item>
<item><title>No link here</title></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry>
  <title type="html">ECB holds &#8211; Lagarde speaks</title>
  <link rel="alternate" href="https://example.com/ecb"/>
  <updated>2026-12-04T13:00:00Z</updated>
  <summary>Rates unchanged.</summary>
</entry></feed>`;

const rdf = `<rdf:RDF><item><title><![CDATA[FX Daily: Dollar slips]]></title><link>https://think.ing.com/articles/fx-daily/</link><dc:date>2026-12-09T07:55:00+00:00</dc:date><description><![CDATA[Short &amp;amp; sweet]]></description><dc:subject><![CDATA[FX, United States]]></dc:subject></item></rdf:RDF>`;

describe("parseFeed", () => {
  it("reads RSS 2.0 items and drops ones without a safe link", () => {
    const items = parseFeed(rss);
    expect(items.length).toBe(1);
    expect(items[0]).toEqual({
      title: "FOMC preview: what markets price & why",
      link: "https://investinglive.com/central-banks/fomc-preview/",
      date: "2026-12-09T08:56:03.000Z",
      summary: "The Fed is expected to hold.",
      category: "Central Banks",
    });
  });
  it("reads Atom entries", () => {
    const [e] = parseFeed(atom);
    expect(e.title).toBe("ECB holds – Lagarde speaks");
    expect(e.link).toBe("https://example.com/ecb");
    expect(e.date).toBe("2026-12-04T13:00:00.000Z");
  });
  it("reads RSS 1.0 with dc:date and double-escaped text", () => {
    const [e] = parseFeed(rdf);
    expect(e.date).toBe("2026-12-09T07:55:00.000Z");
    expect(e.summary).toBe("Short & sweet");
    expect(e.category).toBe("FX");
  });
});

describe("helpers", () => {
  it("decodes entities and strips html", () => {
    expect(decodeEntities("&lt;b&gt; &#39;x&#x27; &rsquo;")).toBe("<b> 'x' ’");
    expect(plainText("<p>a</p>\n<p>b</p>")).toBe("a b");
  });
  it("truncates at a word boundary", () => {
    expect(truncate("one two three four", 12)).toBe("one two…");
    expect(truncate("short", 12)).toBe("short");
  });
  it("only allows http(s) links", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl(" https://a.com/x ")).toBe("https://a.com/x");
  });
  it("tags currencies by keyword", () => {
    expect(currenciesIn("BoC hikes as Macklem flags inflation")).toEqual(["CAD"]);
    expect(currenciesIn("Fed holds; dollar firms vs yen")).toEqual(["USD", "JPY"]);
    expect(currenciesIn("Gold slips as US yields climb")).toEqual(["USD", "XAU"]);
    expect(currenciesIn("Tell us what you think")).toEqual([]);
  });
});
