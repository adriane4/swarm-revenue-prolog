import { deepAnalyzeLead } from "./prolog_bridge.js";

export type RadarSite =
  | "github_issues"
  | "stackoverflow"
  | "stackexchange_ai"
  | "hacker_news"
  | "dev_to"
  | "lobsters"
  | "producthunt_rss"
  | "hashnode";

export interface LiveRadarLead {
  id: string;
  site: RadarSite;
  title: string;
  url: string;
  author: string;
  excerpt: string;
  createdAt: string;
  ageMinutes: number;
  freshnessTag: string;
  urgencyScore: number;
  category: string;
  recommendedPriceUsd: number;
  lang: string;
  sniperPitch: string;
  replyCount: number;
  isLiveUnanswered: boolean;
}

export interface SiteScanStatus {
  site: RadarSite;
  ok: boolean;
  found: number;
  error?: string;
  latencyMs: number;
}

export interface LiveRadarReport {
  scannedAt: string;
  query: string;
  totalLeads: number;
  hotLeadsCount: number;
  botsBlocked: number;
  sites: SiteScanStatus[];
  leads: LiveRadarLead[];
}

const BOT_PATTERN = /\[bot\]|dependabot|renovate|github-actions|codecov|stale|mergify|snyk-bot|netlify|vercel\[bot\]/i;

function isBotAuthor(author: string): boolean {
  const clean = String(author || "").trim();
  if (!clean) return false;
  return BOT_PATTERN.test(clean);
}

function calcAgeMinutes(isoDate: string): number {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 9999;
  return Math.max(0, Math.round((Date.now() - ts) / 60000));
}

function formatFreshness(ageMin: number): string {
  if (ageMin <= 15) return `LIVE ${ageMin}m ago`;
  if (ageMin <= 60) return `HOT ${ageMin}m ago`;
  if (ageMin <= 360) return `${Math.round(ageMin / 60)}h ago`;
  if (ageMin <= 1440) return `${Math.round(ageMin / 60)}h ago`;
  return `${Math.round(ageMin / 1440)}d ago`;
}

