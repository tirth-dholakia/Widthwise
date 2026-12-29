# Chrome Web Store listing

Texts and images for the [developer dashboard](https://chrome.google.com/webstore/devconsole), in the order of its tabs. Keep them, and [PRIVACY.md](../../PRIVACY.md), in step with what Widthwise does: Google removes extensions whose answers do not match their behavior.

## Package

Upload `widthwise-<version>-chrome.zip` from the [latest release](https://github.com/tirth-dholakia/Widthwise/releases/latest). Name, summary and icon come from the zip.

## Store listing

**Description**

```text
Widthwise shows any webpage at mobile, tablet and desktop sizes side by side in one tab, and helps you find what breaks. It is made for web developers and designers who test responsive pages.

Click the Widthwise icon on the page you are working on. Every device scrolls and follows links together, and each one uses its real width, so your media queries behave as they should.

FIND PROBLEMS
• Overflow finder: outlines the elements that make a page scroll sideways
• Width sweep: resizes a device from 320 to 1440px and lists where the page is too wide, and why
• Breakpoint bar: lists the page's own breakpoints and jumps to either side of each
• Mobile checks: missing viewport tag, blocked zoom, small tap targets, fields that make iPhones zoom in, and tiny text

WORK YOUR WAY
• Add, resize and rotate devices, and import or export them
• Save or copy screenshots of one device, its full page or everything at once
• Keyboard shortcuts, dark mode, and optional mobile user agent

GOOD TO KNOW
• To show sites that refuse to be framed, Widthwise removes their framing and content security headers, only inside its own tab. Use it for testing, not for everyday browsing.
• It resizes pages but does not emulate a real phone, so check important pages on a device too.

No account, no ads and no tracking. Your data stays in your browser. Widthwise is open source: https://github.com/tirth-dholakia/Widthwise
```

| Field | Value |
| --- | --- |
| Category | Developer Tools |
| Language | English |
| Store icon | [`public/icon/128.png`](../../public/icon/128.png) |
| Screenshots, in this order | [1](1-side-by-side.png), [2](2-width-sweep.png), [3](3-mobile-checks.png), [4](4-your-own-sizes.png) |
| Small promo tile | [promo-small-440x280.png](promo-small-440x280.png) |
| Marquee promo tile | [promo-marquee-1400x560.png](promo-marquee-1400x560.png) |
| Homepage URL | https://github.com/tirth-dholakia/Widthwise |
| Support URL | https://github.com/tirth-dholakia/Widthwise/issues |
| Mature content | No |

## Privacy practices

**Single purpose**

```text
Widthwise previews a webpage at several device sizes side by side, so web developers can test responsive layouts and find layout problems.
```

**Justification for declarativeNetRequestWithHostAccess**

```text
Many sites send X-Frame-Options or Content-Security-Policy headers that stop them from being shown in the device frames. When the user opens the Widthwise tab, one session rule removes these headers from sub_frame responses in that tab only (condition: tabIds). The rule is removed when the tab closes or leaves Widthwise. If the user turns on mobile emulation, the same rule also sets a mobile User-Agent and client hints for that tab. No requests are blocked, redirected or logged.
```

**Justification for storage**

```text
Saves the user's device sizes and settings (zoom, layout, theme and which tools are on) locally with chrome.storage.local. No page content or browsing history is stored.
```

**Justification for host permissions**

```text
Developers need to test any site, including local and staging servers, so the hosts cannot be known in advance. Host access is used to:
1. Remove framing headers for the previewed page, in the Widthwise tab only.
2. Run the content script in the device frames. It keeps scrolling and navigation in step and measures the layout for the overflow, breakpoint and mobile checks. In every other tab and frame it exits immediately, without reading the page.
3. Take screenshots with tabs.captureVisibleTab, which requires <all_urls>. This happens only when the user starts a capture, and only while the Widthwise tab is in front.
4. Read the address of the current tab when the user clicks the toolbar icon, to open that page.
5. Read the previewed page's stylesheets from other origins, such as CDNs, to list breakpoints. These requests carry no cookies.
No data leaves the browser.
```

**Are you using remote code?** No, I am not using remote code. All scripts are in the package. Previewed pages run in sandboxed frames without access to extension APIs.

**Data usage.** Google also counts data that is only handled inside the browser, so tick:

- **Website content:** the previewed page is measured, and can be captured in screenshots.
- **Web history:** the address of the previewed page is handled. Google counts page addresses as browsing activity.

Leave the others unticked, and tick all three certifications below them.

**Privacy policy URL**

```text
https://github.com/tirth-dholakia/Widthwise/blob/main/PRIVACY.md
```

## Distribution

Free, public, all regions.
