/**
 * Pure builders for the per-tab session DNR rule that (a) unframes pages and
 * (b) optionally emulates a mobile user agent inside viewer tabs.
 * Kept free of browser APIs so the payload shapes are unit-testable.
 */

export interface RemoveHeaderDirective {
  header: string;
  operation: 'remove';
}

export interface SetHeaderDirective {
  header: string;
  operation: 'set';
  value: string;
}

export type RuleResourceType = 'sub_frame' | 'xmlhttprequest' | 'script' | 'stylesheet' | 'image';

export interface ViewerFrameRule {
  id: number;
  priority: number;
  condition: {
    tabIds: number[];
    resourceTypes: RuleResourceType[];
  };
  action: {
    type: 'modifyHeaders';
    requestHeaders?: SetHeaderDirective[];
    responseHeaders: RemoveHeaderDirective[];
  };
}

export const UNFRAME_HEADERS = [
  'x-frame-options',
  'frame-options',
  'content-security-policy',
] as const;

/** Realistic modern mobile Chrome user agent (Pixel / Android). */
export const MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Mobile client-hint + UA request headers set when mobileUa is enabled. */
export const MOBILE_REQUEST_HEADERS: SetHeaderDirective[] = [
  { header: 'User-Agent', operation: 'set', value: MOBILE_USER_AGENT },
  {
    header: 'Sec-CH-UA',
    operation: 'set',
    value: '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  },
  { header: 'Sec-CH-UA-Mobile', operation: 'set', value: '?1' },
  { header: 'Sec-CH-UA-Platform', operation: 'set', value: '"Android"' },
];

const UNFRAME_ONLY_RESOURCE_TYPES: RuleResourceType[] = ['sub_frame'];
const MOBILE_RESOURCE_TYPES: RuleResourceType[] = [
  'sub_frame',
  'xmlhttprequest',
  'script',
  'stylesheet',
  'image',
];

/**
 * Rule id mirrors the viewer tab id: exactly one session rule per open viewer
 * tab, trivially replaceable and removable on tabs.onRemoved.
 *
 * MV3 note: RuleCondition supports `tabIds` but NOT `frameIds`, so the mobile
 * UA applies to every eligible subresource request of the viewer tab. The
 * viewer page itself is a bundled extension document that issues no such
 * requests, so emulation only ever affects embedded site frames.
 */
export function buildViewerFrameRule(tabId: number, mobileUa = false): ViewerFrameRule {
  if (!Number.isInteger(tabId) || tabId <= 0) {
    throw new Error(`buildViewerFrameRule requires a positive integer tab id, received: ${tabId}`);
  }
  const action: ViewerFrameRule['action'] = {
    type: 'modifyHeaders',
    responseHeaders: UNFRAME_HEADERS.map((header) => ({ header, operation: 'remove' as const })),
  };
  if (mobileUa) {
    action.requestHeaders = MOBILE_REQUEST_HEADERS.map((directive) => ({ ...directive }));
  }
  return {
    id: tabId,
    priority: 1,
    condition: {
      tabIds: [tabId],
      resourceTypes: [...(mobileUa ? MOBILE_RESOURCE_TYPES : UNFRAME_ONLY_RESOURCE_TYPES)],
    },
    action,
  };
}
