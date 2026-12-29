/** Message contract between the viewer page and the background service worker. */

export const ENSURE_VIEWER_RULES = 'ENSURE_VIEWER_RULES' as const;
export const CAPTURE_VISIBLE_TAB = 'CAPTURE_VISIBLE_TAB' as const;

export interface EnsureViewerRulesMessage {
  type: typeof ENSURE_VIEWER_RULES;
  /** Include mobile UA request-header modifications in the tab's session rule. */
  mobileUa: boolean;
}

export interface CaptureVisibleTabMessage {
  type: typeof CAPTURE_VISIBLE_TAB;
}

export interface ViewerMessageResponse {
  ok: boolean;
  error?: string;
}

export type CaptureVisibleTabResponse =
  | { ok: true; dataUrl: string }
  | { ok: false; error: string };

export function isEnsureViewerRulesMessage(value: unknown): value is EnsureViewerRulesMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.type === ENSURE_VIEWER_RULES && typeof message.mobileUa === 'boolean';
}

export function isCaptureVisibleTabMessage(value: unknown): value is CaptureVisibleTabMessage {
  if (typeof value !== 'object' || value === null) return false;
  return (value as Record<string, unknown>).type === CAPTURE_VISIBLE_TAB;
}
