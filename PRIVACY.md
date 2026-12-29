# Widthwise privacy policy

Last updated: 29 December 2026

**Widthwise does not send your data to its developer or to anyone else.** It has no server, no accounts, no analytics and no ads. Everything it does happens in your browser.

## What Widthwise handles, and why

| Data | Why | Where it goes |
| --- | --- | --- |
| **Address of the page** you open in Widthwise | To show that page on several device sizes | Stays in your browser. It is part of the Widthwise tab's own address, so it can appear in your browser history like any other page. |
| **Content of that page** (its layout, styles and text) | To find overflow, breakpoints and mobile problems, and to outline them | Read inside the Widthwise tab only, and never stored |
| **Screenshots** | Only when you start a capture | Saved to your downloads folder or copied to your clipboard. Widthwise keeps no copy. |
| **Your device sizes and settings** | To remember them for next time | Stored in your browser's local extension storage |

Widthwise does not read passwords, form entries, cookies or browsing history.

## Access to all websites

You can preview any page you choose, so Widthwise needs access to all sites. Its script is loaded with every web page, but stops immediately, without reading anything, unless the page is shown inside a Widthwise tab.

Inside a Widthwise tab only, it removes the response headers that stop pages from being shown in a frame (`X-Frame-Options` and `Content-Security-Policy`). Those headers also protect sites against some attacks, so use Widthwise for testing, not for everyday browsing. Your other tabs are not affected.

## Network requests

- **The pages you preview** load as they do in a normal tab, and can use your existing sign-ins on those sites. What those sites do with a visit is covered by their own privacy policies.
- **Stylesheets:** when the breakpoint bar is on, Widthwise may download the page's stylesheets once more from the servers that host them, to read their breakpoints. It sends no cookies with these requests.
- **Mobile emulation:** when you turn it on, requests from the Widthwise tab identify themselves as an Android phone.

It makes no other requests.

## Limited use

Widthwise's use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements. Data is used only to provide the features described here. It is never sold, transferred, used for advertising or credit decisions, or read by people.

## Deleting your data

Removing Widthwise from Chrome deletes its stored device sizes and settings.

## Changes and questions

Changes to this policy are published on this page, and its [history](https://github.com/tirth-dholakia/Widthwise/commits/main/PRIVACY.md) is public. For questions, [open an issue](https://github.com/tirth-dholakia/Widthwise/issues).
