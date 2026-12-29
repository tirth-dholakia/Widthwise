import { describe, expect, it } from 'vitest';
import {
  clampDeviceSize,
  createDevice,
  inferDeviceCategory,
  isDeviceCategory,
  isValidDevice,
  normalizeDevice,
  parseDeviceInput,
} from '../src/utils/device';

describe('clampDeviceSize', () => {
  it('clamps to the supported range', () => {
    expect(clampDeviceSize(-5)).toBe(100);
    expect(clampDeviceSize(50)).toBe(100);
    expect(clampDeviceSize(390)).toBe(390);
    expect(clampDeviceSize(5000)).toBe(4096);
  });

  it('rounds and falls back for non-finite values', () => {
    expect(clampDeviceSize(300.6)).toBe(301);
    expect(clampDeviceSize(Number.NaN)).toBe(100);
  });
});

describe('device categories', () => {
  it('infers a category from viewport width', () => {
    expect(inferDeviceCategory(390)).toBe('mobile');
    expect(inferDeviceCategory(599)).toBe('mobile');
    expect(inferDeviceCategory(600)).toBe('tablet');
    expect(inferDeviceCategory(768)).toBe('tablet');
    expect(inferDeviceCategory(1099)).toBe('tablet');
    expect(inferDeviceCategory(1100)).toBe('desktop');
    expect(inferDeviceCategory(1440)).toBe('desktop');
    expect(inferDeviceCategory(Number.NaN)).toBe('desktop');
  });

  it('validates category values', () => {
    expect(isDeviceCategory('mobile')).toBe(true);
    expect(isDeviceCategory('tablet')).toBe(true);
    expect(isDeviceCategory('desktop')).toBe(true);
    expect(isDeviceCategory('fridge')).toBe(false);
    expect(isDeviceCategory(undefined)).toBe(false);
  });
});

describe('createDevice', () => {
  it('trims names and applies a default', () => {
    expect(createDevice('  My phone  ', 390, 844).name).toBe('My phone');
    expect(createDevice('', 320, 640).name).toBe('Device');
  });

  it('assigns unique ids and clamps sizes', () => {
    const a = createDevice('a', 390, 844);
    const b = createDevice('b', 390, 844);
    expect(a.id).not.toBe(b.id);
    expect(a.width).toBe(390);
    expect(a.height).toBe(844);
    expect(createDevice('c', 1, 99999).height).toBe(4096);
  });

  it('uses the explicit category or infers one from the width', () => {
    expect(createDevice('a', 390, 844).category).toBe('mobile');
    expect(createDevice('b', 768, 1024).category).toBe('tablet');
    expect(createDevice('c', 1440, 900).category).toBe('desktop');
    expect(createDevice('d', 390, 844, 'tablet').category).toBe('tablet');
  });
});

describe('normalizeDevice (Phase 1 → Phase 2 migration)', () => {
  it('infers the category for Phase 1 records without one', () => {
    expect(normalizeDevice({ id: 'a', name: 'Mobile', width: 390, height: 844 })).toEqual({
      id: 'a',
      name: 'Mobile',
      width: 390,
      height: 844,
      category: 'mobile',
    });
    expect(normalizeDevice({ id: 'b', name: 'T', width: 768, height: 1024 })?.category).toBe('tablet');
    expect(normalizeDevice({ id: 'c', name: 'D', width: 1440, height: 900 })?.category).toBe('desktop');
  });

  it('keeps an explicit valid category', () => {
    expect(
      normalizeDevice({ id: 'a', name: 'n', width: 1440, height: 900, category: 'mobile' })?.category,
    ).toBe('mobile');
  });

  it('replaces a corrupt category with an inference', () => {
    expect(
      normalizeDevice({ id: 'a', name: 'n', width: 390, height: 844, category: 'fridge' })?.category,
    ).toBe('mobile');
  });

  it('clamps stored sizes', () => {
    expect(normalizeDevice({ id: 'a', name: 'n', width: 10, height: 99999 })).toEqual({
      id: 'a',
      name: 'n',
      width: 100,
      height: 4096,
      category: 'mobile',
    });
  });

  it('drops corrupt records', () => {
    expect(normalizeDevice(null)).toBeNull();
    expect(normalizeDevice('nope')).toBeNull();
    expect(normalizeDevice({ id: '', name: 'n', width: 1, height: 2 })).toBeNull();
    expect(normalizeDevice({ id: 'a', name: 'n', width: Number.NaN, height: 2 })).toBeNull();
  });
});

describe('isValidDevice', () => {
  it('validates stored device records', () => {
    expect(isValidDevice({ id: 'a', name: 'n', width: 1, height: 2 })).toBe(true);
    expect(isValidDevice({ id: 'a', name: 'n', width: 1, height: 2, category: 'mobile' })).toBe(true);
    expect(isValidDevice({ id: '', name: 'n', width: 1, height: 2 })).toBe(false);
    expect(isValidDevice({ id: 'a', name: 'n', width: Number.NaN, height: 2 })).toBe(false);
    expect(isValidDevice(null)).toBe(false);
    expect(isValidDevice('nope')).toBe(false);
  });
});

describe('parseDeviceInput', () => {
  it('accepts valid form input', () => {
    const result = parseDeviceInput('Tablet mini', '600', '900');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.device.width).toBe(600);
      expect(result.device.height).toBe(900);
      expect(result.device.category).toBe('tablet');
    }
  });

  it('accepts an explicit category from a quick-pick', () => {
    const result = parseDeviceInput('Phone', '390', '844', 'tablet');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.device.category).toBe('tablet');
  });

  it('rejects missing or non-numeric sizes', () => {
    expect(parseDeviceInput('x', '', '100').ok).toBe(false);
    expect(parseDeviceInput('x', 'abc', '100').ok).toBe(false);
    expect(parseDeviceInput('x', '100', '12px').ok).toBe(false);
  });

  it('rejects out-of-range sizes with a helpful message', () => {
    const result = parseDeviceInput('x', '50', '100');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('100');
  });
});
