/**
 * URL validation + normalization for the address bar and the background hand-off.
 * Pure string in / string out — unit-testable without a browser.
 */

const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const LOCAL_AUTHORITY_RE = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(:\d+)?([/?#].*)?$/i;
const HOST_PORT_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):(\d+([/?#].*)?)$/;

/**
 * Normalize arbitrary address-bar input into an absolute http(s) URL.
 * Returns null for anything that must not be previewed in a frame
 * (javascript:, data:, chrome://, garbage, …).
 */
export function normalizeUrl(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;

  let candidate: string;
  const schemeMatch = SCHEME_RE.exec(input);
  if (LOCAL_AUTHORITY_RE.test(input)) {
    // "localhost:3000" parses as scheme "localhost" in URL — rescue loopback hosts.
    candidate = `http://${input}`;
  } else if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase();
    if (scheme === 'http' || scheme === 'https') {
      candidate = input;
    } else if (scheme.includes('.') && HOST_PORT_RE.test(input)) {
      // "example.com:8080" — treat as host:port.
      candidate = `https://${input}`;
    } else {
      // javascript:, data:, chrome:, file:, about:, blob:, … are never previewable.
      return null;
    }
  } else {
    candidate = `https://${input}`;
  }

  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

export type UrlParseResult = { ok: true; href: string } | { ok: false; message: string };

const BLOCKED_SCHEME_RE =
  /^(javascript|data|vbscript|blob|file|about|chrome|edge|brave|opera|firefox|view-source):/i;

/** normalizeUrl + a human-readable explanation for the address bar UI. */
export function parseUrlInput(raw: string): UrlParseResult {
  const href = normalizeUrl(raw);
  if (href) return { ok: true, href };
  const input = raw.trim();
  if (!input) return { ok: false, message: 'Enter a URL to preview.' };
  if (BLOCKED_SCHEME_RE.test(input)) {
    return { ok: false, message: 'Only http: and https: pages can be previewed in frames.' };
  }
  return { ok: false, message: 'Not a valid URL. Try something like example.com.' };
}
