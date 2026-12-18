import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accentColors, contrastRatio, normalizeAppearance, persistAppearance, readAppearance,
  DEFAULT_DISPLAY_SIZE,
  DISPLAY_SIZE_STORAGE_KEY,
  applyDisplaySize,
  normalizeDisplaySize,
  persistDisplaySize,
  readDisplaySize,
} from '../../src/utils/displayPreferences.js';

function createStorage(initialValue = null) {
  const values = new Map();
  if (initialValue != null) values.set(DISPLAY_SIZE_STORAGE_KEY, initialValue);
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  };
}

test('display size defaults and invalid values normalize to comfortable', () => {
  assert.equal(normalizeDisplaySize(null), DEFAULT_DISPLAY_SIZE);
  assert.equal(normalizeDisplaySize('unexpected'), DEFAULT_DISPLAY_SIZE);
  assert.equal(normalizeDisplaySize('compact'), 'compact');
  assert.equal(normalizeDisplaySize('large'), 'large');
});

test('display size reads and persists the supported storage contract', () => {
  const storage = createStorage('large');
  assert.equal(readDisplaySize(storage), 'large');
  assert.equal(persistDisplaySize('compact', storage), 'compact');
  assert.equal(readDisplaySize(storage), 'compact');
  assert.equal(persistDisplaySize('invalid', storage), DEFAULT_DISPLAY_SIZE);
  assert.equal(readDisplaySize(storage), DEFAULT_DISPLAY_SIZE);
});

test('display size applies the normalized root attribute before rendering', () => {
  const attributes = new Map();
  const root = { setAttribute(name, value) { attributes.set(name, value); } };

  assert.equal(applyDisplaySize('large', root), 'large');
  assert.equal(attributes.get('data-display-size'), 'large');
  assert.equal(applyDisplaySize('invalid', root), DEFAULT_DISPLAY_SIZE);
  assert.equal(attributes.get('data-display-size'), DEFAULT_DISPLAY_SIZE);
});

test('storage failures remain non-fatal', () => {
  const failingStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };

  assert.equal(readDisplaySize(failingStorage), DEFAULT_DISPLAY_SIZE);
  assert.equal(persistDisplaySize('large', failingStorage), 'large');
});


test('legacy team, display size and light mode migrate independently', () => {
  const storage = createStorage('large');
  storage.setItem('nfl-predictor-dark-mode', 'false');
  storage.setItem('nfl-predictor-favorite-team', 'buf');
  const teams = { buf: { primary: '#00338D', darkPrimary: '#00338D' } };
  const legacy = readAppearance(teams, storage);
  assert.deepEqual(legacy, { favoriteTeam: 'buf', displaySize: 'large', mode: 'light', style: 'classic', accent: 'team', customColor: '#f5b700' });
  const edited = { ...legacy, style: 'minimal', mode: 'system', accent: 'custom', customColor: '#bbffee' };
  persistAppearance(edited, storage);
  assert.deepEqual(readAppearance(teams, storage), edited);
});

test('accent text and foreground meet 4.5 contrast in light and dark appearances', () => {
  for (const dark of [false, true]) {
    for (const customColor of ['#ffffff', '#000000', '#555555', '#f5b700', '#00ff05', '#757575']) {
      const palette = accentColors({ accent: 'custom', customColor }, dark, {});
      assert.equal(palette.selected, customColor);
      assert.ok(contrastRatio(palette.text, dark ? '#1c222b' : '#e9e8e2') >= 4.5);
      assert.ok(contrastRatio(palette.fill, palette.foreground) >= 4.5);
    }
  }
  assert.equal(normalizeAppearance({ customColor: 'url(x)' }, {}).customColor, '#f5b700');
});
