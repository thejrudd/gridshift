const VIEWS = [
  { value: 'team', label: 'My Team' },
  { value: 'scores', label: 'Scores' },
  { value: 'rankings', label: 'Rankings' },
  { value: 'draft', label: 'Draft' },
];

/** My Team needs a team in this league; without one, Scores is the first view. */
export function getPlayoffLeagueViews(myTeam) {
  return myTeam ? VIEWS : VIEWS.slice(1);
}

export function resolvePlayoffLeagueView(view, myTeam) {
  const views = getPlayoffLeagueViews(myTeam);
  return views.some((item) => item.value === view) ? view : views[0].value;
}

export function formatDraftStart(startTime) {
  const time = Number(startTime);
  if (!(time > 0)) return null;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(time));
}
