export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export const norm = s =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export function slugify(s) {
  return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'item';
}

export function cleanDomain(input) {
  if (!input) return '';
  let s = String(input).trim().toLowerCase();
  if (/^https?:\/\//.test(s)) {
    try {
      s = new URL(s).hostname;
    } catch {
      return '';
    }
  }
  s = s.replace(/^www\./, '').split('/')[0].trim();
  if (!s.includes('.') || s.includes('linkedin.com') || s.includes('wikipedia.org') || s.includes('bloomberg.com') || s.includes('reuters.com')) {
    return '';
  }
  return s;
}

/**
 * Canonicalizes URLs for reliable grounding checks without allowing domain spoofing.
 * Example: https://cl.linkedin.com/in/foo-bar/ -> linkedin.com/in/foo-bar
 */
export function canonicalUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol)) return '';
    let host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host.endsWith('.linkedin.com')) host = 'linkedin.com';
    const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
    return host + pathname;
  } catch {
    return '';
  }
}

export function extractLinkedInHandle(url) {
  if (!url) return '';
  const m = String(url).match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).replace(/\/+$/, '') : '';
}

const COMPANY_STOPWORDS = new Set([
  'minera', 'mineria', 'mineracao', 'mining', 'metals', 'mineral', 'minerals',
  'compania', 'company', 'co', 'corp', 'corporation', 'corporacion',
  'grupo', 'group', 'sociedad', 'holding', 'holdings', 'international', 'global',
  'resources', 'resource', 'sa', 's.a.', 'spa', 'ltda', 'ltd', 'plc', 'inc',
  'llc', 'ag', 'nv', 'de', 'del', 'la', 'las', 'los', 'el', 'the', 'and', 'y', 'e',
  'chile', 'peru', 'brasil', 'brazil', 'argentina', 'mexico', 'latam', 'america',
]);

export function companyTokens(name) {
  return norm(name)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !COMPANY_STOPWORDS.has(t));
}

/**
 * Accurate company matcher fixing v1's broken first-word `.includes()` bug
 * (e.g. "Minera Escondida" will NOT match "Minera Los Pelambres").
 */
export function companiesMatch(a, b) {
  const na = norm(a).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const nb = norm(b).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!na || !nb) return false;
  if (na === nb) return true;

  const ta = companyTokens(a);
  const tb = companyTokens(b);
  if (!ta.length || !tb.length) {
    return na === nb || (na.length >= 6 && nb.includes(na)) || (nb.length >= 6 && na.includes(nb));
  }

  const setA = new Set(ta);
  const setB = new Set(tb);
  const shared = ta.filter(t => setB.has(t));
  if (!shared.length) return false;

  // Single distinctive token must match strongly (e.g. "SQM", "Codelco", "Vale", "Antofagasta", "Escondida")
  if (Math.min(setA.size, setB.size) === 1) {
    return shared.length === 1 && shared[0].length >= 3;
  }

  const overlapRatio = shared.length / Math.min(setA.size, setB.size);
  return overlapRatio >= 0.65;
}

/**
 * Checks if a candidate name appears reliably in a search hit (title + snippet).
 * Fixes v1's first-name-only false positives (e.g. "Carlos" matching any Carlos).
 */
export function nameMatchesEvidence(fullName, evidenceText) {
  const parts = norm(fullName)
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(p => p.length >= 2);
  if (parts.length < 2) return false;

  const hay = ' ' + norm(evidenceText).replace(/[^a-z0-9\s]/g, ' ') + ' ';
  const first = parts[0];
  const last = parts[parts.length - 1];
  const hasFirst = hay.includes(` ${first} `);
  const hasLast = hay.includes(` ${last} `);
  return hasFirst && hasLast;
}

/**
 * BOM-safe, CRLF-safe RFC-4180 CSV parser.
 */
export function parseCsv(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];

  const rows = [[]];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQuotes) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      rows.at(-1).push(cell.trim());
      cell = '';
    } else if (c === '\r') {
      if (clean[i + 1] === '\n') i++;
      rows.at(-1).push(cell.trim());
      cell = '';
      rows.push([]);
    } else if (c === '\n') {
      rows.at(-1).push(cell.trim());
      cell = '';
      rows.push([]);
    } else {
      cell += c;
    }
  }
  rows.at(-1).push(cell.trim());

  const nonEmpty = rows.filter(r => r.some(v => v.length > 0));
  if (nonEmpty.length < 2) return [];

  const [rawHead, ...body] = nonEmpty;
  const head = rawHead.map(h => norm(h));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export function csvCell(v) {
  return `"${String(v ?? '').replace(/"/g, '""')}"`;
}

export function toCsv(headers, rows) {
  return [
    headers.map(csvCell).join(','),
    ...rows.map(r => r.map(csvCell).join(',')),
  ].join('\n');
}

export function splitName(fullName) {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function countWords(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Extracts the first valid JSON object from a potentially noisy LLM string.
 */
export function extractJsonObject(text) {
  if (!text || typeof text !== 'string') {
    throw new Error('Empty LLM response');
  }
  const stripped = text.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const direct = JSON.parse(stripped);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch {
    // Fall through to balanced-brace extraction
  }

  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = stripped.slice(start, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch {
          // keep scanning
        }
        start = -1;
      }
    }
  }

  throw new Error('Could not parse JSON object from LLM output');
}

/**
 * Compacts Tavily search hits before sending to LLMs so free-tier TPM limits
 * (e.g. Groq HTTP 413) are never exceeded, while full hits stay in memory for grounding.
 */
export function compactHits(hits, maxHits = 12, maxChars = 360) {
  return (hits || []).slice(0, maxHits).map(h => ({
    title: String(h.title || '').slice(0, 140),
    url: h.url,
    text: String(h.text || '').replace(/\s+/g, ' ').trim().slice(0, maxChars),
  }));
}
