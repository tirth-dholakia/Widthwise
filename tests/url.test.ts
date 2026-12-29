import { describe, expect, it } from 'vitest';
import { normalizeUrl, parseUrlInput } from '../src/utils/url';

describe('normalizeUrl', () => {
  it('prepends https:// to bare hosts', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com/');
    expect(normalizeUrl('  example.com/path?q=1  ')).toBe('https://example.com/path?q=1');
    expect(normalizeUrl('EXAMPLE.com/Path')).toBe('https://example.com/Path');
  });

  it('keeps explicit http and https URLs', () => {
    expect(normalizeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(normalizeUrl('http://example.com/')).toBe('http://example.com/');
    expect(normalizeUrl('HTTP://EXAMPLE.COM')).toBe('http://example.com/');
  });

  it('uses http for localhost and loopback addresses', () => {
    expect(normalizeUrl('localhost')).toBe('http://localhost/');
    expect(normalizeUrl('localhost:3000')).toBe('http://localhost:3000/');
    expect(normalizeUrl('localhost:3000/app?id=1')).toBe('http://localhost:3000/app?id=1');
    expect(normalizeUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeUrl('0.0.0.0:9000')).toBe('http://0.0.0.0:9000/');
    expect(normalizeUrl('[::1]:5000/health')).toBe('http://[::1]:5000/health');
  });

  it('does not treat lookalike hosts as loopback', () => {
    expect(normalizeUrl('localhost.evil.com')).toBe('https://localhost.evil.com/');
    expect(normalizeUrl('127.0.0.1.example.com')).toBe('https://127.0.0.1.example.com/');
  });

  it('treats dotted host:port input as https', () => {
    expect(normalizeUrl('example.com:8080')).toBe('https://example.com:8080/');
    expect(normalizeUrl('example.com:8080/path')).toBe('https://example.com:8080/path');
  });

  it('blocks non-http(s) schemes', () => {
    const blocked = [
      'javascript:alert(1)',
      '  javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<h1>hi</h1>',
      'chrome://extensions',
      'edge://settings',
      'file:///C:/Windows/',
      'about:blank',
      'vbscript:MsgBox',
      'blob:https://example.com/uuid',
    ];
    for (const url of blocked) {
      expect(normalizeUrl(url)).toBeNull();
    }
  });

  it('rejects malformed or ambiguous input', () => {
    expect(normalizeUrl('')).toBeNull();
    expect(normalizeUrl('   ')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
    expect(normalizeUrl('https://')).toBeNull();
    expect(normalizeUrl('localhost:abc')).toBeNull();
  });
});

describe('parseUrlInput', () => {
  it('returns a normalized href on success', () => {
    expect(parseUrlInput('example.com')).toEqual({ ok: true, href: 'https://example.com/' });
  });

  it('explains empty input', () => {
    const result = parseUrlInput('   ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/enter a url/i);
  });

  it('explains blocked schemes', () => {
    const result = parseUrlInput('javascript:alert(1)');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/http/);
  });

  it('explains garbage input', () => {
    const result = parseUrlInput('::::');
    expect(result.ok).toBe(false);
  });
});
