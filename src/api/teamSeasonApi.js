// Statistics team dashboard data — see server/teamSeasonHandlers.js.

async function getTeamJson(path, { season, team, signal }, fallbackError) {
  const params = new URLSearchParams({ season: String(season), team: String(team) });
  const response = await fetch(`/api/statistics/teams/${path}?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || fallbackError);
  }
  return payload;
}

export function getTeamSeason(options = {}) {
  return getTeamJson('season', options, 'Team season data is unavailable right now.');
}

// Offensive line grades and usual starters — see server/offensiveLineHandlers.js.
export function getOffensiveLine(options = {}) {
  return getTeamJson('offensive-line', options, 'Offensive line stats are unavailable right now.');
}
