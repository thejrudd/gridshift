export const DISPLAY_SIZE_STORAGE_KEY = 'gridshift-display-size';
export const DEFAULT_DISPLAY_SIZE = 'comfortable';
export const DISPLAY_SIZES = ['compact', 'comfortable', 'large'];

export function normalizeDisplaySize(value) {
  return DISPLAY_SIZES.includes(value) ? value : DEFAULT_DISPLAY_SIZE;
}

export function readDisplaySize(storage) {
  try {
    const resolvedStorage = storage === undefined ? globalThis.localStorage : storage;
    return normalizeDisplaySize(resolvedStorage?.getItem(DISPLAY_SIZE_STORAGE_KEY));
  } catch {
    return DEFAULT_DISPLAY_SIZE;
  }
}

export function applyDisplaySize(size, root = globalThis.document?.documentElement) {
  const normalized = normalizeDisplaySize(size);
  root?.setAttribute('data-display-size', normalized);
  return normalized;
}

export function persistDisplaySize(size, storage) {
  const normalized = normalizeDisplaySize(size);
  try {
    const resolvedStorage = storage === undefined ? globalThis.localStorage : storage;
    resolvedStorage?.setItem(DISPLAY_SIZE_STORAGE_KEY, normalized);
  } catch {
    // Display preferences are an enhancement; storage failures are non-fatal.
  }
  return normalized;
}

export const APPEARANCE_KEY = 'gridshift-appearance-v1';
export const ACCENTS = {
  gold: '#f5b700', blue: '#2879ef', green: '#00856a', violet: '#8758e8', coral: '#e46050',
};

export function normalizeAppearance(raw, teams) {
  const value = raw ?? {};
  return {
    style: value.style === 'minimal' ? 'minimal' : 'classic',
    mode: ['dark', 'light'].includes(value.mode) ? value.mode : 'system',
    displaySize: normalizeDisplaySize(value.displaySize),
    accent: [...Object.keys(ACCENTS), 'custom', 'team'].includes(value.accent) ? value.accent : 'gold',
    customColor: /^#[\da-f]{6}$/i.test(value.customColor ?? '') ? value.customColor.toLowerCase() : ACCENTS.gold,
    favoriteTeam: typeof value.favoriteTeam === 'string' && Object.hasOwn(teams, value.favoriteTeam) ? value.favoriteTeam : null,
  };
}

export function readAppearance(teams, storage) {
  try {
    const store = storage ?? globalThis.localStorage;
    const saved = store?.getItem(APPEARANCE_KEY);
    if (saved) return normalizeAppearance(JSON.parse(saved), teams);
    const dark = store?.getItem('nfl-predictor-dark-mode');
    const favoriteTeam = store?.getItem('nfl-predictor-favorite-team');
    return normalizeAppearance({
      mode: dark == null ? 'system' : dark === 'true' ? 'dark' : 'light',
      displaySize: readDisplaySize(store), favoriteTeam, accent: favoriteTeam ? 'team' : 'gold',
    }, teams);
  } catch {
    return normalizeAppearance(null, teams);
  }
}

export function persistAppearance(value, storage) {
  try {
    const store = storage ?? globalThis.localStorage;
    store?.setItem(APPEARANCE_KEY, JSON.stringify(value));
    persistDisplaySize(value.displaySize, store);
  } catch {
    // Private browsing can disallow storage. The current view still updates.
  }
}

function rgb(hex) {
  return [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map(channel => channel / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function signatureForeground(color) {
  if (contrastRatio(color, '#0c0f14') >= 4.5) return '#0c0f14';
  return contrastRatio(color, '#ffffff') >= 4.5 ? '#ffffff' : '#000000';
}

// Keep the requested color so switching appearance never compounds a contrast adjustment.
export function accentColors(value, dark, teams) {
  const team = teams[value.favoriteTeam];
  const selected = value.accent === 'custom' ? value.customColor
    : value.accent === 'team' && team ? (dark ? team.darkPrimary : team.primary)
      : ACCENTS[value.accent] ?? ACCENTS.gold;
  const background = dark ? '#1c222b' : '#e9e8e2';
  const channels = rgb(selected);
  let text = selected;
  for (let i = 1; i <= 100 && contrastRatio(text, background) < 4.5; i++) {
    text = '#' + channels.map(c => Math.round(c + ((dark ? 255 : 0) - c) * i / 100)
      .toString(16).padStart(2, '0')).join('');
  }
  const fill = value.accent === 'gold' || (value.accent === 'team' && !team) ? selected : text;
  return { selected, text, fill, foreground: signatureForeground(fill) };
}
