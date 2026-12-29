import fs from 'node:fs';
import path from 'node:path';
import { saveRunArtifacts } from './exporter.mjs';
import { createLlmClient } from './llm.mjs';
import { discoverAccounts } from './stages/accounts.mjs';
import { discoverContacts } from './stages/contacts.mjs';
import { generateContactMessages } from './stages/emails.mjs';
import { buildIcp } from './stages/icp.mjs';
import { researchAccount } from './stages/research.mjs';
import { createSearchClient } from './tavily.mjs';
import { parseCsv, slugify } from './utils.mjs';

export function listSavedRuns(baseDir = process.cwd()) {
  const dir = path.join(baseDir, 'runs');
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory());
  return entries
    .map(d => {
      const p = path.join(dir, d.name, 'results.json');
      if (!fs.existsSync(p)) return null;
      try {
        const r = JSON.parse(fs.readFileSync(p, 'utf8'));
        const contactsCount = (r.accounts || []).reduce((acc, a) => acc + (a.contacts?.length || 0), 0);
        const emailsCount = (r.accounts || []).reduce(
          (acc, a) =>
            acc +
            (a.contacts || []).reduce(
              (ac, c) => ac + (c.messages?.en?.length || 0) + (c.messages?.es?.length || 0),
              0
            ),
          0
        );
        return {
          runId: r.runId || d.name,
          startedAt: r.startedAt,
          completedAt: r.completedAt,
          status: r.status || 'completed',
          reference: r.brief?.reference || '',
          vertical: r.brief?.vertical || '',
          languageMode: r.brief?.languageMode || 'en',
          accountsCount: r.accounts?.length || 0,
          contactsCount,
          emailsCount,
          failuresCount: r.failures?.length || 0,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
}

export function loadSavedRun(runId, baseDir = process.cwd()) {
  const safeId = path.basename(runId);
  const p = path.join(baseDir, 'runs', safeId, 'results.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function createPipelineRunner(baseDir = process.cwd()) {
  let state = {
    running: false,
    stage: 'idle',
    progressPct: 0,
    log: [],
    currentRunId: null,
    result: null,
  };
  let abortController = null;

  const log = msg => {
    const line = `${new Date().toLocaleTimeString('en-GB', { hour12: false })}  ${msg}`;
    state.log.push(line);
    if (state.log.length > 400) state.log.shift();
    console.log(line);
  };

  function getStatus() {
    return {
      running: state.running,
      stage: state.stage,
      progressPct: state.progressPct,
      log: state.log,
      currentRunId: state.currentRunId,
      result: state.result,
    };
  }

  function stop() {
    if (!state.running || !abortController) return false;
    log('Cancellation requested by user — finishing current step...');
    abortController.abort(new Error('Cancelled by user'));
    return true;
  }

  function start(brief) {
    if (state.running) return { started: false, error: 'A run is already in progress.' };
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const runId = `${ts}-${slugify(brief.reference || brief.vertical).slice(0, 20)}`;

    abortController = new AbortController();
    state = {
      running: true,
      stage: 'icp',
      progressPct: 5,
      log: [],
      currentRunId: runId,
      result: {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        brief: { ...brief, csv: brief.csv ? `[${parseCsv(brief.csv).length} CSV rows uploaded]` : '' },
        icp: null,
        skippedAccounts: [],
        accounts: [],
        failures: [],
        metrics: { searchCalls: 0, llmCalls: 0 },
        audit: { searches: [], llmCalls: [] },
      },
    };

    const uploadedRows = brief.csv?.trim() ? parseCsv(brief.csv) : [];
    const search = createSearchClient({ log, audit: state.result.audit, signal: abortController.signal });
    const llm = createLlmClient({ log, audit: state.result.audit, signal: abortController.signal });

    (async () => {
      try {
        if (uploadedRows.length) {
          log(`Loaded ${uploadedRows.length} row(s) from uploaded contact CSV`);
        }

        // Stage 0: ICP
        state.stage = 'icp';
        state.progressPct = 12;
        state.result.icp = await buildIcp({ brief, search, llm, log });
        saveRunArtifacts(state.result, baseDir);

        // Stage 1: Accounts
        state.stage = 'accounts';
        state.progressPct = 24;
        const { accounts, skipped } = await discoverAccounts({
          brief,
          icp: state.result.icp,
          search,
          llm,
          log,
          failures: state.result.failures,
        });
        state.result.skippedAccounts = skipped;

        const perAccountSpan = accounts.length ? 70 / accounts.length : 70;
        for (let i = 0; i < accounts.length; i++) {
          if (abortController.signal.aborted) throw new Error('Cancelled by user');
          const c = accounts[i];
          const basePct = 25 + Math.round(i * perAccountSpan);

          try {
            // Stage 2: Research
            state.stage = `research (${i + 1}/${accounts.length}: ${c.name})`;
            state.progressPct = basePct + Math.round(perAccountSpan * 0.25);
            const research = await researchAccount({
              brief,
              company: c,
              search,
              llm,
              log,
              failures: state.result.failures,
            });

            // Stage 3: Contacts
            state.stage = `contacts (${i + 1}/${accounts.length}: ${c.name})`;
            state.progressPct = basePct + Math.round(perAccountSpan * 0.55);
            const { contacts, rejected } = await discoverContacts({
              brief,
              company: { ...c, domain: research.official_domain || c.domain },
              uploadedRows,
              search,
              llm,
              log,
              failures: state.result.failures,
              signal: abortController.signal,
            });

            // Stage 4: Emails (isolated per contact so one LLM error never discards an account!)
            state.stage = `emails (${i + 1}/${accounts.length}: ${c.name})`;
            state.progressPct = basePct + Math.round(perAccountSpan * 0.85);
            for (const p of contacts) {
              if (abortController.signal.aborted) throw new Error('Cancelled by user');
              try {
                const { persona, messages } = await generateContactMessages({
                  brief,
                  company: c,
                  contact: p,
                  research,
                  llm,
                  log,
                  failures: state.result.failures,
                });
                p.persona = persona;
                p.messages = messages;
              } catch (emailErr) {
                if (abortController.signal.aborted) throw emailErr;
                p.persona = p.persona || 'general';
                p.messages = p.messages || { en: [], es: [] };
                state.result.failures.push({
                  stage: 'emails',
                  entity: `${p.name} (${c.name})`,
                  issue: `Email generation paused on error: ${emailErr.message.slice(0, 180)}`,
                  fix: 'Re-run after transient API rate limits clear; contact & research data were preserved.',
                });
                log(`  [warn] Email step failed for ${p.name} (${c.name}) — keeping account & contact data`);
              }
            }

            state.result.accounts.push({
              ...c,
              domain: research.official_domain || c.domain,
              research,
              contacts,
              rejectedContacts: rejected,
            });
            state.result.metrics = { searchCalls: search.callCount, llmCalls: llm.callCount };
            saveRunArtifacts(state.result, baseDir);
          } catch (err) {
            if (abortController.signal.aborted) throw err;
            state.result.failures.push({
              stage: 'account_pipeline',
              entity: c.name,
              issue: err.message,
              fix: 'Inspect the log trace and re-run once transient API errors clear.',
            });
            log(`  [error] ${c.name}: ${err.message}`);
          }
        }

        state.result.status = 'completed';
        state.stage = 'completed';
        state.progressPct = 100;
        log(`Done! Run saved as ${runId} (${state.result.accounts.length} accounts, ${state.result.failures.length} failure/note items).`);
      } catch (err) {
        const cancelled = abortController.signal.aborted;
        state.result.status = cancelled ? 'cancelled' : 'failed';
        state.stage = cancelled ? 'cancelled' : 'failed';
        if (!cancelled) {
          state.result.failures.push({
            stage: 'pipeline',
            entity: runId,
            issue: err.message,
            fix: 'Check .env API keys and network connectivity, then re-run.',
          });
        }
        log(`${cancelled ? 'Stopped' : 'Failed'}: ${err.message}`);
      } finally {
        state.result.completedAt = new Date().toISOString();
        state.result.metrics = { searchCalls: search.callCount, llmCalls: llm.callCount };
        saveRunArtifacts(state.result, baseDir);
        state.running = false;
        abortController = null;
      }
    })();

    return { started: true, runId };
  }

  return { getStatus, start, stop };
}
