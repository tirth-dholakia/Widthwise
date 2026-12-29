import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Resporeview',
    short_name: 'Resporeview',
    description:
      'Preview and test any webpage across mobile, tablet, and desktop breakpoints side-by-side in a single tab.',
    version: '0.1.0',
    icons: {
      16: '/icon/16.png',
      32: '/icon/32.png',
      48: '/icon/48.png',
      128: '/icon/128.png',
    },
    action: {
      default_title: 'Open in Resporeview',
      default_icon: {
        16: '/icon/16.png',
        32: '/icon/32.png',
      },
    },
    permissions: ['tabs', 'declarativeNetRequestWithHostAccess', 'storage'],
    host_permissions: ['<all_urls>'],
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
