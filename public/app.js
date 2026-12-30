const EXPORT_LIST = [
  ['accounts.csv', 'Accounts CSV'],
  ['contacts.csv', 'Contacts CSV'],
  ['research.md', 'Research MD'],
  ['emails.md', 'Emails MD'],
  ['failures.md', 'Failures MD'],
  ['results.json', 'Results JSON'],
  ['audit.json', 'Audit Trace'],
];

const state = {
  tab: 'setup',
  selectedRunId: '',
  liveStatus: { running: false, stage: 'idle', progressPct: 0, log: [], result: null },
  loadedRun: null,
  strategyText: '',
  emailLangView: 'en',
  emailVarView: 'A',
  emailAccountFilter: 'all',
  failureStageFilter: 'all',
};

const esc = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const activeResult = () => (state.selectedRunId ? state.loadedRun : state.liveStatus.result);
const $ = id => document.getElementById(id);

function formatParagraphs(text) {
  const blocks = String(text || '')
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map(b => b.trim())
    .filter(Boolean);
  if (!blocks.length) return '';
  return blocks.map(b => `<p>${esc(b).replace(/\r?\n/g, '<br>')}</p>`).join('');
}

function inlineMd(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderMarkdown(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (/^---+$/.test(line.trim())) { out.push('<hr>'); i++; continue; }

    // Table block
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headers = line.trim().slice(1, -1).split('|').map(c => c.trim());
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(lines[i].trim().slice(1, -1).split('|').map(c => c.trim()));
        i++;
      }
      out.push(
        `<table><thead><tr>${headers.map(h => `<th>${inlineMd(h)}</th>`).join('')}</tr></thead>` +
          `<tbody>${bodyRows.map(r => `<tr>${r.map(c => `<td>${inlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      );
      continue;
    }

    // Headings
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`);
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        q.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${q.map(inlineMd).join('<br>')}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line.trim())) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map(it => `<li>${inlineMd(it)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line.trim())) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      out.push(`<ol>${items.map(it => `<li>${inlineMd(it)}</li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|[-*]\s|\d+\.\s|\||>|---)/.test(lines[i].trim())) {
      para.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${para.map(inlineMd).join(' ')}</p>`);
  }
  return out.join('\n');
}

function setActiveTab(tabName) {
  state.tab = tabName;
  document.querySelectorAll('#tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
  $('setupPanel').classList.toggle('hidden', tabName !== 'setup');
  $('tabContent').classList.toggle('hidden', tabName === 'setup');
  renderTab();
}

async function init() {
  const cfg = await (await fetch('/api/config')).json();
  fillForm(cfg.defaultBrief);
  renderKeyBadges(cfg.keys);
  if (cfg.keys.usingLegacyKeysFile) $('legacyWarning').classList.remove('hidden');

  // Language toggle buttons
  $('langToggle').addEventListener('click', e => {
    const btn = e.target.closest('button[data-lang]');
    if (!btn) return;
    document.querySelectorAll('#langToggle button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector('input[name="languageMode"]').value = btn.dataset.lang;
  });

  // CSV file upload
  $('csvFile').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    $('csvText').value = await file.text();
  });

  // Tabs
  $('tabs').addEventListener('click', e => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    setActiveTab(btn.dataset.tab);
  });

  // Run history selector
  $('runSelect').addEventListener('change', async e => {
    state.selectedRunId = e.target.value;
    if (state.selectedRunId) {
      state.loadedRun = await (await fetch(`/api/runs/${encodeURIComponent(state.selectedRunId)}`)).json();
      if (state.tab === 'setup') setActiveTab('overview');
    } else {
      state.loadedRun = null;
    }
    renderAll();
  });

  // Form submit -> run agent & jump straight to Live Trace
  $('briefForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('formError').classList.add('hidden');
    const fd = new FormData($('briefForm'));
    const payload = {
      vertical: fd.get('vertical'),
      reference: fd.get('reference'),
      roles: fd.get('roles'),
      angle: fd.get('angle'),
      customers: fd.get('customers'),
      sender: fd.get('sender'),
      senderTitle: fd.get('senderTitle'),
      count: Number(fd.get('count')),
      maxContactsPerAccount: Number(fd.get('maxContactsPerAccount')),
      languageMode: fd.get('languageMode'),
      generateVariants: Boolean($('briefForm').elements.generateVariants.checked),
      generateSequence: Boolean($('briefForm').elements.generateSequence.checked),
      proofPoints: fd.get('proofPoints'),
      csv: fd.get('csv'),
    };
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      $('formError').textContent = data.error || 'Could not start run.';
      $('formError').classList.remove('hidden');
      return;
    }
    state.selectedRunId = '';
    $('runSelect').value = '';
    state.loadedRun = null;
    setActiveTab('overview');
    await pollStatus();
  });

  // Stop button
  $('stopBtn').addEventListener('click', async () => {
    await fetch('/api/stop', { method: 'POST' });
    await pollStatus();
  });

  // Load strategy doc lazily
  fetch('/api/strategy')
    .then(r => (r.ok ? r.text() : ''))
    .then(t => {
      state.strategyText = t;
      if (state.tab === 'strategy') renderTab();
    });

  await refreshRuns();
  await pollStatus();
  setInterval(pollStatus, 2000);
}

