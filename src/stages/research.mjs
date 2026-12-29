import { COMPETITOR_DRONE_VENDORS, LOW_CREDIBILITY_DOMAINS } from '../config.mjs';
import { canonicalUrl, cleanDomain, compactHits, norm } from '../utils.mjs';

/**
 * Stage 2: Deep Account Research + Trigger Extraction + Competitor Drone Check.
 * Preserves raw search snippets alongside synthesized facts for full auditability.
 */
export async function researchAccount({ brief, company, search, llm, log, failures }) {
  const year = new Date().getFullYear();
  const prevYear = year - 1;
  log(`Stage 2 — Researching ${company.name} (${company.country || company.segment})`);

  const queries = [
    `${company.name} expansion investment project ${prevYear} ${year}`,
    `${company.name} safety incident HSE tailings contractors automation`,
    `${company.name} drone autonomous inspection technology`,
    `${company.name} official website`,
  ];

  const allHits = [];
  for (const q of queries) {
    try {
      const hits = await search.search(q, { max_results: 5 });
      allHits.push(...hits);
    } catch (err) {
      failures.push({
        stage: 'research',
        entity: company.name,
        issue: `Research query failed ("${q.slice(0, 50)}"): ${err.message}`,
        fix: 'Retry once Tavily rate limit clears.',
      });
    }
  }

  const rawDedup = dedupeHits(allHits);
  const credibleHits = rawDedup.filter(h => {
    const d = cleanDomain(h.url);
    return !LOW_CREDIBILITY_DOMAINS.some(bad => d === bad || d.endsWith(`.${bad}`));
  });
  // Only fall back to social/low-credibility domains if literally zero primary hits exist
  const hits = credibleHits.length >= 2 ? credibleHits : rawDedup;
  const byCanon = new Map(hits.map(h => [h.canonical, h]));

  // Best-effort official domain discovery if Stage 1 left it blank
  let discoveredDomain = cleanDomain(company.domain || '');
  if (!discoveredDomain) {
    const guessHit = hits.find(h => {
      const d = cleanDomain(h.url);
      if (!d) return false;
      const root = d.split('.')[0];
      return root.length >= 3 && norm(company.name).replace(/[^a-z0-9]/g, '').includes(root);
    });
    if (guessHit) discoveredDomain = cleanDomain(guessHit.url);
  }

  // Deterministic scan for competing drone-in-a-box vendors in retrieved snippets (recording source URL!)
  const competitorHits = [];
  for (const v of COMPETITOR_DRONE_VENDORS) {
    const matchHit = hits.find(h => norm(`${h.title} ${h.text}`).includes(v));
    if (matchHit) competitorHits.push({ vendor: v, url: matchHit.url });
  }
  const competitorMentions = competitorHits.map(c => c.vendor);

  const parsed = await llm.json(
    `Produce a factual B2B research brief on "${company.name}" to support outreach with this angle: "${brief.angle}".

Use ONLY the supplied DATA. Every fact and trigger MUST include an exact URL copied from DATA.
Do NOT claim the company uses contractors unless DATA explicitly states it.
Do NOT invent dates, numbers, site names, or incidents.
Only populate "competitor_risk" if DATA explicitly names a drone-in-a-box vendor deployed by or evaluated at "${company.name}" (include vendor + source URL); otherwise leave it empty string "".

Return JSON:
{
  "official_domain": "company.com or empty string",
  "summary": "3-sentence executive summary covering footprint, recent momentum, and operational context",
  "facts": [
    {
      "fact": "specific verifiable fact",
      "category": "footprint | expansion | tech | safety | contractors | leadership",
      "date": "YYYY or Month YYYY or undated",
      "url": "exact URL from DATA"
    }
  ],
  "triggers": [
    {
      "type": "capex_expansion | safety_incident | leadership_change | tech_initiative | contractor_signal | conference_event",
      "summary": "why this creates buying urgency",
      "urgency": "high | medium | low",
      "url": "exact URL from DATA"
    }
  ],
  "contractor_evidence": "explicitly quote/summarize contractor reliance if present, else empty string",
  "flytbase_angle": "2 sentences connecting verified facts to autonomous 24/7 drone inspection",
  "competitor_risk": "note any existing drone vendor mentioned in DATA, else empty string"
}`,
    { company, hits: compactHits(hits, 12, 420) },
    { label: `research_${company.name}`, temperature: 0.2 }
  );

  if (!discoveredDomain && parsed.official_domain) {
    discoveredDomain = cleanDomain(parsed.official_domain);
  }

  const facts = (Array.isArray(parsed.facts) ? parsed.facts : [])
    .map(f => {
      const hit = byCanon.get(canonicalUrl(f.url || ''));
      if (!hit || !f.fact) return null;
      return {
        fact: f.fact,
        category: f.category || 'general',
        date: f.date || 'undated',
        url: hit.url,
        evidence_snippet: hit.text.slice(0, 260),
      };
    })
    .filter(Boolean);

  const triggers = (Array.isArray(parsed.triggers) ? parsed.triggers : [])
    .map(t => {
      const hit = byCanon.get(canonicalUrl(t.url || ''));
      if (!hit || !t.summary) return null;
      return {
        type: t.type || 'tech_initiative',
        summary: t.summary,
        urgency: ['high', 'medium', 'low'].includes(t.urgency) ? t.urgency : 'medium',
        url: hit.url,
      };
    })
    .filter(Boolean);

  if (!facts.length) {
    failures.push({
      stage: 'research',
      entity: company.name,
      issue: 'No URL-verified facts survived grounding check.',
      fix: 'Add company ticker/site names or localized Spanish/Portuguese queries to improve hit relevance.',
    });
  }

  if (competitorHits.length) {
    failures.push({
      stage: 'research',
      entity: company.name,
      issue: `Possible competing drone vendor mention detected: ${competitorHits.map(c => `${c.vendor} (${c.url})`).join(', ')}.`,
      fix: 'Manually verify deployment scope before pitching greenfield replacement (position FlytBase fleet/open-ecosystem upgrade if active).',
    });
  }

  return {
    official_domain: discoveredDomain,
    summary: parsed.summary || '',
    facts,
    triggers,
    contractor_evidence: parsed.contractor_evidence || '',
    flytbase_angle: parsed.flytbase_angle || '',
    competitor_mentions: competitorMentions,
    competitor_risk:
      competitorHits.length
        ? competitorHits.map(c => `${c.vendor} (${c.url})`).join('; ')
        : '',
    raw_sources: hits.slice(0, 12).map(h => ({ title: h.title, url: h.url, snippet: h.text.slice(0, 280) })),
  };
}

function dedupeHits(list) {
  const seen = new Set();
  return list.filter(h => {
    if (!h.canonical || seen.has(h.canonical)) return false;
    seen.add(h.canonical);
    return true;
  });
}
