import { loadEnv } from './env.mjs';
import { fetchJson } from './http.mjs';
import { canonicalUrl } from './utils.mjs';

/**
 * Tavily search client with caching per run and full query audit logging.
 */
export function createSearchClient({ log, audit, signal }) {
  const cache = new Map();
  let calls = 0;

  return {
    get callCount() {
      return calls;
    },
    async search(query, opts = {}) {
      const { TAVILY_API_KEY } = loadEnv();
      if (!TAVILY_API_KEY) {
        throw new Error('Missing TAVILY_API_KEY in .env (get a free key at tavily.com)');
      }
      const cacheKey = JSON.stringify({ query, opts });
      if (cache.has(cacheKey)) return cache.get(cacheKey);

      calls++;
      const payload = {
        query,
        max_results: opts.max_results ?? 6,
        search_depth: opts.search_depth ?? 'basic',
        ...(opts.include_domains?.length ? { include_domains: opts.include_domains } : {}),
        ...(opts.exclude_domains?.length ? { exclude_domains: opts.exclude_domains } : {}),
        ...(opts.topic ? { topic: opts.topic } : {}),
      };

      const { data } = await fetchJson('https://api.tavily.com/search', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TAVILY_API_KEY}` },
        body: payload,
        timeoutMs: 35000,
        signal,
      });

      const results = (data.results || [])
        .map(r => ({
          url: r.url || '',
          canonical: canonicalUrl(r.url || ''),
          title: r.title || '',
          text: (r.content || '').slice(0, 900),
          published_date: r.published_date || '',
          score: r.score ?? null,
        }))
        .filter(r => r.url && r.canonical);

      cache.set(cacheKey, results);
      audit?.searches?.push({
        at: new Date().toISOString(),
        query,
        include_domains: opts.include_domains || [],
        resultCount: results.length,
        urls: results.map(r => r.url),
      });
      log?.(`  [search] "${query.slice(0, 72)}" -> ${results.length} hits`);
      return results;
    },
  };
}
