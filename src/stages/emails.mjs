import {
  BANNED_PHRASES_EN,
  BANNED_PHRASES_ES,
  DEFAULT_PROOF_POINTS,
  PERSONA_PLAYBOOKS,
} from '../config.mjs';
import { canonicalUrl, countWords, norm } from '../utils.mjs';

export function detectPersona(title) {
  const t = String(title || '');
  if (PERSONA_PLAYBOOKS.hse.match.test(t)) return 'hse';
  if (PERSONA_PLAYBOOKS.site_director.match.test(t)) return 'site_director';
  if (PERSONA_PLAYBOOKS.operations.match.test(t)) return 'operations';
  return 'general';
}

export function selectProofPoints(personaKey, customProofText) {
  const custom = String(customProofText || '').trim();
  const playbook = PERSONA_PLAYBOOKS[personaKey] || PERSONA_PLAYBOOKS.general;
  const ordered = playbook.defaultProofOrder
    .map(id => DEFAULT_PROOF_POINTS.find(p => p.id === id))
    .filter(Boolean);

  if (custom) {
    return {
      primary: ordered[0],
      secondary: ordered[1],
      supplied_text: custom,
      allowed_customers: ordered.map(p => p.customer),
    };
  }
  return {
    primary: ordered[0],
    secondary: ordered[1],
    supplied_text: ordered.map(p => `${p.customer} (${p.region}): ${p.summary}`).join('\n'),
    allowed_customers: ordered.map(p => p.customer),
  };
}

/**
 * Deterministic pre-flight checks supplementing the LLM critic.
 */
export function runDeterministicChecks(draft, { language, validFactCanons, hasContractorEvidence, evidenceText = '', contactFirstName = '', senderName = '' }) {
  const problems = [];
  const body = String(draft?.body || '').trim();
  const subject = String(draft?.subject || '').trim();
  const linkedinNote = String(draft?.linkedin_note || '').trim();
  const words = countWords(body);

  if (!subject) problems.push('Missing subject line');
  if (!body) problems.push('Missing email body');
  if (words > 135) problems.push(`Body too long (${words} words; target 65-120)`);
  if (words > 0 && words < 50) problems.push(`Body too short (${words} words; target 65-120)`);

  // Consistent formatting: greeting + >= 3 separated paragraphs + sign-off
  const paragraphs = body.split(/\r?\n\s*\r?\n/).map(p => p.trim()).filter(Boolean);
  if (body && paragraphs.length < 3) {
    problems.push(`Formatting error: body has only ${paragraphs.length} paragraph(s); separate greeting, hook, proof, CTA, and sign-off with blank lines`);
  }
  const firstLine = (paragraphs[0] || '').trim();
  const hasGreeting =
    language === 'es'
      ? /^(hola|estimad[oa]|buen(?:os)?\s+d[ií]as|saludos)\b/i.test(firstLine)
      : /^(hi|hello|hey|dear)\b/i.test(firstLine);
  if (body && !hasGreeting) {
    problems.push(`Missing greeting line (start with ${language === 'es' ? `"Hola ${contactFirstName || '[Name]'},"` : `"Hi ${contactFirstName || '[Name]'},"`})`);
  }
  const lastChunk = paragraphs[paragraphs.length - 1] || '';
  const hasSignOff =
    senderName
      ? norm(lastChunk).includes(norm(senderName.split(/\s+/)[0])) || /\b(best|regards|thanks|saludos|atentamente)\b/i.test(lastChunk)
      : /\b(best|regards|thanks|saludos|atentamente)\b/i.test(lastChunk);
  if (body && !hasSignOff) {
    problems.push(`Missing sign-off (end with ${language === 'es' ? '"Saludos,\\n<Sender>\\nFlytBase"' : '"Best,\\n<Sender>\\nFlytBase"'})`);
  }

  // Placeholder leaks
  if (/\{[^}]+\}|\[(?:first|last|name|company|title|insert|your|date)[^\]]*\]/i.test(subject + ' ' + body + ' ' + linkedinNote)) {
    problems.push('Contains unresolved placeholder token ({...} or [...])');
  }

  // Banned AI phrases
  const lower = norm(body + ' ' + subject);
  const banned = language === 'es' ? BANNED_PHRASES_ES : BANNED_PHRASES_EN;
  for (const phrase of banned) {
    if (lower.includes(norm(phrase))) {
      problems.push(`Contains cliché/AI-sounding phrase: "${phrase}"`);
    }
  }

  // Spanglish / garbled terms
  if (language === 'es' && /\b(en-a-box|dock-to-drone|drones\s+in-a-box)\b/i.test(body + ' ' + linkedinNote + ' ' + (draft?.follow_up_body || ''))) {
    problems.push('Contains awkward Spanglish phrase (use "estaciones autónomas de drones" or "drones en base autónoma")');
  }

  // LinkedIn note checks
  if (linkedinNote) {
    if (/https?:\/\//i.test(linkedinNote)) {
      problems.push('LinkedIn note must not contain raw URLs (keep it conversational)');
    }
    if (linkedinNote.length > 280) {
      problems.push(`LinkedIn note too long (${linkedinNote.length} chars; max 280)`);
    }
  }

  // Grounding URL check
  const sigCanon = canonicalUrl(draft?.signal_url || '');
  if (!sigCanon || (validFactCanons.size > 0 && !validFactCanons.has(sigCanon))) {
    problems.push('signal_url does not match any verified Stage 2 research fact');
  }

  // Unsupported jargon guard (only flag if absent from supplied evidenceText!)
  if (evidenceText) {
    const evNorm = norm(evidenceText);
    const jargonChecks = [
      { re: /\btrifr\b/i, ev: /trifr/i, label: 'TRIFR' },
      { re: /\baudit[-\s]?ready\b|\bauditable\b/i, ev: /audit/i, label: 'audit-ready/auditable' },
      { re: /\bpozos\s+[aá]cidos\b|\bacid\s+ponds?\b/i, ev: /acid|acido|ácido/i, label: 'acid ponds / pozos ácidos' },
    ];
    for (const j of jargonChecks) {
      if (j.re.test(body) && !j.ev.test(evNorm)) {
        problems.push(`Uses unsupported claim/jargon "${j.label}" not backed by the research facts`);
      }
    }
  }

  // Contractor assumption guard (allow asking as a question; block declarative claims)
  if (!hasContractorEvidence) {
    const sentences = body.split(/(?<=[.!?])\s+/);
    const contractorPattern =
      language === 'es'
        ? /\b(sus contratistas|contratistas actuales|usan contratistas|dependen de contratistas)\b/i
        : /\b(your contractors|your contracted crews|rely on contractors|currently use contractors|you use contracted)\b/i;
    const assertsContractors = sentences.some(s => {
      const trimmed = s.trim();
      const isQuestion = trimmed.endsWith('?') || trimmed.startsWith('¿');
      return !isQuestion && contractorPattern.test(trimmed);
    });
    if (assertsContractors) {
      problems.push('Asserts contractor usage without supporting evidence in research (frame as a question instead)');
    }
  }

  return problems;
}