function makeLead(input: {
  id: string;
  site: RadarSite;
  title: string;
  url: string;
  author: string;
  excerpt: string;
  createdAt: string;
  replyCount?: number;
}): LiveRadarLead {
  const ageMinutes = calcAgeMinutes(input.createdAt);
  const analysis = deepAnalyzeLead(`${input.title} ${input.excerpt}`, ageMinutes, input.site);
  const replyCount = input.replyCount ?? 0;
  return {
    id: input.id,
    site: input.site,
    title: String(input.title || "").slice(0, 180),
    url: input.url,
    author: input.author || "community_user",
    excerpt: String(input.excerpt || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220),
    createdAt: input.createdAt,
    ageMinutes,
    freshnessTag: formatFreshness(ageMinutes),
    urgencyScore: analysis.urgencyScore,
    category: analysis.category,
    recommendedPriceUsd: analysis.recommendedPriceUsd,
    lang: analysis.lang,
    sniperPitch: analysis.sniperPitch,
    replyCount,
    isLiveUnanswered: replyCount === 0 && ageMinutes <= 360,
  };
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      headers: {
        "User-Agent": "SwarmLiveRadar/2.0 (real-public-feed-reader)",
        ...(init?.headers || {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function scanGithubIssues(query: string): Promise<{ leads: LiveRadarLead[]; botsBlocked: number }> {
  const q = encodeURIComponent(`is:issue is:open comments:0 ${query}`.trim());
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }
  const res = await fetchWithTimeout(
    `https://api.github.com/search/issues?q=${q}&sort=created&order=desc&per_page=10`,
    { headers }
  );
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const data = await res.json();
  const leads: LiveRadarLead[] = [];
  let botsBlocked = 0;
  for (const item of data?.items || []) {
    const author = item?.user?.login || "";
    const isBotType = String(item?.user?.type || "").toLowerCase() === "bot";
    if (isBotType || isBotAuthor(author)) {
      botsBlocked += 1;
      continue;
    }
    leads.push(
      makeLead({
        id: `gh_${item.id}`,
        site: "github_issues",
        title: item.title || "Open GitHub issue",
        url: item.html_url,
        author,
        excerpt: item.body || "",
        createdAt: item.created_at,
        replyCount: Number(item.comments || 0),
      })
    );
  }
  return { leads, botsBlocked };
}

async function scanStackExchange(site: "stackoverflow" | "ai", radarSite: RadarSite): Promise<LiveRadarLead[]> {
  const res = await fetchWithTimeout(
    `https://api.stackexchange.com/2.3/questions/unanswered?order=desc&sort=creation&site=${site}&pagesize=8&filter=default`
  );
  if (!res.ok) throw new Error(`StackExchange(${site}) HTTP ${res.status}`);
  const data = await res.json();
  return (data?.items || []).map((item: any) =>
    makeLead({
      id: `se_${site}_${item.question_id}`,
      site: radarSite,
      title: String(item.title || "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"),
      url: item.link,
      author: item?.owner?.display_name || "user",
      excerpt: `Tags: ${(item.tags || []).join(", ")}`,
      createdAt: new Date((item.creation_date || Date.now() / 1000) * 1000).toISOString(),
      replyCount: Number(item.answer_count || 0),
    })
  );
}

async function scanHackerNews(query: string): Promise<LiveRadarLead[]> {
  const q = encodeURIComponent(query || "help");
  const res = await fetchWithTimeout(
    `https://hn.algolia.com/api/v1/search_by_date?query=${q}&tags=ask_hn&hitsPerPage=8`
  );
  if (!res.ok) throw new Error(`HN HTTP ${res.status}`);
  const data = await res.json();
  return (data?.hits || []).map((item: any) =>
    makeLead({
      id: `hn_${item.objectID}`,
      site: "hacker_news",
      title: item.title || "Ask HN",
      url: item.url || `https://news.ycombinator.com/item?id=${item.objectID}`,
      author: item.author || "hn_user",
      excerpt: item.story_text || "",
      createdAt: item.created_at || new Date().toISOString(),
      replyCount: Number(item.num_comments || 0),
    })
  );
}

async function scanDevTo(): Promise<LiveRadarLead[]> {
  const res = await fetchWithTimeout("https://dev.to/api/articles?tag=help&per_page=8");
  if (!res.ok) throw new Error(`Dev.to HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data.map((item: any) =>
    makeLead({
      id: `devto_${item.id}`,
      site: "dev_to",
      title: item.title || "Dev.to help post",
      url: item.url,
      author: item?.user?.username || "dev",
      excerpt: item.description || "",
      createdAt: item.published_at || new Date().toISOString(),
      replyCount: Number(item.comments_count || 0),
    })
  );
}

async function scanLobsters(): Promise<LiveRadarLead[]> {
  const res = await fetchWithTimeout("https://lobste.rs/newest.json");
  if (!res.ok) throw new Error(`Lobsters HTTP ${res.status}`);
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("json")) throw new Error("Lobsters returned non-JSON");
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data.slice(0, 8).map((item: any) =>
    makeLead({
      id: `lob_${item.short_id}`,
      site: "lobsters",
      title: item.title || "Lobsters post",
      url: item.comments_url || item.url,
      author: item.submitter_user || "lobsters_user",
      excerpt: (item.tags || []).join(", "),
      createdAt: item.created_at || new Date().toISOString(),
      replyCount: Number(item.comment_count || 0),
    })
  );
}

async function scanProductHuntRss(): Promise<LiveRadarLead[]> {
  const res = await fetchWithTimeout("https://www.producthunt.com/feed");
  if (!res.ok) throw new Error(`ProductHunt RSS HTTP ${res.status}`);
  const xml = await res.text();
  const entries = xml.split("<entry>").slice(1, 7);
  return entries
    .map((entry, idx) => {
      const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const linkMatch = entry.match(/<link[^>]*href="([^"]+)"/i);
      const dateMatch = entry.match(/<published>([^<]+)<\/published>/i) || entry.match(/<updated>([^<]+)<\/updated>/i);
      const authorMatch = entry.match(/<name>([^<]+)<\/name>/i);
      const title = (titleMatch?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").trim();
      const url = linkMatch?.[1] || "https://www.producthunt.com";
      if (!title) return null;
      return makeLead({
        id: `ph_${Buffer.from(url).toString("base64").slice(0, 10)}_${idx}`,
        site: "producthunt_rss",
        title,
        url,
        author: authorMatch?.[1] || "maker",
        excerpt: "Fresh Product Hunt launch — potential landing/SEO/conversion lead",
        createdAt: dateMatch?.[1] || new Date().toISOString(),
        replyCount: 0,
      });
    })
    .filter(Boolean) as LiveRadarLead[];
}

async function scanHashnodeOptional(): Promise<LiveRadarLead[]> {
  const res = await fetchWithTimeout("https://gql.hashnode.com/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `{ feed(first: 5, filter: { type: RECENT }) { edges { node { id title url brief publishedAt author { username } } } } }`,
    }),
  });
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || !contentType.includes("application/json")) {
    throw new Error(`Hashnode GraphQL unavailable (${res.status}, ${contentType.split(";")[0] || "non-json"})`);
  }
  const json = await res.json();
  const edges = json?.data?.feed?.edges || [];
  return edges.map((e: any) => {
    const n = e?.node || {};
    return makeLead({
      id: `hnnode_${n.id}`,
      site: "hashnode",
      title: n.title || "Hashnode article",
      url: n.url || "https://hashnode.com",
      author: n?.author?.username || "author",
      excerpt: n.brief || "",
      createdAt: n.publishedAt || new Date().toISOString(),
      replyCount: 0,
    });
  });
}

export async function runGlobalLiveRadar(query = "help"): Promise<LiveRadarReport> {
  const cleanQuery = String(query || "help").trim().slice(0, 60) || "help";
  const allLeads: LiveRadarLead[] = [];
  const sites: SiteScanStatus[] = [];
  let botsBlocked = 0;

  const tasks: Array<{ site: RadarSite; fn: () => Promise<{ leads: LiveRadarLead[]; botsBlocked?: number }> }> = [
    { site: "github_issues", fn: () => scanGithubIssues(cleanQuery) },
    { site: "stackoverflow", fn: async () => ({ leads: await scanStackExchange("stackoverflow", "stackoverflow") }) },
    { site: "stackexchange_ai", fn: async () => ({ leads: await scanStackExchange("ai", "stackexchange_ai") }) },
    { site: "hacker_news", fn: async () => ({ leads: await scanHackerNews(cleanQuery) }) },
    { site: "dev_to", fn: async () => ({ leads: await scanDevTo() }) },
    { site: "lobsters", fn: async () => ({ leads: await scanLobsters() }) },
    { site: "producthunt_rss", fn: async () => ({ leads: await scanProductHuntRss() }) },
    { site: "hashnode", fn: async () => ({ leads: await scanHashnodeOptional() }) },
  ];

  await Promise.all(
    tasks.map(async (t) => {
      const t0 = Date.now();
      try {
        const result = await t.fn();
        allLeads.push(...result.leads);
        botsBlocked += result.botsBlocked || 0;
        sites.push({ site: t.site, ok: true, found: result.leads.length, latencyMs: Date.now() - t0 });
      } catch (err: any) {
        sites.push({
          site: t.site,
          ok: false,
          found: 0,
          error: String(err?.message || err).slice(0, 110),
          latencyMs: Date.now() - t0,
        });
      }
    })
  );

  // Deduplicate by URL and sort freshest first, unanswered prioritized.
  const seenUrls = new Set<string>();
  const uniqueLeads = allLeads.filter((l) => {
    if (!l.url || seenUrls.has(l.url)) return false;
    seenUrls.add(l.url);
    return true;
  });

  uniqueLeads.sort((a, b) => {
    if (a.ageMinutes !== b.ageMinutes) return a.ageMinutes - b.ageMinutes;
    return b.urgencyScore - a.urgencyScore;
  });

  const hotLeadsCount = uniqueLeads.filter((l) => l.ageMinutes <= 180 && l.replyCount === 0).length;

  return {
    scannedAt: new Date().toISOString(),
    query: cleanQuery,
    totalLeads: uniqueLeads.length,
    hotLeadsCount,
    botsBlocked,
    sites,
    leads: uniqueLeads,
  };
}