function fillForm(b) {
  const f = $('briefForm').elements;
  for (const key of ['vertical', 'reference', 'roles', 'angle', 'customers', 'sender', 'senderTitle', 'count', 'maxContactsPerAccount', 'proofPoints', 'languageMode']) {
    if (f[key] && b[key] !== undefined) f[key].value = b[key];
  }
  f.generateVariants.checked = Boolean(b.generateVariants);
  f.generateSequence.checked = Boolean(b.generateSequence);
}

function renderKeyBadges(keys) {
  const items = [
    ['Tavily', keys.tavily, true],
    ['Gemini', keys.gemini, !keys.groq],
    ['Groq', keys.groq, !keys.gemini],
    ['Apollo', keys.apollo, false],
    ['Hunter', keys.hunter, false],
  ];
  $('keyBadges').innerHTML = items
    .map(([name, on, req]) => {
      const cls = on ? 'key-chip on' : req ? 'key-chip req-miss' : 'key-chip';
      return `<span class="${cls}">${esc(name)}: ${on ? 'ON' : req ? 'NEEDED' : 'off'}</span>`;
    })
    .join('');
}

async function refreshRuns() {
  try {
    const { runs } = await (await fetch('/api/runs')).json();
    const cur = state.selectedRunId;
    $('runSelect').innerHTML =
      `<option value="">Latest / Live Run</option>` +
      (runs || [])
        .map(r => `<option value="${esc(r.runId)}">${esc(r.runId.slice(0, 16))} · ${esc(r.reference.slice(0, 18))} (${r.accountsCount} accts)</option>`)
        .join('');
    $('runSelect').value = cur;
  } catch {
    // ignore transient poll errors
  }
}

async function pollStatus() {
  try {
    const prevRunning = state.liveStatus.running;
    state.liveStatus = await (await fetch('/api/status')).json();
    if (prevRunning && !state.liveStatus.running) refreshRuns();
    renderAll();
  } catch {
    // keep UI usable if server restarts
  }
}

