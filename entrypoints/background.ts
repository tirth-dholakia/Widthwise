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

  // Session rules are per-tab; drop the rule when its viewer tab closes.
  browser.tabs.onRemoved.addListener((closedTabId) => {
    browser.declarativeNetRequest.updateSessionRules({ removeRuleIds: [closedTabId] }).catch(
      (error: unknown) => {
        console.warn(`[Resporeview] failed to clean up rules for tab ${closedTabId}:`, error);
      },
    );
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
      const windowId = sender.tab?.windowId;
      if (!fromViewerTab || typeof windowId !== 'number') {
        sendResponse({ ok: false, error: 'CAPTURE_VISIBLE_TAB is only accepted from a viewer tab.' });
        return;
      }
      browser.tabs.captureVisibleTab(windowId, { format: 'png' }).then(
        (dataUrl: string) => sendResponse({ ok: true, dataUrl }),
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
