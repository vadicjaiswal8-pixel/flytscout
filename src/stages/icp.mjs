import { ICP_WEIGHTS } from '../config.mjs';
import { canonicalUrl, compactHits } from '../utils.mjs';

/**
 * Stage 0: Build a dynamic Ideal Customer Profile (ICP) & discovery search queries
 * directly from the campaign brief — zero hardcoded industries, countries, or years.
 */
export async function buildIcp({ brief, search, llm, log }) {
  const year = new Date().getFullYear();
  log(`Stage 0 — Building ICP profile from reference account: ${brief.reference}`);

  const refHits = [
    ...(await search.search(`${brief.reference} operations scale sites headquarters`, { max_results: 6 })),
    ...(await search.search(`${brief.reference} annual report revenue operations ${year}`, { max_results: 5 })),
  ];

  const dedupHits = dedupeHits(refHits);
  const validCanon = new Set(dedupHits.map(h => h.canonical));

  const parsed = await llm.json(
    `Analyze the reference account "${brief.reference}" for this outbound campaign brief:
- Target Vertical: ${brief.vertical}
- Target Roles: ${brief.roles}
- Value Angle: ${brief.angle}
- Existing Customers to Exclude: ${brief.customers}

Using ONLY the retrieved DATA, produce:
1. A structured ICP modelled on ${brief.reference}
2. 4 diverse web search queries to discover SIMILAR companies in the target vertical/geography (do NOT hardcode unrelated industries; use year ${year} only when helpful)
3. 3-5 core sub-segments/keywords (e.g. for mining: lithium, copper, iron ore) and target geographies extracted from the brief.

Return JSON:
{
  "reference_summary": "2 concise sentences on scale, footprint, and core ops",
  "reference_sources": ["urls strictly from DATA"],
  "criteria": ["5-7 specific, verifiable ICP traits"],
  "disqualifiers": ["3-5 reasons to skip a prospect"],
  "target_geographies": ["countries/regions from brief"],
  "sub_segments": ["3-5 sub-segments from brief"],
  "discovery_queries": ["4 varied search queries to find large similar companies"],
  "weights": ${JSON.stringify(ICP_WEIGHTS)}
}`,
    { brief, hits: compactHits(dedupHits, 8, 420) },
    { label: 'build_icp', temperature: 0.2 }
  );

  const reference_sources = (parsed.reference_sources || []).filter(u => validCanon.has(canonicalUrl(u)));
  const discovery_queries = (parsed.discovery_queries || [])
    .filter(q => typeof q === 'string' && q.trim().length > 8)
    .slice(0, 5);

  // Safe dynamic fallback queries if LLM returned too few
  if (discovery_queries.length < 2) {
    discovery_queries.push(
      `largest companies ${brief.vertical} ${year}`,
      `major operators ${brief.vertical} projects sites`,
      `top enterprises similar to ${brief.reference} ${brief.vertical}`
    );
  }

  return {
    reference: brief.reference,
    reference_summary: parsed.reference_summary || `ICP modelled on ${brief.reference} within ${brief.vertical}.`,
    reference_sources,
    criteria: parsed.criteria || [],
    disqualifiers: parsed.disqualifiers || [],
    target_geographies: parsed.target_geographies || [],
    sub_segments: parsed.sub_segments || [],
    discovery_queries,
    weights: ICP_WEIGHTS,
    raw_hits: dedupHits.slice(0, 10),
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
