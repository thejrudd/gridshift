import usePushNotifications, { PUSH_PHASE } from '../../../hooks/usePushNotifications';
import { getTeamAbbr } from '../../../utils/liveScoringFeed';
import '../../notifications.css';

// A followed game expires this long after kickoff, if the final is missed.
const FOLLOW_AFTER_KICKOFF_MS = 8 * 60 * 60 * 1_000;

function BellIcon({ filled }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

/**
 * Follow one game for push alerts. A tap toggles; from the off state the tap
 * also asks for notification permission. Hidden where the server does not
 * offer push, for finished games, and for games without a provider ID.
 */
export default function GameFollowBell({ game }) {
  const push = usePushNotifications();
  const gameId = game?.bdlGameId == null ? null : String(game.bdlGameId);
  if (!gameId || game.status === 'final') return null;
  if (push.phase !== PUSH_PHASE.ON && push.phase !== PUSH_PHASE.OFF) return null;

  const away = getTeamAbbr(game.away?.id);
  const home = getTeamAbbr(game.home?.id);
  const label = `${away} at ${home}`;
  const on = push.phase === PUSH_PHASE.ON;
  const byTeam = on && (push.prefs.teams.includes(away) || push.prefs.teams.includes(home));
  const explicit = on && push.prefs.games.some((entry) => entry.id === gameId);
  const following = byTeam || explicit;
  const kickoffMs = Date.parse(game.kickoff ?? '');

  return (
    <button
      type="button"
      className="scores-follow-bell"
      aria-pressed={following}
      aria-label={byTeam ? `Alerts on for ${label} through your teams` : following ? `Stop alerts for ${label}` : `Get alerts for ${label}`}
      disabled={push.busy || byTeam}
      onClick={() => (explicit
        ? push.unfollowGame(gameId)
        : push.followGame({
          id: gameId,
          label,
          until: Number.isFinite(kickoffMs) ? kickoffMs + FOLLOW_AFTER_KICKOFF_MS : undefined,
        }))}
    >
      <BellIcon filled={following} />
    </button>
  );
}
