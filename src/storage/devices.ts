/** Persistence layer for device presets and viewer settings (chrome.storage.local via WXT storage). */

import { storage } from '#imports';
import type { DevicePreset, ViewerSettings } from '../types/device';
import { DEFAULT_DEVICES, DEFAULT_SETTINGS } from '../types/device';
import { normalizeDevice } from '../utils/device';
import { normalizeSettings } from '../utils/settings';

const devicesItem = storage.defineItem<DevicePreset[]>('local:devices', {
  fallback: DEFAULT_DEVICES,
});

const settingsItem = storage.defineItem<ViewerSettings>('local:settings', {
  fallback: DEFAULT_SETTINGS,
});

/** Loads device presets; legacy records gain an inferred category, corrupt ones are dropped. */
export async function loadDevices(): Promise<DevicePreset[]> {
  const value: unknown = await devicesItem.getValue();
  if (!Array.isArray(value)) return DEFAULT_DEVICES.map((device) => ({ ...device }));
  return value.map(normalizeDevice).filter((device): device is DevicePreset => device !== null);
}

export async function saveDevices(devices: DevicePreset[]): Promise<void> {
  await devicesItem.setValue(devices);
}

/** Loads viewer settings; Phase 1 records are upgraded with Phase 2 flag defaults. */
export async function loadSettings(): Promise<ViewerSettings> {
  const value: unknown = await settingsItem.getValue();
  return normalizeSettings(value);
}

export async function saveSettings(settings: ViewerSettings): Promise<void> {
  await settingsItem.setValue(settings);
}