async function draftAndCritiqueOne({
  brief,
  company,
  contact,
  research,
  personaKey,
  proof,
  language,
  variant,
  llm,
  log,
}) {
  const playbook = PERSONA_PLAYBOOKS[personaKey] || PERSONA_PLAYBOOKS.general;
  const langLabel = language === 'es' ? 'natural Latin American Spanish (formal-peer "usted" or crisp professional tone, authentic mining terms)' : 'crisp, natural business English';
  const variantGuide =
    variant === 'B'
      ? 'ANGLE B (Safety & Risk Exposure): Lead with HSE exposure, hazardous/remote terrain, removing personnel from risky field checks, and auditability.'
      : 'ANGLE A (Signal & Operational Efficiency): Lead with the concrete recent company fact/trigger, turnaround speed, and autonomous 24/7 operational leverage.';

  const factsForPrompt = research.facts || [];
  const validFactCanons = new Set(factsForPrompt.map(f => canonicalUrl(f.url || '')).filter(Boolean));
  const hasContractorEvidence = Boolean(research.contractor_evidence?.trim());
  const firstName = String(contact.name || '').trim().split(/\s+/)[0] || '';
  const evidenceText = [
    research.summary || '',
    research.contractor_evidence || '',
    ...factsForPrompt.map(f => `${f.fact} ${f.evidence_snippet || ''}`),
    ...(research.triggers || []).map(t => t.summary || ''),
    proof.supplied_text || '',
  ].join(' ');
  const isSteelOrIndustrial = /steel|sider|industrial|rail|energy|logis/i.test(`${company.segment || ''} ${research.summary || ''}`);
  const recommendedProof = isSteelOrIndustrial ? (variant === 'B' ? 'Shell' : 'CSX') : (proof.primary?.customer || 'SQM');
  const hasFatalityFact = /\b(deadly|fatal|killed|death|muerte|fallec|collapse|colapso)\b/i.test(evidenceText);

  const greetingExample = language === 'es' ? `Hola ${firstName},` : `Hi ${firstName},`;
  const signOffExample = language === 'es' ? `Saludos,\n${brief.sender}\nFlytBase` : `Best,\n${brief.sender}\nFlytBase`;

  const baseTask = `Write a crisp, human, consistently formatted cold outbound email (Touch 1) from ${brief.sender} (${brief.senderTitle || 'BDR'}) at FlytBase to ${contact.name} (${contact.title}) at ${company.name}.
Language: ${langLabel}.
Persona focus (${playbook.label}): ${playbook.priorities.join('; ')}.
${variantGuide}
Offer: ${brief.angle}.
${hasFatalityFact ? 'TONE SENSITIVITY: DATA mentions a fatal incident or deaths. Be respectful, restrained, and human — never use sales hype, never mention TRIFR buzzwords, and never sound opportunistic.' : ''}

EXACT REQUIRED EMAIL STRUCTURE (use \\n\\n blank lines between EVERY block):
1. Greeting line: "${greetingExample}"
2. Opening hook (1–2 short sentences): open immediately with ONE specific, verified fact from DATA.facts (copy its exact URL into "signal_url").
3. Value + proof (2 short sentences): connect that fact to a real operational/safety pain for a ${contact.title}, then cite ONE verified FlytBase customer proof point from DATA.proof_points (preferred for this account/variant: ${recommendedProof}; allowed customers: SQM, Anglo American, Shell, CSX).
4. CTA question (1 short sentence): low-friction question asking for a 15–20 minute call (${playbook.ctaStyle}).
5. Sign-off block: "${signOffExample}"

STRICT RULES:
- Subject: 3–6 plain natural words, no hype, no exclamation marks.
- Body: 70–120 words total. NEVER return one dense paragraph — ALWAYS include blank lines (\\n\\n) between the 5 blocks above.
- Do NOT invent hazards not present in DATA.facts (no unverified "pozos ácidos", "acid ponds", "TRIFR", "audit-ready compliance", or specific tailings claims unless DATA.facts explicitly states them).
- Do NOT claim ${company.name} uses contractors unless DATA.contractor_evidence is non-empty — ask instead.
- If Spanish, use natural Latin American Spanish with ZERO Spanglish (no "en-a-box" or "dock-to-drone").
- Zero placeholders ({...} or [...]), zero corporate buzzwords.
- ${brief.generateSequence ? 'Also write a LinkedIn connection note (max 240 chars, NO URLs, natural peer note referencing the fact) and a Touch 2 follow-up email (45–75 words, separated by \\n\\n, including greeting + fresh proof point from a DIFFERENT customer + short question).' : 'Leave linkedin_note, follow_up_subject, and follow_up_body empty.'}

Return JSON:
{
  "subject": "",
  "body": "Greeting\\n\\nHook paragraph.\\n\\nValue + proof paragraph.\\n\\nCTA question?\\n\\nSign-off",
  "signal": "exact verified fact used",
  "signal_url": "exact url from DATA.facts",
  "hook": "1-sentence explanation of why this angle works for this persona",
  "proof_point_used": "SQM | Anglo American | Shell | CSX",
  "linkedin_note": "",
  "follow_up_subject": "",
  "follow_up_body": ""
}`;

  const data = {
    company: { name: company.name, country: company.country, segment: company.segment },
    contact: { name: contact.name, title: contact.title },
    facts: factsForPrompt,
    triggers: research.triggers || [],
    contractor_evidence: research.contractor_evidence || '',
    flytbase_angle: research.flytbase_angle || '',
    proof_points: proof.supplied_text,
    preferred_proof: recommendedProof,
  };

  let current = await llm.json(baseTask, data, {
    label: `email_${language}_${variant}_${contact.name}`,
    temperature: 0.35,
  });

  const history = [];
  let best = null;

  for (let round = 0; round < 2; round++) {
    const detProblems = runDeterministicChecks(current, {
      language,
      validFactCanons,
      hasContractorEvidence,
      evidenceText,
      contactFirstName: firstName,
      senderName: brief.sender,
    });

    const llmCheck = await llm.json(
      `Act as a sceptical mining ${playbook.label} receiving this cold email in ${language === 'es' ? 'Spanish' : 'English'}.
Audit ruthlessly:
- Is EVERY factual claim strictly supported by DATA.facts or DATA.proof_points?
- Does it sound like a sharp human who did homework (not a prompt template)?
- Is the hook specifically tailored to ${company.name} AND ${contact.title}?
- Would you plausibly reply?
Return JSON: {"score": 1-10, "pass": true|false, "problems": ["specific issues"], "strengths": ["1-2 strengths"]}.`,
      { email: current, ...data },
      { label: `critic_${language}_${variant}_${contact.name}_r${round + 1}`, temperature: 0.1 }
    );

    const allProblems = [...detProblems, ...(Array.isArray(llmCheck.problems) ? llmCheck.problems : [])];
    const numericScore = Math.max(1, Math.min(10, Number(llmCheck.score) || 5));
    const adjustedScore = Math.max(1, numericScore - Math.min(3, detProblems.length));
    const pass = Boolean(llmCheck.pass) && detProblems.length === 0 && adjustedScore >= 7;

    const record = {
      round: round + 1,
      draft: current,
      check: {
        score: adjustedScore,
        raw_llm_score: numericScore,
        pass,
        problems: allProblems,
        deterministic_problems: detProblems,
        strengths: llmCheck.strengths || [],
      },
    };
    history.push(record);

    if (!best || record.check.score > best.check.score || (record.check.score === best.check.score && record.check.pass && !best.check.pass)) {
      best = record;
    }

    if (pass || round === 1) break;

    log?.(`  [critic] ${language.toUpperCase()} v${variant} for ${contact.name}: ${adjustedScore}/10 — rewriting (${allProblems.slice(0, 2).join('; ')})`);
    current = await llm.json(
      `${baseTask}\n\nPREVIOUS DRAFT HAD THESE PROBLEMS — FIX EVERY ONE:\n${JSON.stringify(allProblems)}`,
      data,
      { label: `rewrite_${language}_${variant}_${contact.name}`, temperature: 0.3 }
    );
  }

  return {
    language,
    variant,
    persona: personaKey,
    ...best.draft,
    check: best.check,
    kept_round: best.round,
    rounds_total: history.length,
    history,
  };
}

