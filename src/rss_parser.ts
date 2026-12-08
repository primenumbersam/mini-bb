import type { RssSource } from './types';

export interface FeedItem {
  title: string;
  link: string;
  summary: string;
  author: string;
  pubDate: string;
}

export interface ParsedFeed {
  title: string;
  items: FeedItem[];
  fetchedAt: string;
}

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

export function isPublicFeedUrl(raw: string): boolean {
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

/**
 * RSS 2.0 및 Atom XML 문자열을 파싱해 피드 아이템 목록을 반환한다.
 */
export function parseXmlFeed(xml: string, fallbackTitle: string): ParsedFeed {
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

/**
 * "라벨: https://..." 또는 "https://..." 형식의 여러 줄 텍스트를 RssSource 배열로 변환한다.
 */
export function parseRssSourcesText(text: string, defaultLabel = 'RSS'): RssSource[] {
  const sources: RssSource[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*-\s*/, '').trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    const colonIdx = line.indexOf(': http');
    let label = defaultLabel;
    let rawUrl = line;

    if (colonIdx !== -1) {
      label = line.slice(0, colonIdx).trim() || defaultLabel;
      rawUrl = line.slice(colonIdx + 2).trim();
    } else {
      try {
        label = new URL(rawUrl).hostname;
      } catch {
        label = defaultLabel;
      }
    }

    const url = sanitizeHttpUrl(rawUrl);
    if (!url) continue;

    sources.push({
      id: `rss-${sources.length}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      url,
    });
  }

  return sources;
}

export function formatRssSourcesText(sources: RssSource[]): string {
  return sources.map((s) => (s.label ? `${s.label}: ${s.url}` : s.url)).join('\n');
}
