// League-wide play types and adjusted ratings — see server/playInsightsService.js.

/** The season's play insights, or null when this server has none to give. */
export async function getPlayInsights({ season, signal } = {}) {
  const response = await fetch(`/api/statistics/teams/plays?season=${encodeURIComponent(season)}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Play type data is unavailable right now.');
  const payload = await response.json();
  return payload?.available ? payload : null;
}
