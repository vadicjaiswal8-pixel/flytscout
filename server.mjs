import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BRIEF, DEFAULT_PROOF_POINTS, ICP_WEIGHTS } from './src/config.mjs';
import { getKeyStatus, loadEnv } from './src/env.mjs';
import { buildExportBundle } from './src/exporter.mjs';
import { createPipelineRunner, listSavedRuns, loadSavedRun } from './src/pipeline.mjs';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const EXPORT_FILES = new Set([
  'accounts.csv',
  'contacts.csv',
  'research.md',
  'emails.md',
  'failures.md',
  'results.json',
  'audit.json',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const env = loadEnv({ baseDir: ROOT_DIR });
const runner = createPipelineRunner(ROOT_DIR);

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBodyJson(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request payload too large (max 5 MB)'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, reqPath) {
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const full = path.resolve(PUBLIC_DIR, rel);
  if (!full.startsWith(PUBLIC_DIR + path.sep) && full !== path.join(PUBLIC_DIR, 'index.html')) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = path.extname(full);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // Config & secret-free key readiness
    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, {
        defaultBrief: DEFAULT_BRIEF,
        proofPoints: DEFAULT_PROOF_POINTS,
        icpWeights: ICP_WEIGHTS,
        keys: getKeyStatus(ROOT_DIR),
      });
    }

    // Live pipeline status
    if (req.method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, runner.getStatus());
    }

    // Start a run
    if (req.method === 'POST' && pathname === '/api/run') {
      const body = await readBodyJson(req);
      const keys = getKeyStatus(ROOT_DIR);
      if (!keys.tavily) {
        return sendJson(res, 400, { error: 'TAVILY_API_KEY is missing. Add it to .env (free key at tavily.com).' });
      }
      if (!keys.gemini && !keys.groq) {
        return sendJson(res, 400, { error: 'Add GEMINI_API_KEY and/or GROQ_API_KEY to .env.' });
      }
      if (!String(body.vertical || '').trim() || !String(body.reference || '').trim()) {
        return sendJson(res, 400, { error: 'Target vertical and reference company are required.' });
      }
      const mode = ['en', 'es', 'both'].includes(body.languageMode) ? body.languageMode : 'both';
      const brief = {
        ...DEFAULT_BRIEF,
        ...body,
        languageMode: mode,
        count: Math.max(1, Math.min(Number(body.count) || 6, 15)),
        maxContactsPerAccount: Math.max(1, Math.min(Number(body.maxContactsPerAccount) || 3, 5)),
        generateVariants: Boolean(body.generateVariants),
        generateSequence: Boolean(body.generateSequence),
      };
      const started = runner.start(brief);
      if (!started.started) return sendJson(res, 409, { error: started.error });
      return sendJson(res, 202, started);
    }

    // Cancel running job
    if (req.method === 'POST' && pathname === '/api/stop') {
      const stopped = runner.stop();
      return sendJson(res, 200, { stopped });
    }

    // Saved run history
    if (req.method === 'GET' && pathname === '/api/runs') {
      return sendJson(res, 200, { runs: listSavedRuns(ROOT_DIR) });
    }

    if (req.method === 'GET' && pathname.startsWith('/api/runs/')) {
      const runId = decodeURIComponent(pathname.slice('/api/runs/'.length));
      const run = loadSavedRun(runId, ROOT_DIR);
      if (!run) return sendJson(res, 404, { error: 'Run not found' });
      return sendJson(res, 200, run);
    }

    // Download export artifacts (latest or specific ?runId=...)
    if (req.method === 'GET' && pathname.startsWith('/api/export/')) {
      const file = path.basename(pathname.slice('/api/export/'.length));
      if (!EXPORT_FILES.has(file)) return sendJson(res, 404, { error: 'Unknown export file' });

      const runId = parsedUrl.searchParams.get('runId');
      let content = null;
      if (runId) {
        const saved = loadSavedRun(runId, ROOT_DIR);
        if (!saved) return sendJson(res, 404, { error: 'Run not found' });
        content = buildExportBundle(saved)[file];
      } else {
        const p = path.join(ROOT_DIR, 'output', file);
        if (fs.existsSync(p)) content = fs.readFileSync(p, 'utf8');
        else if (runner.getStatus().result) content = buildExportBundle(runner.getStatus().result)[file];
      }

      if (content === null || content === undefined) return sendJson(res, 404, { error: 'No export available yet' });
      const ext = path.extname(file);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${file}"`,
      });
      return res.end(content);
    }

    // Built-in strategy markdown view
    if (req.method === 'GET' && pathname === '/api/strategy') {
      const p = path.join(ROOT_DIR, 'docs', 'CAMPAIGN_STRATEGY.md');
      if (!fs.existsSync(p)) return sendJson(res, 404, { error: 'Strategy doc not found' });
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8' });
      return fs.createReadStream(p).pipe(res);
    }

    // Static assets
    if (req.method === 'GET') {
      return serveStatic(res, pathname);
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    return sendJson(res, err.status || 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(env.PORT, env.HOST, () => {
  const status = getKeyStatus(ROOT_DIR);
  console.log(`\nFlytBase Outbound Agent v2 running at http://${env.HOST}:${env.PORT}`);
  console.log(
    `Keys: Tavily=${status.tavily ? 'OK' : 'MISSING'} | Gemini=${status.gemini ? 'OK' : '-'} | Groq=${status.groq ? 'OK' : '-'} | Apollo=${status.apollo ? 'OK' : '-'} | Hunter=${status.hunter ? 'OK' : '-'}`
  );
  if (status.usingLegacyKeysFile) {
    console.warn('WARNING: Reading legacy keys.txt. Rotate keys and migrate to .env before submitting!');
  }
});
