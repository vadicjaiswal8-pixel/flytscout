/**
 * Timeout-safe JSON HTTP helper with AbortSignal propagation.
 */
export async function fetchJson(url, { method = 'GET', headers = {}, body = undefined, timeoutMs = 45000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason || new Error('Cancelled by user'));
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error('Cancelled by user');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
      err.status = res.status;
      err.body = text.slice(0, 500);
      throw err;
    }

    try {
      return { data: text ? JSON.parse(text) : {}, headers: res.headers };
    } catch {
      throw new Error(`Invalid JSON response from ${new URL(url).hostname}: ${text.slice(0, 120)}`);
    }
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