function renderAll() {
  const s = state.liveStatus;
  $('runBtn').disabled = s.running;
  $('stopBtn').disabled = !s.running;
  const pill = $('statusPill');
  const st = s.running ? 'running' : activeResult()?.status || 'idle';
  pill.textContent = st;
  pill.className = `pill pill-${st === 'completed' ? 'completed' : st === 'running' ? 'running' : st === 'failed' || st === 'cancelled' ? 'failed' : 'idle'}`;
  $('stageLabel').textContent = s.running ? s.stage : activeResult() ? `Loaded run: ${activeResult().runId}` : 'Ready — configure brief below and click Run FlytScout';
  const pct = s.running ? s.progressPct : activeResult()?.status === 'completed' ? 100 : 0;
  $('progressPct').textContent = `${pct}%`;
  $('progressFill').style.width = `${pct}%`;

  const r = activeResult();
  const q = state.selectedRunId ? `?runId=${encodeURIComponent(state.selectedRunId)}` : '';
  $('exportLinks').innerHTML = EXPORT_LIST.map(([f, lbl]) => `<a href="/api/export/${f}${q}" download>${esc(lbl)}</a>`).join('');

  // KPIs
  const accounts = r?.accounts || [];
  const contacts = accounts.flatMap(a => a.contacts || []);
  const emailsFound = contacts.filter(c => c.email).length;
  const allMsgs = contacts.flatMap(c => [...(c.messages?.en || []), ...(c.messages?.es || [])]);
  const passed = allMsgs.filter(m => m.check?.pass).length;
  $('kpiAccounts').textContent = accounts.length;
  $('kpiContacts').textContent = contacts.length;
  $('kpiVerifiedEmails').textContent = emailsFound;
  $('kpiPassedEmails').textContent = allMsgs.length ? `${passed}/${allMsgs.length}` : '0';
  $('kpiFailures').textContent = r?.failures?.length || 0;

  if (state.tab !== 'setup') renderTab();
}

function renderTab() {
  if (state.tab === 'setup') return;
  const root = $('tabContent');
  const r = activeResult();

  if (state.tab === 'overview') return renderOverview(root, r);
  if (state.tab === 'accounts') return renderAccounts(root, r);
  if (state.tab === 'contacts') return renderContacts(root, r);
  if (state.tab === 'research') return renderResearch(root, r);
  if (state.tab === 'emails') return renderEmails(root, r);
  if (state.tab === 'failures') return renderFailures(root, r);
  if (state.tab === 'strategy') {
    root.innerHTML = `<div class="card strategy-html">
      <div class="strategy-toolbar no-print">
        <span class="meta"><strong>Deliverable 4</strong> · 1-Page Go-To-Market Playbook</span>
        <button type="button" class="btn-mini btn-print" id="printStrategyBtn">Print / Save 1-Page PDF</button>
      </div>
      ${renderMarkdown(state.strategyText || 'Strategy document not loaded.')}
    </div>`;
    const btn = $('printStrategyBtn');
    if (btn) btn.onclick = () => window.print();
  }
}

function renderOverview(root, r) {
  const icp = r?.icp;
  const icpHtml = icp
    ? `<div class="card">
        <h3>Dynamic ICP Model — ${esc(icp.reference)}</h3>
        <p>${esc(icp.reference_summary)}</p>
        <div>${(icp.criteria || []).map(c => `<span class="tag tag-accent">${esc(c)}</span>`).join('')}</div>
        <p class="meta" style="margin-top:10px"><strong>Generated discovery queries:</strong> ${(icp.discovery_queries || []).map(q => `<code>${esc(q)}</code>`).join(' · ')}</p>
      </div>`
    : '';

  const metricsHtml = r?.metrics
    ? `<p class="meta" style="margin-top:0">Tavily searches: <strong>${r.metrics.searchCalls || 0}</strong> · LLM calls: <strong>${r.metrics.llmCalls || 0}</strong> · Language mode: <strong>${esc(r.brief?.languageMode || '')}</strong></p>`
    : '';

  const logs = state.selectedRunId ? [`Loaded archived run: ${r?.runId || ''}`] : state.liveStatus.log || [];
  root.innerHTML =
    icpHtml +
    `<div class="card"><h3>Live Pipeline Trace</h3>${metricsHtml}<pre class="log-pre">${esc(logs.join('\n') || 'Go to "1. Run Agent" and click Run FlytScout to begin.')}</pre></div>`;
}

