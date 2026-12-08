import { isPublicFeedUrl, parseXmlFeed, type ParsedFeed } from '../src/rss_parser';

const CACHE_TTL_MS = 60_000;
const feedCache = new Map<string, { data: ParsedFeed; expiresAt: number }>();

interface ServerlessReq {
  method?: string;
  url?: string;
}

interface ServerlessRes {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body: string) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const reqUrl = new URL(req.url ?? '/api/rss', 'http://localhost');
  const feedUrl = reqUrl.searchParams.get('url')?.trim() ?? '';
  const fallbackTitle = reqUrl.searchParams.get('title')?.trim() || 'RSS';
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

  if (!feedUrl || !isPublicFeedUrl(feedUrl)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Invalid or disallowed feed URL' }));
    return;
  }

  const now = Date.now();
  const cached = feedCache.get(feedUrl);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.end(JSON.stringify(cached.data));
    return;
  }

  try {
    const upstream = await fetch(feedUrl, {
      headers: { 'User-Agent': 'mini-bb-rss-reader/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: `Upstream HTTP ${upstream.status}` }));
      return;
    }

    const xml = await upstream.text();
    const parsed = parseXmlFeed(xml, fallbackTitle);
    feedCache.set(feedUrl, { data: parsed, expiresAt: now + CACHE_TTL_MS });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.end(JSON.stringify(parsed));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Feed fetch failed';
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  }
}
