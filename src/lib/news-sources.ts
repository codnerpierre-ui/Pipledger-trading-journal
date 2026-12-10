/** News, central bank and research feeds shown on the News page. Headlines link to the original article. */

export type NewsGroup = "news" | "centralbank" | "research";

export interface NewsSource {
  id: string;
  name: string;
  group: NewsGroup;
  url: string;
  home: string;
}

export const NEWS_SOURCES: NewsSource[] = [
  { id: "investinglive", name: "InvestingLive", group: "news", url: "https://investinglive.com/feed/", home: "https://investinglive.com" },
  { id: "investinglive-cb", name: "InvestingLive Central Banks", group: "centralbank", url: "https://investinglive.com/feed/centralbank", home: "https://investinglive.com" },
  { id: "fxstreet", name: "FXStreet", group: "news", url: "https://www.fxstreet.com/rss/news", home: "https://www.fxstreet.com" },
  { id: "fxstreet-analysis", name: "FXStreet Analysis", group: "research", url: "https://www.fxstreet.com/rss/analysis", home: "https://www.fxstreet.com" },
  { id: "ing", name: "ING THINK", group: "research", url: "https://think.ing.com/rss/", home: "https://think.ing.com" },
  { id: "fed", name: "Federal Reserve", group: "centralbank", url: "https://www.federalreserve.gov/feeds/press_monetary.xml", home: "https://www.federalreserve.gov" },
  { id: "ecb", name: "ECB", group: "centralbank", url: "https://www.ecb.europa.eu/rss/press.html", home: "https://www.ecb.europa.eu" },
  { id: "boe", name: "Bank of England", group: "centralbank", url: "https://www.bankofengland.co.uk/rss/news", home: "https://www.bankofengland.co.uk" },
];

export const GROUP_LABEL: Record<NewsGroup, string> = { news: "Live news", centralbank: "Central banks", research: "Research" };
