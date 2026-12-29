import { loadEnv } from '../env.mjs';
import {
  enrichContactWithApollo,
  enrichContactWithHunter,
  matchCsvContacts,
  searchApolloPeople,
} from '../enrichment.mjs';
import { canonicalUrl, cleanDomain, compactHits, nameMatchesEvidence } from '../utils.mjs';

/**
 * Stage 3: Contact Discovery & Multi-Source Enrichment Waterfall.
 * Order:
 *   1. Uploaded CSV (Apollo / SignalHire export) — fixed BOM/CRLF + accurate company match
 *   2. Apollo API (paid-plan mixed_people/api_search + optional people/match reveal)
 *   3. Multi-source public web search (LinkedIn + leadership pages + PR + mining conferences)
 *   4. Email enrichment on public contacts via Apollo / Hunter.io API v2 (never guesses emails!)
 */
export async function discoverContacts({ brief, company, uploadedRows, search, llm, log, failures, signal }) {
  const maxContacts = Math.max(1, Math.min(Number(brief.maxContactsPerAccount) || 3, 5));
  const roleList = String(brief.roles || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const env = loadEnv();

  log(`Stage 3 — Finding contacts at ${company.name} (max ${maxContacts})`);
  const contacts = [];
  const rejected = [];

  // 1. Uploaded CSV (highest priority, 0 API credits)
  const fromCsv = matchCsvContacts(company, uploadedRows, maxContacts);
  if (fromCsv.length) {
    log(`  [contacts] Matched ${fromCsv.length} contact(s) from uploaded CSV`);
    contacts.push(...fromCsv);
  }

  // 2. Apollo API people search if we still need contacts
  if (contacts.length < maxContacts && env.APOLLO_API_KEY) {
    const ap = await searchApolloPeople(company, roleList, {
      maxCount: maxContacts - contacts.length,
      log,
      signal,
    });
    if (ap.error) {
      failures.push({
        stage: 'contacts',
        entity: company.name,
        issue: ap.error,
        fix: 'Verify APOLLO_API_KEY belongs to a paid plan with API access (or leave blank and use free Hunter API + Apollo CSV export).',
      });
    } else if (ap.contacts.length) {
      log(`  [contacts] Apollo API found ${ap.contacts.length} contact(s)`);
      for (const c of ap.contacts) {
        if (!contacts.some(e => e.name.toLowerCase() === c.name.toLowerCase())) {
          contacts.push(c);
        }
      }
    }
  }

  // 3. Multi-source public web search (LinkedIn + press releases + leadership + conferences)
  if (contacts.length < maxContacts) {
    const roleHint = roleList.slice(0, 3).join(' OR ') || 'Head of Operations OR VP HSE OR Site Director';
    const queries = [
      { q: `${company.name} (${roleHint}) linkedin`, opts: { include_domains: ['linkedin.com'], max_results: 6 } },
      { q: `${company.name} ("gerente de operaciones" OR "gerente general" OR "gerente HSE" OR "seguridad") linkedin`, opts: { include_domains: ['linkedin.com'], max_results: 6 } },
      { q: `${company.name} ("appointed" OR "nombrado" OR "speaker" OR "VP Operations" OR "VP HSE" OR "Site Director")`, opts: { max_results: 6 } },
    ];

    const hits = [];
    for (const item of queries) {
      try {
        hits.push(...(await search.search(item.q, item.opts)));
      } catch (err) {
        failures.push({
          stage: 'contacts',
          entity: company.name,
          issue: `Public contact search failed: ${err.message}`,
          fix: 'Retry query or upload an Apollo / SignalHire CSV export.',
        });
      }
    }

    const dedup = dedupeHits(hits);
    if (dedup.length) {
      const parsed = await llm.json(
        `Extract up to ${maxContacts - contacts.length} REAL people who CURRENTLY work at "${company.name}" in roles aligned to: ${brief.roles}.
Accept LinkedIn profiles (/in/) AND verified executive announcements, leadership pages, or conference speaker pages.
Skip anyone whose current employer is unclear or who left the company.
Copy source_url verbatim from DATA.

Return JSON:
{
  "contacts": [
    {
      "name": "Full Name",
      "title": "Exact job title from DATA",
      "seniority": "c_suite | vp | director | head | manager",
      "linkedin": "LinkedIn /in/ URL from DATA or empty string",
      "source_url": "Exact URL from DATA",
      "evidence": "Short quote proving current company + title"
    }
  ]
}`,
        { company: company.name, target_roles: brief.roles, hits: compactHits(dedup, 12, 340) },
        { label: `contacts_${company.name}`, temperature: 0.1 }
      );

      const byCanon = new Map(dedup.map(h => [h.canonical, h]));
      for (const c of Array.isArray(parsed.contacts) ? parsed.contacts : []) {
        if (contacts.length >= maxContacts) break;
        if (!c?.name || !c?.title) continue;
        if (contacts.some(e => e.name.toLowerCase() === c.name.toLowerCase())) continue;

        const srcHit = byCanon.get(canonicalUrl(c.source_url || '')) || byCanon.get(canonicalUrl(c.linkedin || ''));
        if (!srcHit) {
          rejected.push({ name: c.name, reason: 'source URL not found in search hits' });
          continue;
        }

        const evidencePool = `${srcHit.title} ${srcHit.text}`;
        if (!nameMatchesEvidence(c.name, evidencePool)) {
          rejected.push({ name: c.name, reason: 'full name (first + last) not confirmed in source snippet' });
          continue;
        }

        const liHit = byCanon.get(canonicalUrl(c.linkedin || ''));
        const verifiedLinkedin = liHit && liHit.canonical.includes('/in/') ? liHit.url : '';

        contacts.push({
          name: c.name.trim(),
          title: c.title.trim(),
          seniority: c.seniority || 'unknown',
          linkedin: verifiedLinkedin,
          email: '',
          email_status: 'not_found',
          email_confidence: 0,
          email_source: '',
          source: verifiedLinkedin ? 'public_linkedin' : 'public_web_pr',
          source_url: srcHit.url,
          verification_notes: 'Name + role matched in retrieved source snippet; confirm current tenure on LinkedIn before sending.',
          evidence: c.evidence || evidencePool.slice(0, 200),
        });
      }
    }
  }

  // 4. Synchronous email enrichment waterfall for contacts still missing emails
  for (const c of contacts) {
    if (c.email) continue;

    if (env.APOLLO_API_KEY && env.APOLLO_REVEAL_EMAILS) {
      const hit = await enrichContactWithApollo(c, company, { signal });
      if (hit?.email) {
        Object.assign(c, hit);
        c.verification_notes += ` | Email enriched via Apollo API (${hit.email_status})`;
        log(`  [enrich] Apollo found email for ${c.name} (${hit.email_status})`);
        continue;
      }
    }

    if (env.HUNTER_API_KEY) {
      const hit = await enrichContactWithHunter(c, company, { signal });
      if (hit?.email) {
        Object.assign(c, hit);
        const emailDomain = cleanDomain(hit.email.split('@')[1] || '');
        const companyDomain = cleanDomain(company.domain || '');
        if (companyDomain && emailDomain && emailDomain !== companyDomain && !emailDomain.endsWith(`.${companyDomain}`)) {
          c.email_status = 'domain_mismatch';
          c.verification_notes += ` | WARNING: Hunter returned @${emailDomain} (expected @${companyDomain}) — verify current employer before sending`;
          failures.push({
            stage: 'enrichment',
            entity: `${c.name} (${company.name})`,
            issue: `Hunter.io matched ${hit.email} (@${emailDomain}), which does not match ${company.name}'s domain (@${companyDomain}).`,
            fix: 'Confirm on LinkedIn whether the contact moved to a subsidiary/partner or another company before sending.',
          });
          log?.(`  [enrich] WARNING: Hunter returned @${emailDomain} for ${c.name} (expected @${companyDomain})`);
        } else {
          c.verification_notes += ` | Email enriched via Hunter.io (${hit.email_confidence}% confidence)`;
          log?.(`  [enrich] Hunter found email for ${c.name} (${hit.email_status}, ${hit.email_confidence}%)`);
        }
        continue;
      }
    }
  }

  // Surface honest enrichment gaps in Failures & Fixes
  if (!contacts.length) {
    failures.push({
      stage: 'contacts',
      entity: company.name,
      issue: `No verifiable current contacts matched target roles (${brief.roles}).`,
      fix: 'Upload an Apollo / SignalHire CSV export for this company (or add a paid APOLLO_API_KEY).',
    });
  } else {
    const missingEmails = contacts.filter(c => !c.email).length;
    if (missingEmails > 0 && !env.HUNTER_API_KEY && !env.APOLLO_API_KEY) {
      failures.push({
        stage: 'enrichment',
        entity: company.name,
        issue: `${missingEmails}/${contacts.length} contact(s) have no email because no enrichment API key or CSV was supplied (emails are never guessed).`,
        fix: 'Add free HUNTER_API_KEY (50 credits/mo) in .env, or upload an Apollo / SignalHire CSV export (Apollo enrichment API requires a paid plan).',
      });
    } else if (missingEmails > 0) {
      failures.push({
        stage: 'enrichment',
        entity: company.name,
        issue: `${missingEmails}/${contacts.length} contact(s) could not be matched to a verified work email.`,
        fix: 'Check official company domain or enrich manually with SignalHire browser extension (10 free credits/mo) and import CSV.',
      });
    }
  }

  return { contacts, rejected };
}

function dedupeHits(list) {
  const seen = new Set();
  return list.filter(h => {
    if (!h.canonical || seen.has(h.canonical)) return false;
    seen.add(h.canonical);
    return true;
  });
}
