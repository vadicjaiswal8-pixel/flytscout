import { ICP_WEIGHTS, LISTICLE_DOMAINS } from '../config.mjs';
import { canonicalUrl, cleanDomain, compactHits, companiesMatch, norm } from '../utils.mjs';

/**
 * Stage 1: Account Discovery & Weighted ICP Scoring.
 * - Executes dynamically generated queries (no hardcoded minerals/countries/years)
 * - Requests extra buffer candidates so exclusions still hit the target count
 * - Scores across 5 explicit rubric dimensions with evidence URLs
 * - Strictly excludes existing customers & known JVs/subsidiaries
 */
export async function discoverAccounts({ brief, icp, search, llm, log, failures }) {
  const targetCount = Math.max(1, Math.min(Number(brief.count) || 6, 15));
  const askCount = Math.min(targetCount + 5, 20);
  log(`Stage 1 — Discovering accounts (target: ${targetCount}, requesting buffer of ${askCount})`);

  const allHits = [];
  for (const q of icp.discovery_queries.slice(0, 5)) {
    try {
      const hits = await search.search(q, { max_results: 7 });
      allHits.push(...hits);
    } catch (err) {
      failures.push({
        stage: 'accounts',
        entity: q,
        issue: `Discovery search failed: ${err.message}`,
        fix: 'Verify TAVILY_API_KEY quota or simplify the vertical description.',
      });
    }
  }

  const hits = dedupeByCanonical(allHits).sort((a, b) => {
    const aList = LISTICLE_DOMAINS.some(d => cleanDomain(a.url).endsWith(d)) ? 1 : 0;
    const bList = LISTICLE_DOMAINS.some(d => cleanDomain(b.url).endsWith(d)) ? 1 : 0;
    return aList - bList;
  });
  if (!hits.length) {
    throw new Error('Stage 1 returned zero search results. Check TAVILY_API_KEY and network access.');
  }

  const byCanonical = new Map(hits.map(h => [h.canonical, h]));
  const excludedRaw = String(brief.customers || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const parsed = await llm.json(
    `From the search DATA, select up to ${askCount} distinct REAL operating companies that match the ICP for "${brief.vertical}", modelled on "${brief.reference}".
Prefer a balanced mix across the sub-segments (try to include at least one operating producer per sub-segment if present): ${(icp.sub_segments || []).join(', ') || brief.vertical}.
Prefer large-scale PRODUCING operators over early-stage explorers or pre-FID projects.
Prefer primary sources (official company sites, annual reports, Reuters/Bloomberg/mining press) over generic directory listicles (e.g. tamtam.ai, zoominfo.com).
EXCLUDE existing customers and their JVs/subsidiaries: ${excludedRaw.join(', ')}.

Score EACH company strictly on these weighted dimensions (total 0-100):
- scale (0-${ICP_WEIGHTS.scale})
- vertical_fit (0-${ICP_WEIGHTS.verticalFit})
- geography (0-${ICP_WEIGHTS.geography})
- hazard_24x7 (0-${ICP_WEIGHTS.hazardAnd24x7})
- tech_expansion (0-${ICP_WEIGHTS.techAndExpansion})

Every "source_url" MUST be copied verbatim from DATA. Do NOT invent domains — set "domain" to "" if unsure.

Return JSON:
{
  "companies": [
    {
      "name": "Company name",
      "country": "Primary country/region of target operations",
      "segment": "Primary mineral / sub-segment",
      "domain": "company.com or empty string",
      "score_breakdown": { "scale": 0, "vertical_fit": 0, "geography": 0, "hazard_24x7": 0, "tech_expansion": 0 },
      "total_score": 0,
      "why": "2-sentence ICP fit rationale citing real signals from DATA",
      "source_url": "exact URL from DATA"
    }
  ]
}`,
    { icp_criteria: icp.criteria, excluded: excludedRaw, hits: compactHits(hits, 16, 320) },
    { label: 'discover_accounts', temperature: 0.2 }
  );

  const rawCompanies = Array.isArray(parsed.companies) ? parsed.companies : [];
  const accepted = [];
  const skipped = [];
  const seenNames = [];

  for (const c of rawCompanies) {
    if (!c?.name) continue;

    // Duplicate check
    if (seenNames.some(prev => companiesMatch(prev, c.name))) {
      skipped.push({ name: c.name, reason: 'duplicate candidate' });
      continue;
    }

    // Existing customer / JV check
    const hitCustomer = excludedRaw.find(
      ex => companiesMatch(ex, c.name) || (norm(ex).length >= 4 && norm(c.name).includes(norm(ex)))
    );
    if (hitCustomer) {
      skipped.push({ name: c.name, reason: `existing customer / JV match (${hitCustomer})` });
      log(`  [skip] ${c.name} — matches excluded customer/JV "${hitCustomer}"`);
      continue;
    }

    // Source grounding check
    const canon = canonicalUrl(c.source_url || '');
    const matchedHit = canon ? byCanonical.get(canon) : null;
    if (!matchedHit) {
      skipped.push({ name: c.name, reason: 'unverified source_url (not in search results)' });
      log(`  [skip] ${c.name} — source_url not found in retrieved Tavily results`);
      continue;
    }

    const sb = c.score_breakdown || {};
    const computedScore = Math.min(
      100,
      Math.max(
        0,
        clamp(sb.scale, ICP_WEIGHTS.scale) +
          clamp(sb.vertical_fit, ICP_WEIGHTS.verticalFit) +
          clamp(sb.geography, ICP_WEIGHTS.geography) +
          clamp(sb.hazard_24x7, ICP_WEIGHTS.hazardAnd24x7) +
          clamp(sb.tech_expansion, ICP_WEIGHTS.techAndExpansion)
      )
    );

    seenNames.push(c.name);
    accepted.push({
      name: c.name.trim(),
      country: c.country || '',
      segment: c.segment || '',
      domain: cleanDomain(c.domain || ''),
      score: computedScore || Math.min(100, Math.max(0, Number(c.total_score) || 0)),
      score_breakdown: {
        scale: clamp(sb.scale, ICP_WEIGHTS.scale),
        vertical_fit: clamp(sb.vertical_fit, ICP_WEIGHTS.verticalFit),
        geography: clamp(sb.geography, ICP_WEIGHTS.geography),
        hazard_24x7: clamp(sb.hazard_24x7, ICP_WEIGHTS.hazardAnd24x7),
        tech_expansion: clamp(sb.tech_expansion, ICP_WEIGHTS.techAndExpansion),
      },
      why: c.why || '',
      source_url: matchedHit.url,
      source_title: matchedHit.title,
    });
  }

  accepted.sort((a, b) => b.score - a.score);
  const finalList = accepted.slice(0, targetCount);

  for (const acc of finalList) {
    if (acc.score < 55) {
      failures.push({
        stage: 'accounts',
        entity: acc.name,
        issue: `Low ICP score (${acc.score}/100) — may be pre-production, smaller scale, or outside core geography.`,
        fix: 'Manually confirm 24/7 active site operations before prioritizing in Tier 1 outreach.',
      });
    }
    if (LISTICLE_DOMAINS.some(d => cleanDomain(acc.source_url).endsWith(d))) {
      failures.push({
        stage: 'accounts',
        entity: acc.name,
        issue: `Discovery source is a secondary listicle/directory (${cleanDomain(acc.source_url)}) rather than a primary filing or news source.`,
        fix: 'Verify scale and operating status from the company’s official site or annual report (Stage 2).',
      });
    }
  }

  if (finalList.length < targetCount) {
    failures.push({
      stage: 'accounts',
      entity: brief.vertical,
      issue: `Only ${finalList.length} verified accounts qualified out of target ${targetCount} (${skipped.length} skipped).`,
      fix: 'Broaden discovery queries, raise Tavily max_results, or add a second geography/sub-segment.',
    });
  }

  log(`  [accounts] Selected ${finalList.length}/${targetCount} verified accounts (${skipped.length} skipped)`);
  return { accounts: finalList, skipped };
}

function clamp(v, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function dedupeByCanonical(list) {
  const seen = new Set();
  return list.filter(h => {
    if (!h.canonical || seen.has(h.canonical)) return false;
    seen.add(h.canonical);
    return true;
  });
}
