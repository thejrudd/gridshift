import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSleeperLeague, useSleeperStats } from '../context/SleeperContext';
import { applyKtcMultipliers, computeKtcMultipliers, fetchKtcPlayers } from '../utils/ktcApi';
import { buildTradeAnalyticsSnapshot } from '../utils/tradeAnalytics';
import { detectLeagueFormat, detectLeagueType } from '../utils/tradeEngine';

function getPreviousSeasonKey(season) {
  const seasonYear = Number(season);
  return Number.isInteger(seasonYear) && seasonYear > 0 ? String(seasonYear - 1) : null;
}

export default function useTradeProposalValues() {
  const { league, rosters, season, scoringSettings } = useSleeperLeague();
  const { players, seasonStats, weeklyStats, statsBySeason, loadPlayers, loadSeasonStats, loadStatsForSeason, statsLoading } = useSleeperStats();
  const [ktcPlayers, setKtcPlayers] = useState(null);
  const [dynastyKtcPlayers, setDynastyKtcPlayers] = useState(null);

  const format = detectLeagueFormat(league);
  const leagueType = detectLeagueType(league);
  const previousSeasonKey = getPreviousSeasonKey(season);
  const needsPriorSeasonData = format === 'dynasty' || format === 'keeper';
  const priorSeasonStats = previousSeasonKey
    ? statsBySeason?.[previousSeasonKey]?.seasonStats ?? null
    : null;
  const priorWeeklyStats = previousSeasonKey
    ? statsBySeason?.[previousSeasonKey]?.weeklyStats ?? null
    : null;

  useEffect(() => {
    if (!league) return undefined;
    let cancelled = false;
    const fetches = [fetchKtcPlayers(format)];
    if (format !== 'dynasty') fetches.push(fetchKtcPlayers('dynasty').catch(() => []));
    Promise.all(fetches).then(([formatPlayers, dynastyPlayers]) => {
      if (cancelled) return;
      if (dynastyPlayers?.length && format !== 'dynasty') {
        setKtcPlayers([...(formatPlayers ?? []), ...dynastyPlayers.filter((player) => player.position === 'RDP')]);
        setDynastyKtcPlayers(dynastyPlayers.filter((player) => player.position !== 'RDP'));
      } else {
        setKtcPlayers(formatPlayers ?? []);
        setDynastyKtcPlayers(null);
      }
    }).catch(() => {
      if (!cancelled) {
        setKtcPlayers(null);
        setDynastyKtcPlayers(null);
      }
    });
    return () => { cancelled = true; };
  }, [format, league]);

  useEffect(() => {
    if (players) return;
    void loadPlayers();
  }, [loadPlayers, players]);

  useEffect(() => {
    if (seasonStats || statsLoading) return;
    void loadSeasonStats().catch(() => null);
  }, [loadSeasonStats, seasonStats, statsLoading]);

  useEffect(() => {
    if (!needsPriorSeasonData || !previousSeasonKey || priorSeasonStats) return;
    void loadStatsForSeason(previousSeasonKey).catch(() => null);
  }, [loadStatsForSeason, needsPriorSeasonData, previousSeasonKey, priorSeasonStats]);

  const adjustedKtcPlayers = useMemo(
    () => applyKtcMultipliers(ktcPlayers, computeKtcMultipliers(scoringSettings, league?.roster_positions)),
    [ktcPlayers, league?.roster_positions, scoringSettings],
  );
  const adjustedDynastyKtcPlayers = useMemo(
    () => applyKtcMultipliers(dynastyKtcPlayers, computeKtcMultipliers(scoringSettings, league?.roster_positions)),
    [dynastyKtcPlayers, league?.roster_positions, scoringSettings],
  );
  const analytics = useMemo(() => buildTradeAnalyticsSnapshot({
    league,
    rosters,
    players,
    seasonStats,
    weeklyStats,
    priorSeasonStats,
    priorWeeklyStats,
    scoringSettings,
    adjustedKtcPlayers,
    adjustedDynastyKtcPlayers,
    leagueType,
    format,
    includePlayerTradeValues: true,
  }), [adjustedDynastyKtcPlayers, adjustedKtcPlayers, format, league, leagueType, players, priorSeasonStats, priorWeeklyStats, rosters, scoringSettings, seasonStats, weeklyStats]);

  const getAssetValue = useCallback((asset) => {
    if (asset?.type !== 'player') return null;
    return analytics.playerTradeValueMap?.get(String(asset.id)) ?? null;
  }, [analytics.playerTradeValueMap]);

  return { getAssetValue, valuesReady: Boolean(analytics.playerTradeValueMap) };
}
