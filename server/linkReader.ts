import type { LinkContextItem } from '../src/types.js';

const URL_REGEX = /https?:\/\/[^\s<>"'`)\]]+/gi;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / carrier-grade NAT checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  return false;
}

export function extractSafeUrls(text: string): string[] {
  const matches = text.match(URL_REGEX) || [];
  const unique = new Set<string>();

  for (const raw of matches) {
    // Strip trailing punctuation often included when pasting links in sentences
    const cleaned = raw.replace(/[.,!?;:]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (isPrivateOrBlockedHost(parsed.hostname)) continue;
      unique.add(parsed.toString());
    } catch {
      continue;
    }
    if (unique.size >= 3) break;
  }

  return Array.from(unique);
}

export async function fetchLinksWithJina(text: string): Promise<{
  links: LinkContextItem[];
  contextBlock: string;
}> {
  const urls = extractSafeUrls(text);
  if (urls.length === 0) {
    return { links: [], contextBlock: '' };
  }

  const results = await Promise.all(
    urls.map(async (targetUrl): Promise<{ item: LinkContextItem; fullText: string }> => {
      const jinaUrl = `https://r.jina.ai/${targetUrl}`;
      try {
        const res = await fetch(jinaUrl, {
          method: 'GET',
          headers: {
            Accept: 'text/plain, text/markdown',
            'User-Agent': 'NasStudioAI/1.0',
          },
          signal: AbortSignal.timeout(9000),
        });

        if (!res.ok) {
          return {
            item: {
              url: targetUrl,
              title: new URL(targetUrl).hostname,
              excerpt: `Could not read page (HTTP ${res.status}).`,
              fetchedOk: false,
            },
            fullText: '',
          };
        }

        const rawMarkdown = await res.text();
        const trimmed = rawMarkdown.slice(0, 12000).trim();
        const titleMatch = trimmed.match(/^Title:\s*(.+)$/m);
        const title = titleMatch ? titleMatch[1].trim() : new URL(targetUrl).hostname;
        const cleanBody = trimmed
          .replace(/^Title:.*$/m, '')
          .replace(/^URL Source:.*$/m, '')
          .trim();

        return {
          item: {
            url: targetUrl,
            title,
            excerpt: cleanBody.slice(0, 180) + (cleanBody.length > 180 ? '...' : ''),
            fetchedOk: Boolean(trimmed),
          },
          fullText: trimmed,
        };
      } catch (err) {
        return {
          item: {
            url: targetUrl,
            title: new URL(targetUrl).hostname,
            excerpt: err instanceof Error ? err.message : 'Failed to fetch webpage.',
            fetchedOk: false,
          },
          fullText: '',
        };
      }
    })
  );

  const successfulBlocks = results
    .filter((r) => r.fullText)
    .map((r, idx) => `[Webpage ${idx + 1}: ${r.item.url}]\n${r.fullText}`)
    .join('\n\n---\n\n');

  return {
    links: results.map((r) => r.item),
    contextBlock: successfulBlocks,
  };
}
