import assert from 'node:assert/strict';
import test from 'node:test';
import { getKeyStatus } from '../src/env.mjs';
import { matchCsvContacts } from '../src/enrichment.mjs';
import { buildExportBundle } from '../src/exporter.mjs';
import { detectPersona, runDeterministicChecks } from '../src/stages/emails.mjs';
import {
  canonicalUrl,
  cleanDomain,
  compactHits,
  companiesMatch,
  extractJsonObject,
  extractLinkedInHandle,
  nameMatchesEvidence,
  parseCsv,
} from '../src/utils.mjs';

test('parseCsv handles UTF-8 BOM, CRLF, and quoted commas', () => {
  const sample = '\uFEFFCompany Name,First Name,Last Name,Title,Email\r\n"Minera, Escondida",Ana,Pérez,"Head of Operations, Mine",ana@example.com\r\n';
  const rows = parseCsv(sample);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['company name'], 'Minera, Escondida');
  assert.equal(rows[0]['first name'], 'Ana');
  assert.equal(rows[0].title, 'Head of Operations, Mine');
  assert.equal(rows[0].email, 'ana@example.com');
});

test('companiesMatch avoids v1 first-word false positives', () => {
  assert.equal(companiesMatch('Minera Escondida', 'Minera Los Pelambres'), false);
  assert.equal(companiesMatch('Grupo México', 'Grupo Peñoles'), false);
  assert.equal(companiesMatch('Rio Tinto', 'Rio Negro Mining'), false);
  assert.equal(companiesMatch('Codelco', 'Corporación Nacional del Cobre (Codelco)'), true);
  assert.equal(companiesMatch('Antofagasta Minerals', 'Antofagasta plc'), true);
  assert.equal(companiesMatch('NovaAndino Litio', 'NovaAndino'), true);
});

test('nameMatchesEvidence requires both first and last name tokens', () => {
  assert.equal(nameMatchesEvidence('Carlos Mendoza', 'Carlos Silva is VP Operations'), false);
  assert.equal(nameMatchesEvidence('Carlos Mendoza', 'Carlos Mendoza - Head of Operations at Codelco'), true);
  assert.equal(nameMatchesEvidence('María José González', 'Entrevista con María González, Gerente HSE'), true);
});

test('canonicalUrl and extractLinkedInHandle normalize locale LinkedIn URLs', () => {
  assert.equal(
    canonicalUrl('https://cl.linkedin.com/in/carlos-mendoza-123/'),
    canonicalUrl('https://www.linkedin.com/in/carlos-mendoza-123')
  );
  assert.equal(extractLinkedInHandle('https://pe.linkedin.com/in/ana-perez-ops/'), 'ana-perez-ops');
  assert.equal(cleanDomain('https://www.codelco.com/en/home'), 'codelco.com');
  assert.equal(cleanDomain('https://www.linkedin.com/company/codelco'), '');
});

test('matchCsvContacts matches accurately by company and flags status', () => {
  const rows = [
    { 'company name': 'Minera Los Pelambres', name: 'Wrong Guy', title: 'VP Ops', email: 'wrong@pelambres.cl' },
    { 'company name': 'Antofagasta Minerals', name: 'Elena Rojas', title: 'VP HSE', email: 'elena@antofagasta.cl', 'email status': 'Verified' },
  ];
  const matched = matchCsvContacts({ name: 'Minera Escondida' }, rows);
  assert.equal(matched.length, 0);
  const matchedAnto = matchCsvContacts({ name: 'Antofagasta plc' }, rows);
  assert.equal(matchedAnto.length, 1);
  assert.equal(matchedAnto[0].email_status, 'verified');
});

test('extractJsonObject parses fenced and wrapped JSON cleanly', () => {
  const obj1 = extractJsonObject('```json\n{"ok":true,"n":2}\n```');
  assert.deepEqual(obj1, { ok: true, n: 2 });
  const obj2 = extractJsonObject('Here is the result: {"a": "x{y}", "b": 1} thanks!');
  assert.deepEqual(obj2, { a: 'x{y}', b: 1 });
});

test('detectPersona classifies mining titles accurately', () => {
  assert.equal(detectPersona('VP of HSE & Sustainability'), 'hse');
  assert.equal(detectPersona('Gerente General de Faena'), 'site_director');
  assert.equal(detectPersona('Head of Operations'), 'operations');
  assert.equal(detectPersona('Chief Financial Officer'), 'general');
});

