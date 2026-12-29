import { loadEnv } from './env.mjs';
import { fetchJson } from './http.mjs';
import { cleanDomain, companiesMatch, extractLinkedInHandle, splitName } from './utils.mjs';

/**
 * Contact Discovery & Enrichment Waterfall (synchronous REST, free-tier friendly):
 *  1. Uploaded CSV (Apollo / SignalHire / generic) — 0 credits
 *  2. Apollo API search (mixed_people/api_search — paid plan required; free tier uses CSV export above) + optional people/match reveal
 *  3. Hunter.io API v2 email-finder (linkedin_handle or domain+name, 1 credit only if found)
 *  4. Never guesses or fabricates email addresses.
 *
 * Note: SignalHire's free tier API requires an async webhook callback URL,
 * so SignalHire contacts are ingested cleanly via CSV export upload.
 */
export function matchCsvContacts(company, uploadedRows, maxCount = 3) {
  if (!uploadedRows?.length) return [];
  const targetDomain = cleanDomain(company.domain || '');

  const matched = uploadedRows.filter(row => {
    const rowCompany = row['company name'] || row.company || row['organization name'] || row['company_name'] || row.organization || '';
    const rowDomain = cleanDomain(row.website || row['company website'] || row.domain || row['company domain'] || '');
    if (targetDomain && rowDomain && targetDomain === rowDomain) return true;
    return companiesMatch(rowCompany, company.name);
  });

  const seen = new Set();
  const out = [];
  for (const r of matched) {
    const fullName = (r.name || r['full name'] || `${r['first name'] || ''} ${r['last name'] || ''}`).trim();
    if (!fullName) continue;
    const key = fullName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const email = (r.email || r['work email'] || r['email address'] || r['primary email'] || '').trim();
    const linkedin = (r['person linkedin url'] || r['linkedin url'] || r.linkedin || r['profile url'] || '').trim();
    const title = (r.title || r['job title'] || r.position || r.role || '').trim();
    const statusRaw = (r['email status'] || r.status || '').toLowerCase();
    const emailStatus = !email
      ? 'not_found'
      : statusRaw.includes('verif') || statusRaw.includes('valid')
        ? 'verified'
        : 'csv_uploaded';

    out.push({
      name: fullName,
      title: title || 'Title not specified',
      seniority: r.seniority || '',
      linkedin,
      email: email || '',
      email_status: emailStatus,
      email_confidence: emailStatus === 'verified' ? 95 : email ? 80 : 0,
      email_source: email ? 'uploaded_csv' : '',
      source: 'uploaded_csv',
      verification_notes: 'Imported from user-supplied CSV (Apollo / SignalHire export)',
      evidence: `Matched CSV row for ${r['company name'] || r.company || company.name}`,
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

export async function searchApolloPeople(company, roleList, { maxCount = 3, log, signal } = {}) {
  const { APOLLO_API_KEY, APOLLO_REVEAL_EMAILS } = loadEnv();
  if (!APOLLO_API_KEY) return { contacts: [], note: 'APOLLO_API_KEY not configured' };

  const domain = cleanDomain(company.domain || '');
  const body = {
    per_page: Math.min(Math.max(maxCount * 2, 5), 10),
    person_titles: roleList.length ? roleList : undefined,
    ...(domain ? { q_organization_domains_list: [domain] } : { q_organization_name: company.name }),
  };

  try {
    const { data } = await fetchJson('https://api.apollo.io/api/v1/mixed_people/api_search', {
      method: 'POST',
      headers: {
        'x-api-key': APOLLO_API_KEY,
        'Cache-Control': 'no-cache',
      },
      body,
      timeoutMs: 25000,
      signal,
    });

    const people = data.people || [];
    if (!people.length) {
      return { contacts: [], note: `Apollo returned 0 matches for ${company.name}` };
    }

    const contacts = [];
    for (const p of people) {
      if (contacts.length >= maxCount) break;
      let person = p;
      let email = '';
      let emailStatus = 'not_found';
      let emailSource = '';
      let confidence = 0;

      // Free-tier api_search does not return emails; reveal via people/match only if enabled
      if (APOLLO_REVEAL_EMAILS && p.id) {
        try {
          const { data: enriched } = await fetchJson('https://api.apollo.io/api/v1/people/match', {
            method: 'POST',
            headers: { 'x-api-key': APOLLO_API_KEY },
            body: { id: p.id, reveal_personal_emails: false },
            timeoutMs: 20000,
            signal,
          });
          if (enriched?.person) {
            person = enriched.person;
            if (person.email && !person.email.includes('email_not_unlocked')) {
              email = person.email;
              emailStatus = person.email_status === 'verified' ? 'verified' : 'found_unverified';
              emailSource = 'apollo_api';
              confidence = emailStatus === 'verified' ? 92 : 70;
            }
          }
        } catch (err) {
          log?.(`  [apollo] enrich skipped for ${p.first_name || p.id}: ${err.message.slice(0, 80)}`);
        }
      }

      const fullName = person.name || `${person.first_name || ''} ${person.last_name || ''}`.trim();
      if (!fullName || /\*{2,}/.test(fullName)) continue;

      contacts.push({
        name: fullName,
        title: person.title || '',
        seniority: person.seniority || '',
        linkedin: person.linkedin_url || '',
        email,
        email_status: emailStatus,
        email_confidence: confidence,
        email_source: emailSource,
        source: 'apollo_api',
        verification_notes: email
          ? `Found & enriched via Apollo API (${emailStatus})`
          : 'Found via Apollo API search (email not revealed/unavailable)',
        evidence: `Apollo org: ${person.organization?.name || company.name}`,
      });
    }

    return { contacts, note: `Apollo returned ${contacts.length} contact(s)` };
  } catch (err) {
    return { contacts: [], error: `Apollo API error: ${err.message.slice(0, 140)}` };
  }
}

export async function enrichContactWithApollo(contact, company, { signal } = {}) {
  const { APOLLO_API_KEY, APOLLO_REVEAL_EMAILS } = loadEnv();
  if (!APOLLO_API_KEY || !APOLLO_REVEAL_EMAILS || contact.email) return null;

  const { firstName, lastName } = splitName(contact.name);
  const domain = cleanDomain(company.domain || '');
  const payload = {
    ...(firstName ? { first_name: firstName } : {}),
    ...(lastName ? { last_name: lastName } : {}),
    ...(company.name ? { organization_name: company.name } : {}),
    ...(domain ? { domain } : {}),
    ...(contact.linkedin ? { linkedin_url: contact.linkedin } : {}),
    reveal_personal_emails: false,
  };

  try {
    const { data } = await fetchJson('https://api.apollo.io/api/v1/people/match', {
      method: 'POST',
      headers: { 'x-api-key': APOLLO_API_KEY },
      body: payload,
      timeoutMs: 20000,
      signal,
    });
    const person = data?.person;
    if (!person?.email || person.email.includes('email_not_unlocked')) return null;
    const verified = person.email_status === 'verified';
    return {
      email: person.email,
      email_status: verified ? 'verified' : 'found_unverified',
      email_confidence: verified ? 92 : 70,
      email_source: 'apollo_api',
      linkedin: contact.linkedin || person.linkedin_url || '',
    };
  } catch {
    return null;
  }
}

export async function enrichContactWithHunter(contact, company, { signal } = {}) {
  const { HUNTER_API_KEY } = loadEnv();
  if (!HUNTER_API_KEY || contact.email) return null;

  const handle = extractLinkedInHandle(contact.linkedin);
  const domain = cleanDomain(company.domain || '');
  const { firstName, lastName } = splitName(contact.name);

  const params = new URLSearchParams();
  if (handle) {
    params.set('linkedin_handle', handle);
  } else if (domain && firstName && lastName) {
    params.set('domain', domain);
    params.set('first_name', firstName);
    params.set('last_name', lastName);
  } else {
    return null;
  }

  try {
    const { data, headers } = await fetchJson(`https://api.hunter.io/v2/email-finder?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': HUNTER_API_KEY },
      timeoutMs: 20000,
      signal,
    });
    const d = data?.data;
    if (!d?.email) return null;
    const vStatus = d?.verification?.status || '';
    const isVerified = vStatus === 'valid' || (d.score >= 85 && vStatus !== 'invalid');
    return {
      email: d.email,
      email_status: vStatus === 'invalid' ? 'not_found' : isVerified ? 'verified' : 'found_unverified',
      email_confidence: d.score || 0,
      email_source: `hunter_api (credits used: ${headers.get('x-credits-used') ?? '?'})`,
      sources: (d.sources || []).slice(0, 3).map(s => s.uri).filter(Boolean),
    };
  } catch {
    return null;
  }
}
