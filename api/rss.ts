interface FeedItem {
  title: string;
  link: string;
  summary: string;
  author: string;
  pubDate: string;
}

interface ParsedFeed {
  title: string;
  items: FeedItem[];
  fetchedAt: string;
}

interface ServerlessReq {
  method?: string;
  url?: string;
}

interface ServerlessRes {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body: string) => void;
}

const CACHE_TTL_MS = 60_000;
const feedCache = new Map<string, { data: ParsedFeed; expiresAt: number }>();

function unwrapCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
  };
  const decodeOnce = (str: string): string =>
    str
      .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => named[m] ?? m)
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
      );

  return decodeOnce(decodeOnce(text));
}

function stripHtml(html: string): string {
  return decodeEntities(unwrapCdata(html))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? match[1].trim() : '';
}

function extractAtomLink(block: string): string {
  const altMatch = block.match(
    /<link[^>]*rel=['"]alternate['"][^>]*href=['"]([^'"]+)['"][^>]*\/?>/i,
  );
  if (altMatch) return decodeEntities(altMatch[1]);
  const hrefMatch = block.match(/<link[^>]*href=['"]([^'"]+)['"][^>]*\/?>/i);
  if (hrefMatch) return decodeEntities(hrefMatch[1]);
  return stripHtml(extractTag(block, 'link'));
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function isPublicFeedUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseXmlFeed(xml: string, fallbackTitle: string): ParsedFeed {
  const isAtom = /<feed[\s>]/i.test(xml);
  const itemTag = isAtom ? 'entry' : 'item';
  const blocks =
    xml.match(new RegExp(`<${itemTag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${itemTag}>`, 'gi')) ?? [];

  const headerPart = xml.split(new RegExp(`<${itemTag}[\\s>]`, 'i'))[0] ?? '';
  const feedTitle = stripHtml(extractTag(headerPart, 'title')) || fallbackTitle;

  const items: FeedItem[] = blocks.slice(0, 30).map((block) => {
    const title = stripHtml(extractTag(block, 'title')) || '(제목 없음)';
    const rawLink = isAtom ? extractAtomLink(block) : stripHtml(extractTag(block, 'link'));
    const link = sanitizeHttpUrl(rawLink);

    const rawBody =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const cleanBody = stripHtml(rawBody);
    const summary = cleanBody.length > 160 ? `${cleanBody.slice(0, 160)}…` : cleanBody;

    const rawAuthor = isAtom
      ? extractTag(extractTag(block, 'author'), 'name') || extractTag(block, 'author')
      : extractTag(block, 'author') || extractTag(block, 'dc:creator');
    const author = stripHtml(rawAuthor);

    const pubDate = stripHtml(
      extractTag(block, 'pubDate') ||
        extractTag(block, 'published') ||
        extractTag(block, 'updated'),
    );

    return { title, link, summary, author, pubDate };
  });

  return {
    title: feedTitle,
    items,
    fetchedAt: new Date().toISOString(),
  };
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