function renderAccounts(root, r) {
  const accounts = r?.accounts || [];
  if (!accounts.length) {
    root.innerHTML = `<div class="card empty">No accounts identified yet. Run the agent from tab 1.</div>`;
    return;
  }
  const rows = accounts
    .map(a => {
      const sb = a.score_breakdown || {};
      const scoreCls = a.score >= 70 ? 'tag-ok' : a.score >= 55 ? 'tag-warn' : 'tag-err';
      return `<tr>
        <td><strong>${esc(a.name)}</strong><div class="meta">${esc(a.domain || a.research?.official_domain || 'domain unknown')}</div>${a.research?.competitor_risk ? `<div class="tag tag-warn" style="margin-top:4px">Competitor hit</div>` : ''}</td>
        <td>${esc(a.country)}<div class="meta">${esc(a.segment)}</div></td>
        <td>
          <div class="score-bar"><span class="tag ${scoreCls}">${a.score}/100</span><div class="bar-bg"><div class="bar-fg" style="width:${Math.min(100, a.score)}%"></div></div></div>
          <div class="meta">S:${sb.scale ?? '-'} · V:${sb.vertical_fit ?? '-'} · G:${sb.geography ?? '-'} · H:${sb.hazard_24x7 ?? '-'} · T:${sb.tech_expansion ?? '-'}</div>
        </td>
        <td>${esc(a.why)}<div class="meta" style="margin-top:4px"><a href="${esc(a.source_url)}" target="_blank" rel="noopener">Source ↗</a></div></td>
      </tr>`;
    })
    .join('');

  const skippedHtml = (r?.skippedAccounts || []).length
    ? `<div class="card"><h3>Excluded / Skipped Candidates (${r.skippedAccounts.length})</h3>${r.skippedAccounts.map(s => `<span class="tag tag-warn">${esc(s.name)} — ${esc(s.reason)}</span>`).join('')}</div>`
    : '';

  const rubricLegend = `<div class="rubric-strip">
    <span class="rubric-label">ICP 100-Pt Rubric:</span>
    <span class="rubric-item"><strong>S</strong> Scale /25</span>
    <span class="rubric-item"><strong>V</strong> Vertical Fit /25</span>
    <span class="rubric-item"><strong>G</strong> Geography /20</span>
    <span class="rubric-item"><strong>H</strong> Hazard &amp; 24×7 /15</span>
    <span class="rubric-item"><strong>T</strong> Tech &amp; Expansion /15</span>
  </div>`;

  root.innerHTML = `<div class="card"><h3>Qualified Target Accounts (${accounts.length})</h3>${rubricLegend}<table><thead><tr><th>Company</th><th>Location / Segment</th><th>ICP Score (100)</th><th>Verified Rationale</th></tr></thead><tbody>${rows}</tbody></table></div>${skippedHtml}`;
}

