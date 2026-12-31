import { useCallback, useEffect, useMemo, useState } from 'react';
import { getDraftPicks, getLeague, getLeagueDrafts, getLeagueRosters, getLeagueUsers } from '../api/sleeperApi.js';
import { assertPlayoffLeague, toPlayoffLeagueError } from '../utils/playoffLeague/playoffLeagueFormat.js';
import { buildPlayoffTeams, selectPlayoffDraft } from '../utils/playoffLeague/playoffLeagueModel.js';
import { savePlayoffLeague, setOpenPlayoffLeague } from '../utils/playoffLeague/savedPlayoffLeagues.js';
import { createVisiblePoller } from '../utils/visiblePolling.js';

const REFRESH_MS = { drafting: 10_000, complete: 5 * 60_000 };
const DEFAULT_REFRESH_MS = 60_000;
const EMPTY = { leagueId: null, snapshot: null, error: null };

async function loadSnapshot(leagueId) {
  const league = assertPlayoffLeague(await getLeague(leagueId));
  const [rosters, users, drafts] = await Promise.all([
    getLeagueRosters(leagueId),
    getLeagueUsers(leagueId),
    getLeagueDrafts(leagueId),
  ]);
  const draft = selectPlayoffDraft(league, drafts);
  const picks = draft && draft.status !== 'pre_draft' ? await getDraftPicks(draft.draft_id) : [];
  return { league, rosters: rosters ?? [], users: users ?? [], draft, picks: picks ?? [] };
}

/**
 * Loads one Playoff League by ID and refreshes it while the page is visible.
 * Works without a connected Sleeper account and never changes the selected
 * league. A failed refresh keeps the last good data.
 */
export default function usePlayoffLeague(leagueId, userId = null) {
  const [state, setState] = useState(EMPTY);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!leagueId) return undefined;
    let cancelled = false;
    let busy = false;
    let delay = null;
    let serialized = null;

    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const snapshot = await loadSnapshot(leagueId);
        if (cancelled) return;
        delay = REFRESH_MS[snapshot.draft?.status] ?? DEFAULT_REFRESH_MS;
        if (serialized == null) {
          savePlayoffLeague(snapshot.league);
          setOpenPlayoffLeague(leagueId);
        }
        const next = JSON.stringify(snapshot);
        if (next !== serialized) {
          serialized = next;
          setState({ leagueId, snapshot, error: null });
        }
      } catch (error) {
        if (cancelled || serialized != null) return;
        setState({ leagueId, snapshot: null, error: toPlayoffLeagueError(error) });
      } finally {
        busy = false;
        if (!cancelled) poller.reschedule();
      }
    };

    const poller = createVisiblePoller({ run: load, getDelay: () => delay });
    poller.start();
    void load();
    return () => {
      cancelled = true;
      poller.stop();
    };
  }, [attempt, leagueId]);

  const retry = useCallback(() => {
    setState(EMPTY);
    setAttempt((value) => value + 1);
  }, []);

  // An answer for another league never shows under this one.
  const { snapshot, error } = leagueId && state.leagueId === leagueId ? state : EMPTY;
  const teams = useMemo(
    () => (snapshot ? buildPlayoffTeams({ ...snapshot, userId }) : []),
    [snapshot, userId],
  );
  const myTeam = teams.find((team) => team.isMine) ?? null;

  return { leagueId, snapshot, error, teams, myTeam, retry };
}
