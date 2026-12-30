import { POSTSEASON_ROUNDS } from '../../../utils/nflPostseason.js';
import { PLAYOFF_LEAGUE_MODES } from '../../../utils/playoffLeague/playoffLeagueFormat.js';
import { formatPlayoffPoints } from '../../../utils/playoffLeague/playoffLeagueScores.js';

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

export function getRoundLabel(round) {
  return POSTSEASON_ROUNDS.find((entry) => entry.round === round)?.label ?? '';
}

export function formatOrdinal(value) {
  const suffix = { one: 'st', two: 'nd', few: 'rd', other: 'th' }[new Intl.PluralRules('en', { type: 'ordinal' }).select(value)];
  return `${value}${suffix}`;
}

/** One line on where a team stands, or null before the round has scores. */
export function getPlayoffTeamStatus(row, board) {
  if (row.state === 'earlier') return `Chopped in ${getRoundLabel(row.choppedRound)}${row.pending ? ', pending Sleeper' : ''}`;
  if (row.state === 'chopped') return `Chopped in ${getRoundLabel(board.round)}`;
  if (row.state === 'champion') return 'Champion';
  if (row.state === 'through') return 'Through';
  if (row.state === 'tied') return 'Tied at the cut';
  if (row.state === 'pending') return 'Below the cut, pending Sleeper';
  if (row.margin != null) {
    if (row.margin === 0) return 'On the cut line';
    return `${formatPlayoffPoints(Math.abs(row.margin))} ${row.margin > 0 ? 'above' : 'below'} the cut`;
  }
  if (board.mode === PLAYOFF_LEAGUE_MODES.chopped || !board.started || row.behind == null) return null;
  return row.behind === 0 ? 'In the lead' : `${formatPlayoffPoints(row.behind)} behind 1st`;
}

/** A player's game in one short label. */
export function formatPlayerGame({ state, game }) {
  if (state === 'bye') return 'Bye';
  if (state === 'out') return 'Out of playoffs';
  if (state === 'final') return 'Final';
  if (state === 'live') return game.statusLabel;
  if (state !== 'scheduled') return null;
  const kickoff = new Date(game.kickoff);
  if (Number.isNaN(kickoff.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(kickoff);
}