test('runDeterministicChecks catches placeholders, banned phrases, unsupported contractors, formatting, and bad URLs', () => {
  const valid = new Set([canonicalUrl('https://example.com/news/1')]);
  const badDraft = {
    subject: 'Quick question for you {first_name}',
    body: 'I hope this finds you well. Your contractors inspect tailings slowly. Let us talk about a game-changer with TRIFR risk.',
    signal_url: 'https://fake.example/invented',
    linkedin_note: 'Check out https://example.com/very-long-link',
  };
  const issues = runDeterministicChecks(badDraft, {
    language: 'en',
    validFactCanons: valid,
    hasContractorEvidence: false,
    evidenceText: 'The company announced a mine expansion.',
    contactFirstName: 'Carlos',
    senderName: 'Vadic Jaiswal',
  });
  assert.ok(issues.some(i => /placeholder/i.test(i)));
  assert.ok(issues.some(i => /cliché/i.test(i)));
  assert.ok(issues.some(i => /signal_url/i.test(i)));
  assert.ok(issues.some(i => /contractor/i.test(i)));
  assert.ok(issues.some(i => /Formatting error/i.test(i)));
  assert.ok(issues.some(i => /Missing greeting/i.test(i)));
  assert.ok(issues.some(i => /Missing sign-off/i.test(i)));
  assert.ok(issues.some(i => /raw URLs/i.test(i)));
  assert.ok(issues.some(i => /TRIFR/i.test(i)));

  const goodEs = {
    subject: 'Inspección en faena norte',
    body:
      'Hola Carlos,\n\nVi que su compañía anunció la ampliación de capacidad de procesamiento este año.\n\nEn operaciones remotas de 24 horas, revisar accesos manualmente quita horas valiosas al equipo en terreno. Con FlytBase y Adentu, SQM automatizó inspecciones sobre 678 km² con más de 95% de confiabilidad y tiempos de horas en lugar de días.\n\n¿Actualmente usan contratistas para estas revisiones o tendría sentido conversar 20 minutos la próxima semana?\n\nSaludos,\nVadic Jaiswal\nFlytBase',
    signal_url: 'https://example.com/news/1',
    linkedin_note: 'Hola Carlos, vi el anuncio de ampliación este año. En FlytBase automatizamos inspecciones con SQM en Atacama. ¿Conectamos?',
  };
  const esIssues = runDeterministicChecks(goodEs, {
    language: 'es',
    validFactCanons: valid,
    hasContractorEvidence: false,
    evidenceText: 'Ampliación de capacidad de procesamiento.',
    contactFirstName: 'Carlos',
    senderName: 'Vadic Jaiswal',
  });
  assert.deepEqual(esIssues, []);
});

test('buildExportBundle produces all 7 deliverables including visible failures.md', () => {
  const bundle = buildExportBundle({
    runId: 'test-run',
    accounts: [],
    failures: [{ stage: 'enrichment', entity: 'TestCo', issue: 'No key', fix: 'Add HUNTER_API_KEY' }],
    audit: { searches: [], llmCalls: [] },
  });
  assert.ok(bundle['accounts.csv'].includes('ICP Score'));
  assert.ok(bundle['contacts.csv'].includes('Email Status'));
  assert.ok(bundle['failures.md'].includes('Add HUNTER_API_KEY'));
  assert.ok('audit.json' in bundle);
});

test('getKeyStatus never exposes secret values', () => {
  const s = getKeyStatus('/tmp/nonexistent-flytbase-dir');
  assert.equal(typeof s.tavily, 'boolean');
  assert.equal('TAVILY_API_KEY' in s, false);
  assert.equal('GEMINI_API_KEY' in s, false);
});

test('compactHits caps hit count and snippet length while preserving URLs', () => {
  const raw = Array.from({ length: 20 }, (_, i) => ({
    title: 'T'.repeat(200),
    url: `https://example.com/${i}`,
    text: 'word '.repeat(300),
    canonical: `example.com/${i}`,
  }));
  const c = compactHits(raw, 5, 100);
  assert.equal(c.length, 5);
  assert.equal(c[0].url, 'https://example.com/0');
  assert.ok(c[0].text.length <= 100);
  assert.ok(!('canonical' in c[0]));
});
