import { describe, expect, it } from 'vitest';
import { buildViewerFrameRule, MOBILE_USER_AGENT, UNFRAME_HEADERS } from '../src/rules/dnr';

describe('buildViewerFrameRule — mobileUa: false (Phase 1 behavior)', () => {
  it('scopes a modifyHeaders rule to the viewer tab subframes only', () => {
    const rule = buildViewerFrameRule(42);
    expect(rule.id).toBe(42);
    expect(rule.priority).toBe(1);
    expect(rule.condition).toEqual({ tabIds: [42], resourceTypes: ['sub_frame'] });
    expect(rule.action.type).toBe('modifyHeaders');
    expect(rule.action.requestHeaders).toBeUndefined();
  });

  it('strips every framing header with the remove operation', () => {
    const rule = buildViewerFrameRule(7);
    const headers = rule.action.responseHeaders;
    expect(headers.map((header) => header.header)).toEqual([...UNFRAME_HEADERS]);
    expect(headers.map((header) => header.header)).toEqual(
      expect.arrayContaining(['x-frame-options', 'frame-options', 'content-security-policy']),
    );
    expect(headers.every((header) => header.operation === 'remove')).toBe(true);
  });

  it('mirrors the tab id in the rule id so rules can be replaced per tab', () => {
    expect(buildViewerFrameRule(1234).id).toBe(1234);
  });

  it('rejects invalid tab ids', () => {
    expect(() => buildViewerFrameRule(0)).toThrow();
    expect(() => buildViewerFrameRule(-1)).toThrow();
    expect(() => buildViewerFrameRule(1.5)).toThrow();
    expect(() => buildViewerFrameRule(Number.NaN)).toThrow();
  });
});

describe('buildViewerFrameRule — mobileUa: true', () => {
  it('broadens resource types to documents and subresources', () => {
    const rule = buildViewerFrameRule(9, true);
    expect(rule.condition.tabIds).toEqual([9]);
    expect(rule.condition.resourceTypes).toEqual([
      'sub_frame',
      'xmlhttprequest',
      'script',
      'stylesheet',
      'image',
    ]);
  });

  it('sets a realistic mobile UA and matching client hints', () => {
    const rule = buildViewerFrameRule(9, true);
    const requestHeaders = rule.action.requestHeaders ?? [];

    const userAgent = requestHeaders.find((header) => header.header === 'User-Agent');
    expect(userAgent?.operation).toBe('set');
    expect(userAgent?.value).toBe(MOBILE_USER_AGENT);
    expect(userAgent?.value).toContain('Android');
    expect(userAgent?.value).toContain('Mobile Safari');

    expect(requestHeaders.find((header) => header.header === 'Sec-CH-UA-Mobile')?.value).toBe('?1');
    expect(requestHeaders.find((header) => header.header === 'Sec-CH-UA-Platform')?.value).toBe('"Android"');
    expect(requestHeaders.find((header) => header.header === 'Sec-CH-UA')).toBeDefined();
  });

  it('keeps the response-header removals alongside the UA overrides', () => {
    const rule = buildViewerFrameRule(9, true);
    expect(rule.action.responseHeaders.map((header) => header.header)).toEqual([...UNFRAME_HEADERS]);
    expect(rule.action.responseHeaders.every((header) => header.operation === 'remove')).toBe(true);
  });
});
