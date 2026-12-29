import { defineBackground } from '#imports';
import { buildViewerFrameRule } from '../src/rules/dnr';
import { isCaptureVisibleTabMessage, isEnsureViewerRulesMessage } from '../src/types/messages';
import { parseUrlInput } from '../src/utils/url';

const VIEWER_PAGE_PATH = '/viewer.html';

export default defineBackground(() => {
  const viewerPageUrl = browser.runtime.getURL(VIEWER_PAGE_PATH);

  /** (Re)registers the viewer tab's session rule: unframe + optional mobile UA. */
  function ensureViewerRules(tabId: number, mobileUa: boolean): Promise<void> {
    return browser.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [tabId],
      addRules: [buildViewerFrameRule(tabId, mobileUa)],
    });
  }

  function dropViewerRules(tabId: number): void {
    browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch((error: unknown) => {
      console.warn(`[Resporeview] failed to clean up rules for tab ${tabId}:`, error);
    });
  }

  /** captureVisibleTab shoots whichever tab is in front, so make sure it is the viewer. */
  async function assertViewerInFront(tabId: number): Promise<void> {
    const tab = await browser.tabs.get(tabId);
    if (!tab.active) throw new Error('Keep the Resporeview tab in front while capturing.');
  }

  /** Checked before AND after: the user may switch tabs while the capture runs. */
  async function captureViewerTab(tabId: number, windowId: number): Promise<string> {
    await assertViewerInFront(tabId);
    const dataUrl = await browser.tabs.captureVisibleTab(windowId, { format: 'png' });
    await assertViewerInFront(tabId);
    return dataUrl;
  }

  browser.action.onClicked.addListener((clickedTab) => {
    void (async () => {
      // Restricted pages (chrome://, edge://, …) fall back to the empty viewer state.
      const initial = clickedTab.url ? parseUrlInput(clickedTab.url) : null;
      const target = new URL(viewerPageUrl);
      if (initial?.ok) target.searchParams.set('url', initial.href);

      const viewerTab = await browser.tabs.create({ url: target.toString() });
      if (typeof viewerTab.id !== 'number') return;
      try {
        // Desktop rules initially; the viewer re-confirms with its persisted
        // mobileUa setting on mount via ENSURE_VIEWER_RULES.
        await ensureViewerRules(viewerTab.id, false);
      } catch (error) {
        console.warn('[Resporeview] failed to register viewer frame rules:', error);
      }
    })();
  });

  // Session rules are per-tab; drop the rule when its viewer tab closes, or when
  // the tab browses elsewhere: other sites must keep their CSP and framing headers.
  browser.tabs.onRemoved.addListener(dropViewerRules);
  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url && !changeInfo.url.startsWith(viewerPageUrl)) dropViewerRules(tabId);
  });

  // Both messages are only accepted from our own viewer page running in a real tab.
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const fromViewerTab =
      sender.id === browser.runtime.id &&
      (sender.url ?? '').startsWith(viewerPageUrl) &&
      typeof sender.tab?.id === 'number';

    // The viewer re-confirms its rule (with mobileUa) on mount/reload before
    // pointing iframes at page URLs.
    if (isEnsureViewerRulesMessage(message)) {
      const tabId = sender.tab?.id;
      if (!fromViewerTab || typeof tabId !== 'number') {
        sendResponse({ ok: false, error: 'ENSURE_VIEWER_RULES is only accepted from a viewer tab.' });
        return;
      }
      ensureViewerRules(tabId, message.mobileUa).then(
        () => sendResponse({ ok: true }),
        (error: unknown) => sendResponse({ ok: false, error: String(error) }),
      );
      return true;
    }

    // Screenshot capture: captureVisibleTab works with the existing <all_urls>
    // host permission — no extra permissions, no chrome.debugger.
    if (isCaptureVisibleTabMessage(message)) {
      const tabId = sender.tab?.id;
      const windowId = sender.tab?.windowId;
      if (!fromViewerTab || typeof tabId !== 'number' || typeof windowId !== 'number') {
        sendResponse({ ok: false, error: 'CAPTURE_VISIBLE_TAB is only accepted from a viewer tab.' });
        return;
      }
      captureViewerTab(tabId, windowId).then(
        (dataUrl) => sendResponse({ ok: true, dataUrl }),
        (error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
      );
      return true;
    }
  });
});
