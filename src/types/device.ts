/** Shared data types for the viewer workspace. Pure data — no runtime dependencies. */

export type DeviceCategory = 'mobile' | 'tablet' | 'desktop';
export type LayoutMode = 'row' | 'wrap';
export type CanvasTheme = 'light' | 'dark';

export interface DevicePreset {
  /** Stable id used to key DOM cards; persists in storage. */
  id: string;
  name: string;
  width: number;
  height: number;
  /**
   * Device class shown as a header badge (and a hint for mobile-UA decisions).
   * Optional so Phase 1 stored devices keep validating; migrated on load.
   */
  category?: DeviceCategory;
}

export interface ViewerSettings {
  layout: LayoutMode;
  /** Rendered scale factor, clamped to 0.25–1. */
  zoom: number;
  theme: CanvasTheme;
  /** Synchronize scrolling proportions across all device frames. */
  syncScroll: boolean;
  /** Synchronize navigation (link clicks / SPA routes) across all device frames. */
  syncNav: boolean;
  /** Emulate a mobile user agent via the viewer tab's DNR session rule. */
  mobileUa: boolean;
  /** Outline and list the elements that make pages scroll sideways. */
  findOverflow: boolean;
  /** Show the bar with the page's own breakpoints. */
  showBreakpoints: boolean;
  /** Check phones and tablets for problems a desktop preview hides. */
  mobileChecks: boolean;
}

/** First-launch presets. */
export const DEFAULT_DEVICES: DevicePreset[] = [
  { id: 'preset-mobile', name: 'Mobile', width: 390, height: 844, category: 'mobile' },
  { id: 'preset-tablet', name: 'Tablet', width: 768, height: 1024, category: 'tablet' },
  { id: 'preset-desktop', name: 'Desktop', width: 1440, height: 900, category: 'desktop' },
];

export const DEFAULT_SETTINGS: ViewerSettings = {
  layout: 'row',
  zoom: 1,
  theme: 'light',
  syncScroll: true,
  syncNav: true,
  mobileUa: false,
  findOverflow: false,
  showBreakpoints: false,
  mobileChecks: false,
};