function renderContacts(root, r) {
  const people = (r?.accounts || []).flatMap(a => (a.contacts || []).map(c => ({ a, c })));
  if (!people.length) {
    root.innerHTML = `<div class="card empty">No contacts discovered yet.</div>`;
    return;
  }
  const rows = people
    .map(({ a, c }) => {
      const badgeCls =
        c.email_status === 'verified' ? 'tag-ok' :
        c.email_status === 'csv_uploaded' || c.email_status === 'found_unverified' || c.email_status === 'domain_mismatch' ? 'tag-warn' : 'tag-err';
      return `<tr>
        <td><strong>${esc(c.name)}</strong><div class="meta">${esc(c.title)}</div></td>
        <td>${esc(a.name)}<div class="meta"><span class="tag tag-accent">${esc(c.persona || '')}</span></div></td>
        <td>${esc(c.email || 'not found')}<div style="margin-top:4px"><span class="tag ${badgeCls}">${esc(c.email_status)}</span>${c.email_confidence ? `<span class="meta">${c.email_confidence}%</span>` : ''}</div></td>
        <td>${c.linkedin ? `<a href="${esc(c.linkedin)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : '—'}<div class="meta">${esc(c.source)}</div></td>
        <td class="meta">${esc(c.verification_notes)}</td>
      </tr>`;
    })
    .join('');
  root.innerHTML = `<div class="card"><h3>Discovered &amp; Enriched Contacts (${people.length})</h3><table><thead><tr><th>Contact</th><th>Account / Persona</th><th>Email &amp; Status</th><th>Profile / Source</th><th>Verification Notes</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderResearch(root, r) {
  const accounts = r?.accounts || [];
  if (!accounts.length) {
    root.innerHTML = `<div class="card empty">No account research briefs yet.</div>`;
    return;
  }
  root.innerHTML = accounts
    .map(a => {
      const rs = a.research || {};
      const facts = (rs.facts || [])
        .map(f => `<li><span class="tag">${esc(f.category)}</span><span class="meta">${esc(f.date)}</span> — ${esc(f.fact)} <a href="${esc(f.url)}" target="_blank" rel="noopener">source ↗</a></li>`)
        .join('');
      const triggers = (rs.triggers || [])
        .map(t => `<span class="tag ${t.urgency === 'high' ? 'tag-ok' : 'tag-accent'}">${esc(t.type)} (${esc(t.urgency)}): ${esc(t.summary)}</span>`)
        .join('');
      return `<div class="card">
        <div class="card-head"><h3>${esc(a.name)}</h3><span class="tag tag-accent">ICP ${a.score}/100</span></div>
        <p>${esc(rs.summary)}</p>
        ${triggers ? `<div style="margin:10px 0"><strong>Triggers:</strong><br>${triggers}</div>` : ''}
        <ul style="padding-left:18px;margin:8px 0">${facts || '<li>No verified facts survived URL check.</li>'}</ul>
        <p class="meta"><strong>Contractor evidence:</strong> ${esc(rs.contractor_evidence || 'None found — email asks rather than assumes.')}</p>
        <p class="meta"><strong>FlytBase angle:</strong> ${esc(rs.flytbase_angle)}</p>
        ${rs.competitor_risk ? `<p class="tag tag-warn">Competitor check: ${esc(rs.competitor_risk)}</p>` : ''}
      </div>`;
    })
    .join('');
}

function renderEmails(root, r) {
  const allPeople = (r?.accounts || []).flatMap(a => (a.contacts || []).map(c => ({ a, c })));
  if (!allPeople.length) {
    root.innerHTML = `<div class="card empty">No generated emails yet.</div>`;
    return;
  }

  const accountNames = [...new Set(allPeople.map(({ a }) => a.name))];
  if (state.emailAccountFilter !== 'all' && !accountNames.includes(state.emailAccountFilter)) {
    state.emailAccountFilter = 'all';
  }
  const people =
    state.emailAccountFilter === 'all'
      ? allPeople
      : allPeople.filter(({ a }) => a.name === state.emailAccountFilter);

  const accountChips = [
    `<button class="btn-mini ${state.emailAccountFilter === 'all' ? 'active' : ''}" data-evacct="all">All (${allPeople.length})</button>`,
    ...accountNames.map(name => {
      const cnt = allPeople.filter(({ a }) => a.name === name).length;
      return `<button class="btn-mini ${state.emailAccountFilter === name ? 'active' : ''}" data-evacct="${esc(name)}">${esc(name)} (${cnt})</button>`;
    }),
  ].join('');

  const controls = `<div class="card email-controls">
    <div class="control-group"><span class="meta"><strong>Account:</strong></span>${accountChips}</div>
    <div class="control-group"><span class="meta"><strong>Language:</strong></span>
      <button class="btn-mini ${state.emailLangView === 'en' ? 'active' : ''}" data-evlang="en">EN</button>
      <button class="btn-mini ${state.emailLangView === 'es' ? 'active' : ''}" data-evlang="es">ES</button>
    </div>
    <div class="control-group"><span class="meta"><strong>Variant:</strong></span>
      <button class="btn-mini ${state.emailVarView === 'A' ? 'active' : ''}" data-evvar="A">A (Signal / Ops)</button>
      <button class="btn-mini ${state.emailVarView === 'B' ? 'active' : ''}" data-evvar="B">B (Safety / Risk)</button>
    </div>
  </div>`;

  const cards = people
    .map(({ a, c }) => {
      const list = c.messages?.[state.emailLangView] || c.messages?.en || c.messages?.es || [];
      const msg = list.find(m => m.variant === state.emailVarView) || list[0];
      if (!msg) return '';
      const passCls = msg.check?.pass ? 'tag-ok' : 'tag-err';
      const emailStatusCls =
        c.email_status === 'verified' ? 'tag-ok' :
        c.email_status === 'domain_mismatch' || c.email_status === 'found_unverified' ? 'tag-warn' : 'tag-err';
      const domainWarning =
        c.email_status === 'domain_mismatch'
          ? `<div class="email-warning-banner"><strong>Domain mismatch caught:</strong> ${esc(c.email)} does not match ${esc(a.domain || a.name)}'s domain. Verify current employer on LinkedIn before sending.</div>`
          : c.email_status === 'not_found'
            ? `<div class="email-info-banner"><strong>No verified email found</strong> (never guessed). Reach out via LinkedIn DM (Day 2), Apollo free web UI, or local site line.</div>`
            : '';
      const trace = (msg.history || [])
        .map(
          h => `<div class="trace-item">
            <strong>Round ${h.round} — Score ${h.check?.score}/10 (${h.check?.pass ? 'PASS' : 'FLAGGED'})</strong>
            ${h.round === msg.kept_round ? '<span class="tag tag-ok">SELECTED</span>' : ''}
            <div class="meta">Subject: ${esc(h.draft?.subject)}</div>
            ${h.check?.problems?.length ? `<div style="color:var(--err);margin-top:4px">Issues: ${esc(h.check.problems.join('; '))}</div>` : '<div style="color:var(--ok);margin-top:4px">Passed all checks.</div>'}
          </div>`
        )
        .join('');
      const liLen = (msg.linkedin_note || '').length;
      return `<div class="card">
        <div class="card-head">
          <div>
            <h3>${esc(c.name)} — ${esc(c.title)}</h3>
            <div class="meta"><strong>${esc(a.name)}</strong> · ${esc(c.email || 'email not found')} <span class="tag ${emailStatusCls}">${esc(c.email_status)}${c.email_confidence ? ` ${c.email_confidence}%` : ''}</span> · <span class="tag tag-accent">${esc(msg.language?.toUpperCase())} / Variant ${esc(msg.variant)}</span><span class="tag">Proof: ${esc(msg.proof_point_used || 'n/a')}</span></div>
          </div>
          <span class="tag ${passCls}">Critic ${msg.check?.score}/10 ${msg.check?.pass ? 'PASS' : 'NEEDS REVIEW'}</span>
        </div>
        ${domainWarning}

        <div class="email-shell">
          <div class="email-header-bar">
            <div class="email-subject">Subject: ${esc(msg.subject)}</div>
            <button class="btn-mini" data-copy="${esc(`Subject: ${msg.subject}\n\n${msg.body}`)}" data-label="Copy Email">Copy Email</button>
          </div>
          <div class="email-body-wrap email-body">
            ${formatParagraphs(msg.body)}
          </div>
          <div class="email-meta-strip">
            <div><strong>Signal used:</strong> ${esc(msg.signal)} — <a href="${esc(msg.signal_url)}" target="_blank" rel="noopener">Verify URL ↗</a></div>
            <div><strong>Why this works:</strong> ${esc(msg.hook)}</div>
          </div>
        </div>

        ${msg.linkedin_note ? `<div class="touch-box touch-linkedin">
          <div class="touch-title">
            <span class="touch-badge touch-badge-li">in · LinkedIn Connect (Day 2)</span>
            <div class="touch-actions">
              <span class="meta">${liLen}/280 chars</span>
              <button class="btn-mini" data-copy="${esc(msg.linkedin_note)}" data-label="Copy Note">Copy Note</button>
            </div>
          </div>
          <p>${esc(msg.linkedin_note)}</p>
        </div>` : ''}
        ${msg.follow_up_body ? `<div class="touch-box touch-followup">
          <div class="touch-title">
            <span class="touch-badge touch-badge-fu">Touch 2 Follow-Up (Day 5) — ${esc(msg.follow_up_subject || 'Same thread')}</span>
            <button class="btn-mini" data-copy="${esc(`Subject: ${msg.follow_up_subject || msg.subject}\n\n${msg.follow_up_body}`)}" data-label="Copy Follow-Up">Copy Follow-Up</button>
          </div>
          ${formatParagraphs(msg.follow_up_body)}
        </div>` : ''}

        <details class="critic-trace"><summary>Inspect Critic Trace (kept round ${msg.kept_round}/${msg.rounds_total})</summary>${trace}</details>
      </div>`;
    })
    .join('');

  root.innerHTML = controls + cards;
  root.querySelectorAll('[data-evacct]').forEach(b => (b.onclick = () => { state.emailAccountFilter = b.dataset.evacct; renderTab(); }));
  root.querySelectorAll('[data-evlang]').forEach(b => (b.onclick = () => { state.emailLangView = b.dataset.evlang; renderTab(); }));
  root.querySelectorAll('[data-evvar]').forEach(b => (b.onclick = () => { state.emailVarView = b.dataset.evvar; renderTab(); }));
  root.querySelectorAll('[data-copy]').forEach(b => (b.onclick = async () => {
    const orig = b.dataset.label || 'Copy';
    await navigator.clipboard.writeText(b.dataset.copy);
    b.textContent = 'Copied!';
    setTimeout(() => (b.textContent = orig), 1200);
  }));
}

function renderFailures(root, r) {
  const allFails = r?.failures || [];
  if (!allFails.length) {
    root.innerHTML = `<div class="card empty">No failures or walls logged in this run.</div>`;
    return;
  }

  const stageCounts = {};
  for (const f of allFails) {
    const st = f.stage || 'other';
    stageCounts[st] = (stageCounts[st] || 0) + 1;
  }
  const stages = Object.keys(stageCounts).sort();
  if (state.failureStageFilter !== 'all' && !stages.includes(state.failureStageFilter)) {
    state.failureStageFilter = 'all';
  }
  const fails =
    state.failureStageFilter === 'all'
      ? allFails
      : allFails.filter(f => (f.stage || 'other') === state.failureStageFilter);

  const stageStyle = st => {
    if (st === 'emails' || st === 'account_pipeline' || st === 'pipeline') return 'fail-err';
    if (st === 'enrichment' || st === 'contacts') return 'fail-warn';
    if (st === 'localization') return 'fail-info';
    if (st === 'research') return 'fail-cyan';
    return 'fail-warn';
  };
  const tagStyle = st => {
    if (st === 'emails' || st === 'account_pipeline' || st === 'pipeline') return 'tag-err';
    if (st === 'enrichment' || st === 'contacts') return 'tag-warn';
    if (st === 'localization') return 'tag-info';
    if (st === 'research') return 'tag-accent';
    return 'tag-warn';
  };

  const chips = [
    `<button class="btn-mini ${state.failureStageFilter === 'all' ? 'active' : ''}" data-fstage="all">All (${allFails.length})</button>`,
    ...stages.map(st => `<button class="btn-mini ${state.failureStageFilter === st ? 'active' : ''}" data-fstage="${esc(st)}">${esc(st)}: ${stageCounts[st]}</button>`),
  ].join('');

  root.innerHTML = `<div class="card">
    <div class="card-head">
      <div>
        <h3>Walls Hit, Gaps &amp; Recommended Fixes (${allFails.length})</h3>
        <p class="meta" style="margin:2px 0 0">Transparently tracks where automation stopped, flagged risk, or needs human review before sending.</p>
      </div>
    </div>
    <div class="filter-chip-row">${chips}</div>
    ${fails
      .map(
        f => `<div class="trace-item failure-card ${stageStyle(f.stage)}">
          <div class="failure-head"><span class="tag ${tagStyle(f.stage)}">${esc(f.stage)}</span><strong>${esc(f.entity)}</strong></div>
          <div style="margin-top:5px"><strong>Wall:</strong> ${esc(f.issue)}</div>
          <div class="meta" style="margin-top:3px"><strong>Fix:</strong> ${esc(f.fix)}</div>
        </div>`
      )
      .join('')}
  </div>`;

  root.querySelectorAll('[data-fstage]').forEach(b => (b.onclick = () => { state.failureStageFilter = b.dataset.fstage; renderTab(); }));
}

init();
