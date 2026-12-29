import fs from 'node:fs';
import path from 'node:path';

let cachedEnv = null;
let loadedFrom = [];

function parseKeyValue(text) {
  const out = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const eq = line.indexOf('=');
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) out[key] = val;
  }
  return out;
}

/**
 * Loads configuration from process.env, .env, and (legacy fallback) keys.txt.
 * Values are re-read on refresh so users can update .env without restarting.
 */
export function loadEnv({ refresh = false, baseDir = process.cwd() } = {}) {
  if (cachedEnv && !refresh) return cachedEnv;

  const fileVars = {};
  loadedFrom = [];

  for (const file of ['.env', 'keys.txt']) {
    const p = path.join(baseDir, file);
    if (fs.existsSync(p)) {
      Object.assign(fileVars, parseKeyValue(fs.readFileSync(p, 'utf8')));
      loadedFrom.push(file);
    }
  }

  const pick = (...names) => {
    for (const n of names) {
      if (process.env[n]?.trim()) return process.env[n].trim();
      if (fileVars[n]?.trim()) return fileVars[n].trim();
    }
    return '';
  };

  cachedEnv = {
    TAVILY_API_KEY: pick('TAVILY_API_KEY', 'TAVILY_KEY'),
    GEMINI_API_KEY: pick('GEMINI_API_KEY', 'GEMINI_KEY'),
    GEMINI_MODEL: pick('GEMINI_MODEL') || '',
    GROQ_API_KEY: pick('GROQ_API_KEY', 'GROQ_KEY'),
    GROQ_MODEL: pick('GROQ_MODEL'),
    HUNTER_API_KEY: pick('HUNTER_API_KEY', 'HUNTER_KEY'),
    APOLLO_API_KEY: pick('APOLLO_API_KEY', 'APOLLO_KEY'),
    APOLLO_REVEAL_EMAILS: (pick('APOLLO_REVEAL_EMAILS') || 'true').toLowerCase() !== 'false',
    PORT: Number(pick('PORT') || 3000),
    HOST: pick('HOST') || '127.0.0.1',
    usingLegacyKeysFile: loadedFrom.includes('keys.txt') && !loadedFrom.includes('.env'),
    loadedFrom: [...loadedFrom],
  };

  return cachedEnv;
}

/**
 * Returns ONLY boolean configuration status — never exposes secret values.
 */
export function getKeyStatus(baseDir = process.cwd()) {
  const e = loadEnv({ refresh: true, baseDir });
  return {
    tavily: Boolean(e.TAVILY_API_KEY),
    gemini: Boolean(e.GEMINI_API_KEY),
    groq: Boolean(e.GROQ_API_KEY),
    hunter: Boolean(e.HUNTER_API_KEY),
    apollo: Boolean(e.APOLLO_API_KEY),
    apolloRevealEmails: e.APOLLO_REVEAL_EMAILS,
    geminiModel: e.GEMINI_MODEL,
    groqModel: e.GROQ_MODEL || 'auto-select',
    usingLegacyKeysFile: e.usingLegacyKeysFile,
    sources: e.loadedFrom,
  };
}
