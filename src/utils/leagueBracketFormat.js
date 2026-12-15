// Text helpers for the shared fantasy playoff bracket.

export function formatScore(value) {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function ordinal(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'Placement';
  const remainder = numeric % 100;
  if (remainder >= 11 && remainder <= 13) return `${numeric}th`;
  if (numeric % 10 === 1) return `${numeric}st`;
  if (numeric % 10 === 2) return `${numeric}nd`;
  if (numeric % 10 === 3) return `${numeric}rd`;
  return `${numeric}th`;
}

export function losersBracketPresentation(type) {
  // `meta` labels a finished season; `liveMeta` labels the current one.
  if (type === 'toilet-bowl') return { title: 'Toilet Bowl', meta: 'Loser advances · verified Sleeper bracket', liveMeta: 'Loser advances' };
  if (type === 'consolation') return { title: 'Consolation Bracket', meta: 'Winner advances · verified Sleeper bracket', liveMeta: 'Winner advances' };
  return { title: 'Losers Bracket', meta: 'Verified Sleeper bracket', liveMeta: null };
}

