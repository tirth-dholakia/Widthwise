import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Widthwise',
    short_name: 'Widthwise',
    description: 'See any webpage at mobile, tablet and desktop sizes side by side, and find what breaks.',
    // The version comes from package.json.
    homepage_url: 'https://github.com/tirth-dholakia/Widthwise',
    // Element.checkVisibility() with all options, used by the mobile checks.
    minimum_chrome_version: '121',
    icons: {
      16: '/icon/16.png',
      32: '/icon/32.png',
      48: '/icon/48.png',
      128: '/icon/128.png',
    },
    action: {
      default_title: 'Open in Widthwise',
      default_icon: {
        16: '/icon/16.png',
        32: '/icon/32.png',
      },
    },
    permissions: ['declarativeNetRequestWithHostAccess', 'storage'],
    // Screenshots (tabs.captureVisibleTab) need exactly <all_urls>. It also covers
    // reading a tab's address, so the "tabs" permission is not needed.
    host_permissions: ['<all_urls>'],
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
