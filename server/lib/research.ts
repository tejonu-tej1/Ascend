import dns from 'node:dns/promises';
import net from 'node:net';
import { resolveProviderCredential } from './llm.js';

export interface SearchResultItem {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  engine: string;
}

export interface FetchedPageResult {
  url: string;
  title: string;
  domain: string;
  content: string;
  httpStatus: number | null;
  accessStatus: 'fetched' | 'snippet_only' | 'blocked' | 'failed';
  error?: string;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (norm.startsWith('::ffff:')) return isPrivateIp(norm.slice(7));
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Access to local/internal hostnames is blocked.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Access to private IP addresses is blocked.');
  } else {
    const addrs = await dns.lookup(hostname, { all: true });
    if (addrs.length === 0) throw new Error('Hostname could not be resolved.');
    for (const a of addrs) {
      if (isPrivateIp(a.address)) throw new Error('Hostname resolves to a blocked private IP address.');
    }
  }
  return parsed;
}

function getDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return 'unknown';
  }
}

function stripHtml(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim();
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: cleaned };
}

export async function multiSourceWebSearch(
  userId: string,
  query: string,
  maxResults = 8
): Promise<{ results: SearchResultItem[]; enginesUsed: string[]; warnings: string[] }> {
  const results: SearchResultItem[] = [];
  const enginesUsed: string[] = [];
  const warnings: string[] = [];
  const seenUrls = new Set<string>();

  const addResult = (item: SearchResultItem) => {
    if (!item.url || seenUrls.has(item.url)) return;
    try {
      const u = new URL(item.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      seenUrls.add(item.url);
      results.push({ ...item, domain: getDomain(item.url) });
    } catch {
      // skip invalid url
    }
  };

  // 1. Tavily Search API (if configured)
  const tavily = resolveProviderCredential(userId, 'tavily');
  if (tavily.key) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: tavily.key, query, max_results: maxResults, include_answer: false }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const json = (await res.json()) as { results?: Array<{ title: string; url: string; content: string }> };
        enginesUsed.push('Tavily');
        for (const r of json.results || []) {
          addResult({ title: r.title, url: r.url, domain: getDomain(r.url), snippet: r.content || '', engine: 'Tavily' });
        }
      } else {
        warnings.push(`Tavily returned HTTP ${res.status}`);
      }
    } catch (e) {
      warnings.push(`Tavily error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 2. Brave Search API (if configured)
  const brave = resolveProviderCredential(userId, 'brave');
  if (brave.key) {
    try {
      const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`, {
        headers: { 'X-Subscription-Token': brave.key, Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const json = (await res.json()) as { web?: { results?: Array<{ title: string; url: string; description: string }> } };
        enginesUsed.push('Brave Search');
        for (const r of json.web?.results || []) {
          addResult({ title: r.title, url: r.url, domain: getDomain(r.url), snippet: r.description || '', engine: 'Brave Search' });
        }
      } else {
        warnings.push(`Brave Search returned HTTP ${res.status}`);
      }
    } catch (e) {
      warnings.push(`Brave Search error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 3. Public DuckDuckGo HTML fallback when fewer than maxResults
  if (results.length < maxResults) {
    try {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ASCEND-ResearchBot/1.0)' },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const html = await res.text();
        enginesUsed.push('DuckDuckGo HTML');
        const linkRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
        const snippets = [...html.matchAll(snippetRegex)].map((m) => stripHtml(m[1]).text);
        let match: RegExpExecArray | null;
        let idx = 0;
        while ((match = linkRegex.exec(html)) !== null && results.length < maxResults) {
          let url = match[1];
          if (url.includes('uddg=')) {
            const parsedUddg = new URL(url, 'https://duckduckgo.com').searchParams.get('uddg');
            if (parsedUddg) url = decodeURIComponent(parsedUddg);
          }
          const title = stripHtml(match[2]).text;
          addResult({
            title: title || url,
            url,
            domain: getDomain(url),
            snippet: snippets[idx] || '',
            engine: 'DuckDuckGo',
          });
          idx++;
        }
      } else {
        warnings.push(`DuckDuckGo fallback returned HTTP ${res.status}`);
      }
    } catch (e) {
      warnings.push(`DuckDuckGo fallback unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 4. Wikipedia API fallback for factual/encyclopedic coverage
  if (results.length < maxResults) {
    try {
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=4&origin=*`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
        };
        if (json.query?.search?.length) {
          enginesUsed.push('Wikipedia');
          for (const s of json.query.search) {
            if (results.length >= maxResults) break;
            const url = `https://en.wikipedia.org/?curid=${s.pageid}`;
            addResult({
              title: s.title,
              url,
              domain: 'en.wikipedia.org',
              snippet: stripHtml(s.snippet || '').text,
              engine: 'Wikipedia',
            });
          }
        }
      }
    } catch (e) {
      warnings.push(`Wikipedia search unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return { results: results.slice(0, maxResults), enginesUsed: [...new Set(enginesUsed)], warnings };
}

export async function fetchPageSafely(rawUrl: string, maxChars = 12000): Promise<FetchedPageResult> {
  const domain = getDomain(rawUrl);
  try {
    const safeUrl = await assertSafePublicUrl(rawUrl);
    const res = await fetch(safeUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ASCEND-ResearchBot/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return {
        url: rawUrl,
        title: '',
        domain,
        content: '',
        httpStatus: res.status,
        accessStatus: 'blocked',
        error: `Access blocked by remote site (HTTP ${res.status}).`,
      };
    }
    if (!res.ok) {
      return {
        url: rawUrl,
        title: '',
        domain,
        content: '',
        httpStatus: res.status,
        accessStatus: 'failed',
        error: `Remote site returned HTTP ${res.status}.`,
      };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = (await res.text()).slice(0, 400000);
    if (contentType.includes('text/html') || rawText.trim().startsWith('<')) {
      const { title, text } = stripHtml(rawText);
      const lower = text.toLowerCase();
      if (lower.includes('verify you are human') || lower.includes('cf-turnstile') || lower.includes('enable javascript and cookies to continue')) {
        return {
          url: rawUrl,
          title,
          domain,
          content: '',
          httpStatus: res.status,
          accessStatus: 'blocked',
          error: 'Source appears gated by an anti-bot or JavaScript challenge.',
        };
      }
      return {
        url: rawUrl,
        title,
        domain,
        content: text.slice(0, maxChars),
        httpStatus: res.status,
        accessStatus: text.length > 80 ? 'fetched' : 'snippet_only',
      };
    }
    return {
      url: rawUrl,
      title: '',
      domain,
      content: rawText.slice(0, maxChars),
      httpStatus: res.status,
      accessStatus: 'fetched',
    };
  } catch (e) {
    return {
      url: rawUrl,
      title: '',
      domain,
      content: '',
      httpStatus: null,
      accessStatus: 'failed',
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
