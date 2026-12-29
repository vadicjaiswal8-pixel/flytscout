import fs from 'node:fs';
import path from 'node:path';
import { toCsv } from './utils.mjs';

export function buildExportBundle(result) {
  const accounts = result.accounts || [];
  const people = accounts.flatMap(a => (a.contacts || []).map(c => ({ a, c })));

  const accountsCsv = toCsv(
    [
      'Company',
      'Country',
      'Segment',
      'Domain',
      'ICP Score',
      'Scale (25)',
      'Vertical Fit (25)',
      'Geography (20)',
      'Hazard/24x7 (15)',
      'Tech/Expansion (15)',
      'Why It Fits',
      'Source URL',
      'Competitor Risk',
    ],
    accounts.map(a => [
      a.name,
      a.country,
      a.segment,
      a.research?.official_domain || a.domain || '',
      a.score,
      a.score_breakdown?.scale ?? '',
      a.score_breakdown?.vertical_fit ?? '',
      a.score_breakdown?.geography ?? '',
      a.score_breakdown?.hazard_24x7 ?? '',
      a.score_breakdown?.tech_expansion ?? '',
      a.why,
      a.source_url,
      a.research?.competitor_risk || '',
    ])
  );

  const contactsCsv = toCsv(
    [
      'Company',
      'Name',
      'Title',
      'Persona',
      'Seniority',
      'Email',
      'Email Status',
      'Email Confidence',
      'Email Source',
      'LinkedIn',
      'Discovery Source',
      'Verification Notes',
    ],
    people.map(({ a, c }) => [
      a.name,
      c.name,
      c.title,
      c.persona || '',
      c.seniority || '',
      c.email || 'not_found',
      c.email_status || 'not_found',
      c.email_confidence || 0,
      c.email_source || '',
      c.linkedin || '',
      c.source || '',
      c.verification_notes || '',
    ])
  );

  const researchMd = accounts
    .map(a => {
      const r = a.research || {};
      const facts = (r.facts || []).map(f => `- **[${f.category} | ${f.date}]** ${f.fact} — ${f.url}`).join('\n') || '- No verified facts retrieved.';
      const triggers = (r.triggers || []).map(t => `- **[${t.urgency.toUpperCase()} | ${t.type}]** ${t.summary} — ${t.url}`).join('\n') || '- None detected.';
      return `## ${a.name} (ICP ${a.score}/100)\n**Country:** ${a.country} | **Segment:** ${a.segment} | **Domain:** ${r.official_domain || a.domain || 'unknown'}\n\n${r.summary || ''}\n\n### Verified Facts\n${facts}\n\n### Buying Triggers\n${triggers}\n\n### Contractor Evidence\n${r.contractor_evidence || 'No explicit contractor usage found — ask rather than assume.'}\n\n### FlytBase Angle\n${r.flytbase_angle || ''}\n\n### Competitor Check\n${r.competitor_risk || 'No competing drone-in-a-box mentions detected in retrieved sources.'}`;
    })
    .join('\n\n---\n\n');

  const emailsMd = people
    .map(({ a, c }) => {
      const sections = [];
      for (const lang of ['en', 'es']) {
        for (const msg of c.messages?.[lang] || []) {
          sections.push(
            `### [${lang.toUpperCase()} | Variant ${msg.variant}] Subject: ${msg.subject}\n\n${msg.body}\n\n` +
              (msg.linkedin_note ? `**LinkedIn Note:** ${msg.linkedin_note}\n\n` : '') +
              (msg.follow_up_body ? `**Touch 2 Follow-up (${msg.follow_up_subject || 'Re: ' + msg.subject}):**\n${msg.follow_up_body}\n\n` : '') +
              `- **Signal Used:** ${msg.signal || ''} (${msg.signal_url || 'no URL'})\n` +
              `- **Proof Point:** ${msg.proof_point_used || ''}\n` +
              `- **Hook:** ${msg.hook || ''}\n` +
              `- **Critic Score:** ${msg.check?.score}/10 (${msg.check?.pass ? 'PASS' : 'NEEDS REVIEW'}) — kept round ${msg.kept_round}/${msg.rounds_total}` +
              (msg.check?.problems?.length ? `\n- **Critic Notes:** ${msg.check.problems.join('; ')}` : '')
          );
        }
      }
      return `## ${c.name} — ${c.title} @ ${a.name}\n**Email:** ${c.email || 'not found'} (${c.email_status}) | **LinkedIn:** ${c.linkedin || 'n/a'}\n\n${sections.join('\n\n')}`;
    })
    .join('\n\n---\n\n');

  const failures = result.failures || [];
  const failuresMd = failures.length
    ? `# Pipeline Failures, Walls & Recommended Fixes\n\n` +
      failures
        .map((f, i) => `${i + 1}. **[${f.stage.toUpperCase()}] ${f.entity}**\n   - **Wall:** ${f.issue}\n   - **Fix:** ${f.fix}`)
        .join('\n\n')
    : `# Pipeline Failures, Walls & Recommended Fixes\n\nNo failures recorded in this run.`;

  return {
    'results.json': JSON.stringify(result, null, 2),
    'accounts.csv': accountsCsv,
    'contacts.csv': contactsCsv,
    'research.md': researchMd || '# No accounts researched yet.',
    'emails.md': emailsMd || '# No emails generated yet.',
    'failures.md': failuresMd,
    'audit.json': JSON.stringify(result.audit || {}, null, 2),
  };
}

export function saveRunArtifacts(result, baseDir = process.cwd()) {
  const bundle = buildExportBundle(result);
  const runDir = path.join(baseDir, 'runs', result.runId);
  const outputDir = path.join(baseDir, 'output');
  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  for (const [file, content] of Object.entries(bundle)) {
    fs.writeFileSync(path.join(runDir, file), content, 'utf8');
    fs.writeFileSync(path.join(outputDir, file), content, 'utf8');
  }
  return bundle;
}
