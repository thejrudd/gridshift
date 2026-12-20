import { useEffect } from 'react';
import { useSleeperLeague } from '../context/SleeperContext';
import { useTheme } from '../context/ThemeContext';
import { setPushContext } from '../hooks/usePushNotifications';

// Keeps the push subscription's Sleeper user, leagues and default team in step
// with the app. Renders nothing.
export default function PushContextSync() {
  const { sleeperUser, leagues } = useSleeperLeague();
  const { favoriteTeam } = useTheme();
  const leagueKey = (leagues ?? []).map((league) => league.league_id).join(',');

  useEffect(() => {
    setPushContext({
      sleeperUserId: sleeperUser?.user_id ?? null,
      leagueIds: leagueKey ? leagueKey.split(',') : [],
      favoriteTeam: favoriteTeam ?? null,
    });
  }, [sleeperUser?.user_id, leagueKey, favoriteTeam]);

  return null;
}