/**
 * Stage 4: Persona-aware Email Generator supporting EN, ES, or BOTH toggles,
 * A/B variants, Touch 1 + LinkedIn Note + Touch 2 Follow-up, and best-draft Critic Loop.
 */
export async function generateContactMessages({ brief, company, contact, research, llm, log, failures }) {
  const personaKey = detectPersona(contact.title);
  const proof = selectProofPoints(personaKey, brief.proofPoints);
  const mode = brief.languageMode || 'both';
  const languages = mode === 'both' ? ['en', 'es'] : mode === 'es' ? ['es'] : ['en'];
  const variants = brief.generateVariants ? ['A', 'B'] : ['A'];

  if (!(research.facts || []).length) {
    failures.push({
      stage: 'emails',
      entity: `${contact.name} (${company.name})`,
      issue: 'No verified Stage 2 research facts available to anchor personalization.',
      fix: 'Improve research queries for this account before generating outbound emails.',
    });
  }

  if (languages.includes('es') && /brazil|brasil/i.test(company.country || '')) {
    failures.push({
      stage: 'localization',
      entity: `${contact.name} (${company.name})`,
      issue: `${company.name} operates primarily in Brazil (Portuguese), but the ES toggle generated Spanish copy.`,
      fix: 'Localize to Brazilian Portuguese (PT-BR) or use the English variant before sending.',
    });
  }

  const messages = {};
  for (const lang of languages) {
    messages[lang] = [];
    for (const variant of variants) {
      log(`Stage 4 — Writing ${lang.toUpperCase()} Variant ${variant} for ${contact.name} (${personaKey})`);
      try {
        const msg = await draftAndCritiqueOne({
          brief,
          company,
          contact,
          research,
          personaKey,
          proof,
          language: lang,
          variant,
          llm,
          log,
        });
        messages[lang].push(msg);
        if (!msg.check.pass) {
          failures.push({
            stage: 'emails',
            entity: `${contact.name} (${company.name}) [${lang.toUpperCase()}-${variant}]`,
            issue: `Email scored ${msg.check.score}/10 and needs human review: ${msg.check.problems.join('; ')}`,
            fix: 'Review flagged claims or supply stronger site-specific fact before sending.',
          });
        }
      } catch (err) {
        failures.push({
          stage: 'emails',
          entity: `${contact.name} (${company.name}) [${lang.toUpperCase()}-${variant}]`,
          issue: `Draft skipped due to LLM error: ${err.message.slice(0, 160)}`,
          fix: 'Re-run after transient rate limit clears; other variants & contacts were preserved.',
        });
        log(`  [warn] Skipped ${lang.toUpperCase()} v${variant} for ${contact.name}: ${err.message.slice(0, 100)}`);
      }
    }
  }

  return { persona: personaKey, messages };
}
