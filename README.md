# Widthwise

See any webpage at **mobile, tablet and desktop sizes side by side** in one Chrome tab, and find what breaks.

![Widthwise showing one page on three devices. The table that is too wide for the phone is outlined in red, and the bar on top says the page scrolls sideways from 320 to 679px](docs/screenshot.png)

- **Scroll or click once:** every device follows.
- **Find sideways scrolling:** the elements that cause it are outlined and listed.
- **Jump to breakpoints:** the page's own breakpoints are listed; one click shows the layout just before or after each.
- **Sweep every width:** find the exact ranges where the page breaks, such as 611–742px, and what causes it.
- **Check for phone problems:** a missing viewport tag, blocked zoom, tiny tap targets and more, which a desktop preview hides.
- **Capture:** save or copy a PNG of one device, its full page, or the whole canvas.
- **Your own sizes:** add, rotate, resize, import and export devices.

## Install

Widthwise is not in the Chrome Web Store, so you load it into Chrome yourself.

1. Download `widthwise-<version>-chrome.zip` from the [latest release](https://github.com/tirth-dholakia/Widthwise/releases/latest) and unzip it into a folder you will keep. Chrome loads Widthwise from there each time it starts.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.
4. Open any page and click the Widthwise icon. Press `?` for keyboard shortcuts.

**To update,** replace the files in that folder with the new version, then click the reload icon on the Widthwise card in `chrome://extensions`.

**Good to know:** to show sites that refuse to be embedded, Widthwise removes their framing and content security headers, only for pages inside its own tab. Use it for testing, not for everyday browsing. Your data stays in your browser: see the [privacy policy](PRIVACY.md).

### Build it yourself

You need [Node.js](https://nodejs.org).

```bash
git clone https://github.com/tirth-dholakia/Widthwise.git
cd Widthwise
npm install
npm run build
```

Then follow steps 2 to 4, selecting the `.output/chrome-mv3` folder.

## Features

### Core viewer
- **Toolbar click → viewer tab.** The active page's URL is passed to `viewer.html` (restricted `chrome://` / `edge://` pages fall back to an empty state).
- **Frame-unblocking DNR rules.** A session-scoped `declarativeNetRequest` rule (id = viewer tab id) removes `x-frame-options`, `frame-options`, and `content-security-policy` from `sub_frame` requests **only inside viewer tabs**, and is removed when the tab closes or browses to another site. The viewer re-confirms its rule via an `ENSURE_VIEWER_RULES` message before pointing any iframe at a page.
- **True media-query scaling.** Each `<iframe>` renders at the exact device `width × height` inside a clipping box of `(width × zoom) × (height × zoom)` with `transform: scale(zoom)` — so `@media` queries and `matchMedia()` always evaluate against the true device width.
- **Frame-buster protection.** iframes use `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"` — `allow-top-navigation` is intentionally omitted.
- **Address bar** with auto-normalization (prepends `https://`, uses `http://` for localhost/loopback, rejects `javascript:` / `data:` / `chrome://` / non-http(s) schemes) and Enter-to-load.
- **Device cards** with editable name + `W × H`, rotate, per-frame reload, remove, and an Add Device modal with quick-picks. Defaults: Mobile 390×844, Tablet 768×1024, Desktop 1440×900. Each card header shows a device-category badge (smartphone / tablet / desktop).
- **Zoom** 25%–100% slider plus `100%` and `Fit` resets; **Row / Wrap** layouts; **light/dark** dot-grid canvas. All persisted in `chrome.storage.local`.

### Phase 2 — sync engine
- **Synchronized scrolling.** A per-frame content script (`entrypoints/frame-sync.content.ts`, `all_frames`, `document_idle`) broadcasts normalized scroll ratios (`scrollY / maxScrollY`) to the viewer over `window.postMessage`; the viewer applies them to every other frame. Ratios (not pixels) keep mobile and desktop viewports proportionally aligned. Programmatic scrolls are echo-suppressed (100 ms guard armed *before* `scrollTo`) so there are no feedback loops.
- **Synchronized navigation.** Link clicks the page did not cancel (ignoring modified clicks, `download`, non-http(s) schemes, non-`_self` targets), SPA route changes (observed through the Navigation API, with `popstate` / `hashchange` as fallback), and bfcache restores report the new URL; the viewer updates the URL bar and navigates all *other* frames without reloading the originating one. User navigations always sync. Redirects of a load the viewer started are left to each frame, and other page-driven navigations are limited to 3 syncs per 10 s, so sites that redirect by width cannot make the frames reload each other forever.
- **Mobile UA emulation (MV3-safe hybrid).**
  - *Layer A:* the tab-scoped session DNR rule optionally sets `User-Agent` (Pixel / Android Chrome), `Sec-CH-UA`, `Sec-CH-UA-Mobile: ?1`, and `Sec-CH-UA-Platform: "Android"` across `sub_frame`, `xmlhttprequest`, `script`, `stylesheet`, and `image` requests. (`RuleCondition` supports `tabIds`, not `frameIds` — no `chrome.debugger`, no debugging infobar.) Only request headers change: page scripts that read `navigator.userAgent` still see the desktop browser.
  - *Layer B:* devices carry a `category: 'mobile' | 'tablet' | 'desktop'`; Phase 1 stored devices migrate automatically with an inferred category.
- **Top-bar toggles** for Sync Scroll (default on), Sync Nav (default on), and Mobile UA (default off) with `aria-pressed` state; toggling sync flags broadcasts `WIDTHWISE_CONFIG` to mounted frames **without reloading them**; toggling Mobile UA updates the session rule (awaited) and then reloads the frames.

### Phase 3 — PNG screenshot capture
- **Per-device capture** (`photo_camera` button on every card header): scrolls the device's iframe clip container into view, waits two rAF ticks, captures the visible tab via the background worker, crops exactly the rendered webpage viewport (card chrome excluded), and downloads `widthwise-<host>-<device>-<W>x<H>-<timestamp>.png`.
- **Full-canvas capture** (`photo_camera` button in the topbar): plans ordered scroll stops over the scrollable canvas (`planCanvasTiles`), scrolls tile by tile, composites every visible crop at its content offset on an offscreen canvas at DPR scale, restores the original scroll position (even on failure), and downloads `widthwise-<host>-canvas-<timestamp>.png`.
- **MV3-safe pixels only.** Cross-origin frames are captured with `browser.tabs.captureVisibleTab` from the background worker (sender-validated, `format: 'png'`) — no html2canvas/foreignObject, no `chrome.debugger`. Works with the existing `<all_urls>` host permission; downloads go through `canvas.toBlob('image/png')` + `<a download>` (no `downloads` permission).
- **Quota-safe.** Chrome allows 2 captures/second, so multi-tile captures space calls ≥550 ms apart — a stitch is never rejected mid-way.
- **HiDPI-accurate.** All crop rectangles are multiplied by `devicePixelRatio`, rounded, and clamped to the captured bitmap's real dimensions; the stitched canvas is built at DPR scale so output stays sharp.
- **Feedback & safety.** Re-entrancy lock (one capture at a time), capture buttons disabled while running, and a flat bottom-right toast showing progress (`Capturing tile 2 of 4…`), warnings (canvas beyond the 25-tile cap → partial capture), errors, and the saved filename. The toast is hidden during each actual capture so it never bakes into the PNG.
- **Pure logic** in `src/utils/screenshot.ts`: `computeCropRect` (viewport intersection + DPR + clamping), `planCanvasTiles` (row-major stops, edge-aligned final tiles, 25-tile cap), `buildScreenshotFilename` (filesystem-safe slugs).

### Phase 4 — clipboard, presets JSON, keyboard shortcuts
- **Copy screenshot to clipboard.** Both capture flows accept an output mode (`'download' | 'clipboard'`); clipboard mode writes the final PNG via `navigator.clipboard.write([new ClipboardItem({'image/png': blob})])` — no `clipboardWrite` permission needed in focused `chrome-extension://` pages. Failures (lost focus, denied access) surface as a clear toast that points at the download action — never silent.
  - Per-device: a `content_copy` button next to the camera on every card header.
  - Full canvas: **Shift+Click** the topbar camera (tooltip documents both actions) or **Shift+C**.
  - Confirmation toasts: `Copied <device> PNG to clipboard` / `Copied canvas PNG to clipboard`.
- **Device preset JSON import/export** (`src/utils/presets.ts` + `src/ui/presets-dialog.ts`).
  - Versioned envelope: `{ schema: 'widthwise.presets', version: 1, exportedAt: ISO-8601, devices: [{ name, width, height, category }] }`; export downloads `widthwise-presets-<timestamp>.json`.
  - Files exported under the project's old name (`resporeview.presets`) still import.
  - Strict import validation: exact types, whole pixels within 100–4096, known categories, ≤100 devices — the whole file is rejected with a specific message (including the offending device index) if anything is malformed.
  - The dialog offers file picking, a validation status line, and **Merge** (append non-duplicates; duplicates = same name case-insensitively + exact size) or **Replace** (overwrite the device list), both persisted and reflected live in the canvas.
- **Keyboard shortcuts** (`src/utils/shortcuts.ts`): **Shift+S** canvas capture (download), **Shift+C** canvas to clipboard, **R** reload all, **F** fit zoom, **0** reset zoom, **L** row/wrap, **T** theme, **U** mobile UA, **S** sync scroll, **N** sync nav, **O** overflow finder, **B** breakpoints, **W** width sweep, **M** mobile checks, **A** add device, **P** presets, **?** cheat sheet. Matching is pure and guarded: ignored while typing in inputs/textareas/selects/contenteditable, and when Ctrl/Alt/Meta is held (browser shortcuts win); plain shortcuts refuse Shift. A compact cheat-sheet dialog (`?` or the `keyboard` topbar button) lists everything; shortcuts are disabled while a capture runs or a dialog is open.
- **Bundled icons.** Google Material Symbols Sharp SVGs are generated into `src/ui/icons.gen.ts` — no external font/CDN requests (MV3 compliant). All DOM is built with `createElement`/`textContent`; user-supplied URLs and names never touch `innerHTML`.

### Overflow finder
- **Find what makes a page scroll sideways.** Toggle it in the top bar or press **O**. Each device outlines the elements that reach past its viewport and lists them under the card header with how far they stick out; click one to scroll to it. Results update as the page or device size changes.
- **Only real causes.** Fixed elements and anything cut off or scrolled inside its own container are ignored, and content that just fills an overflowing parent is not listed separately. Pages that hide sideways overflow (`overflow-x: hidden`) count as clean, because they cannot scroll.
- **Device-aware scrollbars.** Phones and tablets draw scrollbars over the page, so `100vw` elements are only reported on desktop devices.
- **Limits.** Overflow from `::before` / `::after`, margins or shadow DOM is measured, but shown as "Cause not found". Outlines are part of the page view, so they appear in screenshots.

### Breakpoints
- **Reads the page's own breakpoints.** Toggle the bar with the ruler button or **B**. It lists every width where the page's `@media` rules change the layout, as a pair: the last pixel before the change and the first one after. Click either to resize the chosen device.
- **Jumps are temporary.** **Reset width** brings the saved size back, and jumps are never written to your saved or exported devices.
- **Understands** `min-width` / `max-width`, range syntax (`width >= 48rem`), nested CSS, `@import`, and stylesheets on other sites such as CDNs. Those are fetched by the viewer without cookies; a public page can never make it request addresses on your local network.
- **Limits.** Breakpoints set in JavaScript, container queries, `calc()` widths and `@import`s inside a stylesheet from another site are not found.

### Width sweep
- **Finds where a page scrolls sideways.** **Sweep widths** in the breakpoint bar, or **W**, resizes the chosen device from 320 to 1440px and lists the exact ranges with overflow, each with the element that sticks out furthest. Click a range to see its worst width with the overflow finder on. The device then returns to its own size.
- **How it samples.** Every 10px, both sides of every known breakpoint, then pixel by pixel towards each edge. Overflow narrower than 10px that does not start at a breakpoint can be missed.
- **Scrollbars follow the device.** Sweeping a desktop device also reports `100vw` elements, which are wider than the page once a scrollbar takes space; phones and tablets do not.
- It stops if the page reloads itself, and screenshots wait until it is done.

### Mobile checks
Toggle them in the top bar or press **M**. Each phone and tablet lists what it found; click an element to scroll to it. Desktop devices are not checked.

| Check | Why |
| --- | --- |
| Viewport tag missing or fixed width | Phones then show a shrunken desktop page. The preview cannot show this itself, because frames ignore the tag. |
| Zoom blocked, or limited below 200% | People who need larger text cannot zoom in (WCAG 1.4.4). |
| Tap targets under 24×24px | Hard to hit (WCAG 2.5.8). As in the standard, small targets with enough space around them, links inside sentences and untouched browser checkboxes pass. |
| Fields with text under 16px | iPhones zoom in when they are tapped. Checked on phones only. |
| Text under 12px | A rule of thumb, so it counts as a hint. |

- **Sites that serve phones a different page** may only be judged correctly with mobile user agent emulation (**U**) on.
- **Limits.** Shadow DOM and content inside embedded frames are not checked. Outlines appear in normal screenshots, but not in full-page ones.

### Full-page screenshots
- **The page button on each device** saves everything from top to bottom at 100% zoom, whatever the window size or zoom level; **Shift+Click** copies it instead. **Esc** stops.
- The page fills the window while it is photographed. It is first scrolled through once, so lazy images load.
- **No repeated headers.** Sticky elements stay where they belong in the page. Fixed ones appear once: at the top if they sit in the upper half of the screen, otherwise at the bottom. Outlines are left out.
- **Limits.** Images end at 16,384 pixels, so very long pages are cut off with a warning. Pages that scroll inside an element instead of the window are captured as one screen.

## Development

Manifest V3 extension built with [WXT](https://wxt.dev), vanilla TypeScript (strict) and Tailwind CSS v4.

```bash
npm install        # install deps + wxt prepare (type generation)
npm run dev        # dev mode with HMR
npm run build      # production build → .output/chrome-mv3
npm run zip        # packaged build → .output/widthwise-<version>-chrome.zip
npm run test       # Vitest unit tests (pure logic)
npm run compile    # wxt prepare + tsc --noEmit
```

GitHub tests and builds every push. **To release,** raise `version` in `package.json`, commit it, then push an annotated tag such as `v0.2.0`. Its message becomes the release notes, and the zip is attached automatically.

## Structure

| Path | Purpose |
| --- | --- |
| `entrypoints/background.ts` | Action click → viewer tab; session DNR rules (unframe + mobile UA); `ENSURE_VIEWER_RULES` handler; cleanup on `tabs.onRemoved` |
| `entrypoints/frame-sync.content.ts` | Cross-frame sync engine: scroll/nav reporting + apply/config handling over `postMessage` (exits in top-level windows) |
| `entrypoints/viewer/` | Workspace page (`index.html`, `main.ts`, `style.css`) |
| `src/types/` | Shared `DevicePreset` / `DeviceCategory` / `ViewerSettings` / message contracts |
| `src/utils/url.ts` | URL validation & normalization (pure) |
| `src/utils/scaling.ts` | Zoom clamp, clip-box math, rotation, fit-to-width (pure) |
| `src/utils/sync.ts` | Scroll ratio math, echo suppression, nav dedupe, message type guards (pure) |
| `src/utils/overflow.ts` | Overflow measurements, labels, summaries, result validation (pure) |
| `src/utils/breakpoints.ts` | Media query parsing, breakpoint collection and merging, fetch policy (pure) |
| `src/utils/mobile-checks.ts` | Mobile check rules: viewport tag, tap target spacing, report validation (pure) |
| `src/utils/sweep.ts` | Width sweep: sampling, edge search, overflow ranges (pure) |
| `src/frame/page-capture.ts` | Full-page screenshots inside device frames: lazy loading, scrolling, floating elements |
| `src/frame/breakpoint-scanner.ts` | Reads stylesheets inside device frames, rescans when they change |
| `src/frame/page-marker.ts` | Shared by both finders below: outlines, rescans, reporting |
| `src/frame/overflow-finder.ts` | Overflow finder inside device frames |
| `src/frame/mobile-checker.ts` | Mobile checks inside phone and tablet frames |
| `src/utils/screenshot.ts` | Crop rect math, canvas tile planning, screenshot filenames (pure) |
| `src/utils/presets.ts` | Preset export envelope, strict import validation, merge logic (pure) |
| `src/utils/shortcuts.ts` | Keyboard shortcut table, input-focus guards, matcher (pure) |
| `src/utils/device.ts` | Device ids/clamps/categories/migration + form parsing (pure) |
| `src/utils/settings.ts` | Settings normalization & Phase 1 → Phase 2 migration (pure) |
| `src/rules/dnr.ts` | DNR session-rule builders: unframe + mobile UA headers (pure) |
| `src/storage/devices.ts` | `chrome.storage.local` persistence via `@wxt-dev/storage` |
| `src/ui/` | Topbar (sync toggles, capture/copy, presets, help), device card (badge, screenshot + copy buttons, frame bridge), capture engine, toasts, presets & help dialogs, add-device dialog, icons (DOM-API only) |
| `tests/` + `src/utils/*.test.ts` | Vitest unit tests: URL, scaling/rotation, sync math + guards, DNR payloads, device migration, settings migration, screenshot geometry/filenames, preset schema/merge, shortcut matching |
| `scripts/` | `gen-icons.mjs` (PNG writer), `fetch-icons.mjs` (Material Symbols codegen) |

### Sync protocol

```
frame → viewer: WIDTHWISE_READY {url}          WIDTHWISE_SCROLL {deviceId, ratioX, ratioY}
                WIDTHWISE_NAV {deviceId, url, userInitiated}
                WIDTHWISE_OVERFLOW {deviceId, pagePx, total, items: [{label, px}]}
                WIDTHWISE_BREAKPOINTS {deviceId, breakpoints: [{width, count}], blockedSheets}
                WIDTHWISE_MEASURED {deviceId, requestId, pagePx, cause}
                WIDTHWISE_CAPTURED {deviceId, requestId, y}
                WIDTHWISE_MOBILE {deviceId, issues: [{kind, total, items: [{label, detail}]}]}
viewer → frame: WIDTHWISE_INIT {deviceId, ...settings}
                WIDTHWISE_APPLY_SCROLL {ratioX, ratioY}
                WIDTHWISE_CONFIG {...settings}
                WIDTHWISE_SHOW_OVERFLOW {index}
                WIDTHWISE_MEASURE {requestId, width}
                WIDTHWISE_CAPTURE {requestId, step, y, isFirst, isLast}
                WIDTHWISE_SHOW_MOBILE {index}
settings = {syncScroll, syncNav, findOverflow, overlayScrollbars, findBreakpoints, mobileChecks}
```

Every message is authenticated on both sides: frames only accept messages from `window.top` with the extension's own origin; the viewer only accepts messages whose `event.source` is one of its mounted iframe `contentWindow`s.

## Manual verification checklist

1. **Load:** `chrome://extensions` → Load unpacked → `.output/chrome-mv3`; no errors; no new permissions requested beyond Phase 1/2.
2. **Per-device capture:** click the camera button on a device card → the card scrolls into view, a PNG downloads as `widthwise-<host>-<device>-<W>x<H>-<timestamp>.png`; the image shows exactly the rendered webpage viewport — card header controls and surrounding dot-grid are excluded.
3. **HiDPI sharpness:** set browser zoom (Ctrl +) or use a HiDPI display → the exported PNG's pixel size scales with `devicePixelRatio` and text stays crisp (crops are DPR-scaled and clamped correctly).
4. **Partial visibility:** shrink the window so a tall card is cut off by the viewport edge → the capture contains only the visible portion (no blank/undefined pixels).
5. **Full-canvas stitching:** with the three default devices at 100% zoom, click the topbar camera → the canvas scrolls through its tiles with a `Capturing tile N of M…` toast; the stitched PNG covers the whole canvas below the topbar (topbar itself excluded), with no duplicated or missing bands; the canvas returns to its original scroll position afterwards — also after a failure.
6. **Quota-safe throttling:** watch the background service-worker console during a multi-tile capture — no `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND` errors; tiles arrive ≥550 ms apart (progress toast advances at that cadence).
7. **Toast hygiene:** open the stitched PNG — the progress toast is *not* baked into any tile (feedback is hidden during each actual capture).
8. **Tile cap:** with many/large devices (Wrap layout), if the plan exceeds 25 tiles a warning toast appears and the capture covers the first 25 tiles only, without freezing.
9. **Re-entrancy:** double-click a capture button or click device + canvas together → only one capture runs; all capture buttons appear disabled (dimmed) until it finishes.
10. **Keep the viewer tab focused during captures** — `captureVisibleTab` grabs the window's active tab, so switching tabs mid-capture stops it with an error instead of saving the wrong page; focus is also required for clipboard writes.
11. **Clipboard copy:** click the copy button on a device card → `Copied <device> PNG to clipboard`, and pasting into any image editor shows the device viewport; Shift+Click the topbar camera (or press Shift+C) → `Copied canvas PNG to clipboard` with the stitched canvas. While a multi-tile clipboard capture runs, keep the tab focused — losing focus produces a clear `Clipboard write failed …` toast suggesting the download action instead.
12. **Presets export/import:** open the presets dialog (tune icon or `P`) → Export JSON → `widthwise-presets-<timestamp>.json` with the exact v1 envelope; edit it (rename a device, add one, corrupt a width) → Import → valid files show a green count with Merge/Replace enabled, corrupt files show a specific red error (including the device index); Merge adds only non-duplicates (`Merged N new device(s), skipped M duplicate(s)`), Replace overwrites the list — both persist across viewer restarts.
13. **Keyboard shortcuts:** press `?` (or the keyboard icon) → cheat-sheet dialog; `R` reloads all frames, `F` fits, `L`/`T`/`U` toggle layout/theme/UA, `Shift+S`/`Shift+C` capture; typing in the URL bar or a device-name field never triggers shortcuts; Ctrl/Cmd combos are left to the browser; shortcuts are inert during captures and while a dialog is open.
14. **Phase 1–3 regressions:** zoom/Fit/Row-Wrap/theme, sync scroll + nav, Mobile UA, per-device/canvas downloads, URL-bar normalization, restricted-page empty state, and session-rule cleanup all still work.

## License

[MIT](LICENSE). Bundled icons are Google Material Symbols, licensed under Apache-2.0.
