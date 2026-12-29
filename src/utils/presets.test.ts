import { describe, expect, it } from 'vitest';
import { createDevice } from './device';
import { buildPresetExport, MAX_IMPORT_DEVICES, mergePresetDevices, parsePresetImport } from './presets';

describe('buildPresetExport', () => {
  it('produces a versioned envelope with inferred categories', () => {
    const devices = [
      createDevice('Phone', 390, 844, 'mobile'),
      createDevice('Legacy', 1000, 800), // no explicit category → inferred
    ];
    const payload = buildPresetExport(devices, new Date('2026-11-30T09:05:03.000Z'));
    expect(payload.schema).toBe('widthwise.presets');
    expect(payload.version).toBe(1);
    expect(payload.exportedAt).toBe('2026-11-30T09:05:03.000Z');
    expect(payload.devices).toEqual([
      { name: 'Phone', width: 390, height: 844, category: 'mobile' },
      { name: 'Legacy', width: 1000, height: 800, category: 'tablet' },
    ]);
  });

  it('round-trips through parsePresetImport with fresh ids', () => {
    const original = [createDevice('Tablet', 768, 1024, 'tablet')];
    const result = parsePresetImport(JSON.stringify(buildPresetExport(original)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.devices).toHaveLength(1);
      const imported = result.devices[0];
      expect(imported).toMatchObject({ name: 'Tablet', width: 768, height: 1024, category: 'tablet' });
      expect(imported?.id).not.toBe(original[0]?.id);
    }
  });
});

describe('parsePresetImport', () => {
  const validEnvelope = {
    schema: 'widthwise.presets',
    version: 1,
    exportedAt: '2026-11-30T09:05:03.000Z',
    devices: [{ name: 'Mobile', width: 390, height: 844, category: 'mobile' }],
  };

  it('accepts a well-formed envelope', () => {
    const result = parsePresetImport(JSON.stringify(validEnvelope));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.devices).toHaveLength(1);
      expect(result.devices[0]).toMatchObject({ name: 'Mobile', width: 390, height: 844, category: 'mobile' });
    }
  });

  it('rejects invalid JSON and non-object payloads', () => {
    expect(parsePresetImport('{oops').ok).toBe(false);
    expect(parsePresetImport('["just an array"]').ok).toBe(false);
    const arrayResult = parsePresetImport('[]');
    expect(arrayResult.ok).toBe(false);
  });

  it('still imports files exported under the old project name', () => {
    const result = parsePresetImport(JSON.stringify({ ...validEnvelope, schema: 'resporeview.presets' }));
    expect(result.ok).toBe(true);
  });

  it('rejects wrong schema and wrong version', () => {
    const wrongSchema = { ...validEnvelope, schema: 'something.else' };
    expect(parsePresetImport(JSON.stringify(wrongSchema)).ok).toBe(false);

    const wrongVersion = { ...validEnvelope, version: 2 };
    const result = parsePresetImport(JSON.stringify(wrongVersion));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('Unsupported schema version');
  });

  it('rejects an invalid exportedAt and a missing devices array', () => {
    const badDate = { ...validEnvelope, exportedAt: 'yesterday' };
    expect(parsePresetImport(JSON.stringify(badDate)).ok).toBe(false);

    const missingDevices = { schema: 'widthwise.presets', version: 1, exportedAt: '2026-11-30T00:00:00.000Z' };
    expect(parsePresetImport(JSON.stringify(missingDevices)).ok).toBe(false);
  });

  it('rejects invalid device entries with a positional message', () => {
    const cases = [
      { name: '', width: 100, height: 100, category: 'mobile' },
      { name: 'x', width: '390', height: 844, category: 'mobile' },
      { name: 'x', width: 390, height: 844, category: 'fridge' },
      { name: 'x', width: 50, height: 844, category: 'mobile' },
      { name: 'x', width: 390.5, height: 844, category: 'mobile' },
    ];
    cases.forEach((entry, index) => {
      const result = parsePresetImport(JSON.stringify({ ...validEnvelope, devices: [entry] }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toContain('Device #1');
    });

    const second = { ...validEnvelope, devices: [validEnvelope.devices[0], { name: 'x', width: 10, height: 10, category: 'mobile' }] };
    const result = parsePresetImport(JSON.stringify(second));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('Device #2');
  });

  it('rejects empty device lists and oversized imports', () => {
    const empty = { ...validEnvelope, devices: [] };
    const emptyResult = parsePresetImport(JSON.stringify(empty));
    expect(emptyResult.ok).toBe(false);
    if (!emptyResult.ok) expect(emptyResult.message).toContain('no devices');

    const oversized = {
      ...validEnvelope,
      devices: Array.from({ length: MAX_IMPORT_DEVICES + 1 }, (_, i) => ({
        name: `D${i}`,
        width: 390,
        height: 844,
        category: 'mobile',
      })),
    };
    const result = parsePresetImport(JSON.stringify(oversized));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('Too many devices');
  });
});

describe('mergePresetDevices', () => {
  it('appends non-duplicates and skips name+size duplicates case-insensitively', () => {
    const existing = [createDevice('Mobile', 390, 844)];
    const imported = [createDevice('mobile', 390, 844), createDevice('Phablet', 500, 900)];
    const result = mergePresetDevices(existing, imported);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.devices).toHaveLength(2);
    expect(result.devices.map((device) => device.name)).toEqual(['Mobile', 'Phablet']);
  });

  it('treats same name with different size as distinct', () => {
    const existing = [createDevice('Mobile', 390, 844)];
    const imported = [createDevice('Mobile', 414, 896)];
    const result = mergePresetDevices(existing, imported);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('does not mutate the existing list', () => {
    const existing = [createDevice('Mobile', 390, 844)];
    const snapshot = [...existing];
    mergePresetDevices(existing, [createDevice('Extra', 500, 900)]);
    expect(existing).toEqual(snapshot);
  });

  it('keeps duplicates within the import itself', () => {
    const result = mergePresetDevices([], [createDevice('A', 100, 200), createDevice('a', 100, 200)]);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(1);
  });
});
