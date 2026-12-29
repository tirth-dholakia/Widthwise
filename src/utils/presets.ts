/**
 * Versioned device-preset import/export: schema envelope, strict validation,
 * and merge helpers. Pure module — unit-testable without a browser.
 */

import type { DeviceCategory, DevicePreset } from '../types/device';
import {
  createDevice,
  inferDeviceCategory,
  isDeviceCategory,
  MAX_DEVICE_SIZE,
  MIN_DEVICE_SIZE,
} from './device';

export const PRESET_SCHEMA = 'widthwise.presets' as const;
/** Files exported before the project was renamed still import. */
const LEGACY_PRESET_SCHEMA = 'resporeview.presets';
export const PRESET_VERSION = 1 as const;

/** Safety cap: refuse absurdly large imports instead of freezing the UI. */
export const MAX_IMPORT_DEVICES = 100;

export interface WidthwisePresetDevice {
  name: string;
  width: number;
  height: number;
  category: DeviceCategory;
}

export interface WidthwisePresetExport {
  schema: typeof PRESET_SCHEMA;
  version: typeof PRESET_VERSION;
  /** ISO-8601 timestamp of the export. */
  exportedAt: string;
  devices: WidthwisePresetDevice[];
}

/** Build a versioned export envelope from the current device list. */
export function buildPresetExport(devices: DevicePreset[], now: Date = new Date()): WidthwisePresetExport {
  return {
    schema: PRESET_SCHEMA,
    version: PRESET_VERSION,
    exportedAt: now.toISOString(),
    devices: devices.map((device) => ({
      name: device.name,
      width: device.width,
      height: device.height,
      category: device.category ?? inferDeviceCategory(device.width),
    })),
  };
}

export type PresetParseResult =
  | { ok: true; devices: DevicePreset[] }
  | { ok: false; message: string };

function isIsoDate(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

type DeviceParseResult = { ok: true; device: DevicePreset } | { ok: false; message: string };

/** Strict per-entry validation: exact types, whole pixels, known bounds, known category. */
function parsePresetDevice(entry: unknown): DeviceParseResult {
  if (typeof entry !== 'object' || entry === null) {
    return { ok: false, message: 'Expected a device object.' };
  }
  const candidate = entry as Record<string, unknown>;
  if (typeof candidate.name !== 'string' || candidate.name.trim() === '') {
    return { ok: false, message: '"name" must be a non-empty string.' };
  }
  if (typeof candidate.width !== 'number' || !Number.isFinite(candidate.width)) {
    return { ok: false, message: '"width" must be a number.' };
  }
  if (typeof candidate.height !== 'number' || !Number.isFinite(candidate.height)) {
    return { ok: false, message: '"height" must be a number.' };
  }
  if (!Number.isInteger(candidate.width) || !Number.isInteger(candidate.height)) {
    return { ok: false, message: 'width and height must be whole pixels.' };
  }
  if (candidate.width < MIN_DEVICE_SIZE || candidate.width > MAX_DEVICE_SIZE) {
    return { ok: false, message: `"width" must be between ${MIN_DEVICE_SIZE} and ${MAX_DEVICE_SIZE}px.` };
  }
  if (candidate.height < MIN_DEVICE_SIZE || candidate.height > MAX_DEVICE_SIZE) {
    return { ok: false, message: `"height" must be between ${MIN_DEVICE_SIZE} and ${MAX_DEVICE_SIZE}px.` };
  }
  if (!isDeviceCategory(candidate.category)) {
    return { ok: false, message: '"category" must be "mobile", "tablet", or "desktop".' };
  }
  return { ok: true, device: createDevice(candidate.name, candidate.width, candidate.height, candidate.category) };
}

/**
 * Parse + strictly validate a presets JSON file. The whole import is rejected
 * with a specific message if the envelope or ANY device entry is malformed.
 */
export function parsePresetImport(json: string): PresetParseResult {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, message: 'That file is not valid JSON.' };
  }
  if (typeof value !== 'object' || value === null) {
    return { ok: false, message: 'Expected a JSON object with a "widthwise.presets" envelope.' };
  }
  const envelope = value as Record<string, unknown>;
  if (envelope.schema !== PRESET_SCHEMA && envelope.schema !== LEGACY_PRESET_SCHEMA) {
    return { ok: false, message: 'Not a Widthwise presets file (missing schema "widthwise.presets").' };
  }
  if (envelope.version !== PRESET_VERSION) {
    return { ok: false, message: `Unsupported schema version: ${String(envelope.version)}. Expected ${PRESET_VERSION}.` };
  }
  if (typeof envelope.exportedAt !== 'string' || !isIsoDate(envelope.exportedAt)) {
    return { ok: false, message: 'Invalid "exportedAt" timestamp.' };
  }
  if (!Array.isArray(envelope.devices)) {
    return { ok: false, message: 'Expected a "devices" array.' };
  }
  if (envelope.devices.length > MAX_IMPORT_DEVICES) {
    return {
      ok: false,
      message: `Too many devices (${envelope.devices.length}); the limit is ${MAX_IMPORT_DEVICES}.`,
    };
  }
  const devices: DevicePreset[] = [];
  for (const [index, entry] of envelope.devices.entries()) {
    const parsed = parsePresetDevice(entry);
    if (!parsed.ok) {
      return { ok: false, message: `Device #${index + 1}: ${parsed.message}` };
    }
    devices.push(parsed.device);
  }
  if (devices.length === 0) {
    return { ok: false, message: 'The presets file contains no devices.' };
  }
  return { ok: true, devices };
}

export interface PresetMergeResult {
  devices: DevicePreset[];
  added: number;
  skipped: number;
}

/** A duplicate matches on trimmed, case-insensitive name + exact size. */
function deviceKey(device: { name: string; width: number; height: number }): string {
  return `${device.name.trim().toLowerCase()}|${device.width}x${device.height}`;
}

/**
 * Append imported presets that are not duplicates of existing ones.
 * Neither list is mutated; the imported devices keep their generated ids.
 */
export function mergePresetDevices(existing: DevicePreset[], imported: DevicePreset[]): PresetMergeResult {
  const seen = new Set(existing.map(deviceKey));
  const devices = [...existing];
  let added = 0;
  let skipped = 0;
  for (const device of imported) {
    const key = deviceKey(device);
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    devices.push(device);
    added++;
  }
  return { devices, added, skipped };
}
