/** Pure device-preset helpers: ids, clamping, categories, and form-input parsing. */

import type { DeviceCategory, DevicePreset } from '../types/device';

export const MIN_DEVICE_SIZE = 100;
export const MAX_DEVICE_SIZE = 4096;

export function clampDeviceSize(value: number): number {
  if (!Number.isFinite(value)) return MIN_DEVICE_SIZE;
  return Math.min(MAX_DEVICE_SIZE, Math.max(MIN_DEVICE_SIZE, Math.round(value)));
}

export function createDeviceId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isDeviceCategory(value: unknown): value is DeviceCategory {
  return value === 'mobile' || value === 'tablet' || value === 'desktop';
}

/**
 * Best-effort category from viewport width — used for Phase 1 devices that
 * predate the `category` field and for quick adds without an explicit pick.
 */
export function inferDeviceCategory(width: number): DeviceCategory {
  if (!Number.isFinite(width)) return 'desktop';
  if (width < 600) return 'mobile';
  if (width < 1100) return 'tablet';
  return 'desktop';
}

export function createDevice(
  name: string,
  width: number,
  height: number,
  category?: DeviceCategory,
): DevicePreset {
  const clampedWidth = clampDeviceSize(width);
  return {
    id: createDeviceId(),
    name: name.trim() || 'Device',
    width: clampedWidth,
    height: clampDeviceSize(height),
    category: category ?? inferDeviceCategory(clampedWidth),
  };
}

export function isValidDevice(value: unknown): value is DevicePreset {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.name === 'string' &&
    typeof candidate.width === 'number' &&
    Number.isFinite(candidate.width) &&
    typeof candidate.height === 'number' &&
    Number.isFinite(candidate.height)
  );
}

/**
 * Validate + upgrade a stored device record. Phase 1 records (no `category`)
 * migrate cleanly with an inferred category; corrupt records are dropped.
 */
export function normalizeDevice(value: unknown): DevicePreset | null {
  if (!isValidDevice(value)) return null;
  const width = clampDeviceSize(value.width);
  return {
    ...value,
    width,
    height: clampDeviceSize(value.height),
    category: isDeviceCategory(value.category) ? value.category : inferDeviceCategory(width),
  };
}

export type DeviceParseResult = { ok: true; device: DevicePreset } | { ok: false; message: string };

/** Validate the Add-Device form; ok → ready-to-store preset. */
export function parseDeviceInput(
  name: string,
  rawWidth: string,
  rawHeight: string,
  category?: DeviceCategory,
): DeviceParseResult {
  const width = Number(rawWidth);
  const height = Number(rawHeight);
  if (rawWidth.trim() === '' || !Number.isFinite(width)) {
    return { ok: false, message: 'Width must be a number.' };
  }
  if (rawHeight.trim() === '' || !Number.isFinite(height)) {
    return { ok: false, message: 'Height must be a number.' };
  }
  if (width < MIN_DEVICE_SIZE || width > MAX_DEVICE_SIZE) {
    return { ok: false, message: `Width must be between ${MIN_DEVICE_SIZE} and ${MAX_DEVICE_SIZE}px.` };
  }
  if (height < MIN_DEVICE_SIZE || height > MAX_DEVICE_SIZE) {
    return { ok: false, message: `Height must be between ${MIN_DEVICE_SIZE} and ${MAX_DEVICE_SIZE}px.` };
  }
  return { ok: true, device: createDevice(name, width, height, category) };
}
