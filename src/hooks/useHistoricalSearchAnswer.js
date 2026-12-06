import { useEffect, useMemo, useState } from 'react';
import { searchHistoricalStats } from '../api/historyApi.js';
import { CURRENT_SEASON } from '../utils/playerApi.js';
import { normalizeName } from '../utils/liveScoringFeed.js';
import { KIND_PLAYER } from '../utils/globalSearch/entities/record.js';

const DEBOUNCE_MS = 160;
const EMPTY_RESULT = { answer: null, playerEntries: [], availableSeasons: [] };

function toHistoricalEntry(player) {
  const yearsLabel = player.firstSeason === player.lastSeason
    ? String(player.firstSeason)
    : `${player.firstSeason}–${player.lastSeason}`;
  const teamText = Array.isArray(player.teams) && player.teams.length
    ? player.teams.join(', ')
    : (player.team || 'NFL');
  const sublabel = [
    player.position || player.positionGroup,
    teamText,
    yearsLabel,
  ].filter(Boolean).join(' · ');

  return {
    record: {
      id: player.id,
      kind: KIND_PLAYER,
      label: player.name,
      sublabel,
      tokens: [],
      route: player.route,
      meta: {
        isHistorical: true,
        bdlPlayerId: player.bdlPlayerId,
        team: player.team,
        teams: player.teams,
        position: player.position,
        positionGroup: player.positionGroup,
        firstSeason: player.firstSeason,
        lastSeason: player.lastSeason,
        jersey: player.jerseyNumber,
      },
    },
    score: 1,
    matchedTokens: [],
  };
}

export default function useHistoricalSearchAnswer({ slots, groups = [], query = '' } = {}) {
  const [state, setState] = useState({ requestKey: null, data: EMPTY_RESULT });

  const trimmedQuery = String(query ?? '').trim();
  const isHistoricalSeason = slots?.season != null && slots.season >= 2002 && slots.season < CURRENT_SEASON;
  const nameQuery = (slots?.nameTerms ?? []).join(' ').trim();
  const hasSearchableName = nameQuery.length >= 3;
  const shouldQuery = Boolean(trimmedQuery && slots && !slots.compare && (isHistoricalSeason || hasSearchableName));

  const requestSpec = useMemo(() => {
    if (!shouldQuery) return null;
    const spec = {
      q: nameQuery,
      season: isHistoricalSeason ? slots.season : null,
      teams: slots.teams ?? [],
      positions: slots.positions ?? [],
      divisions: slots.divisions ?? [],
      conferences: slots.conferences ?? [],
      stats: slots.stats ?? [],
      intents: slots.intents ?? [],
      direction: slots.superlative === 'worst' ? 'asc' : 'desc',
    };
    return {
      key: JSON.stringify(spec),
      spec,
    };
  }, [isHistoricalSeason, nameQuery, shouldQuery, slots]);

  useEffect(() => {
    if (!requestSpec) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchHistoricalStats(requestSpec.spec, { signal: controller.signal })
        .then((payload) => {
          if (controller.signal.aborted) return;
          setState({
            requestKey: requestSpec.key,
            data: {
              answer: payload?.answer ?? null,
              playerEntries: Array.isArray(payload?.players)
                ? payload.players.map(toHistoricalEntry)
                : [],
              availableSeasons: Array.isArray(payload?.availableSeasons) ? payload.availableSeasons : [],
            },
          });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setState({ requestKey: requestSpec.key, data: EMPTY_RESULT });
        });
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [requestSpec]);

  const activeData = requestSpec && state.requestKey === requestSpec.key
    ? state.data
    : EMPTY_RESULT;

  const deduplicatedPlayers = useMemo(() => {
    if (!activeData.playerEntries.length) return [];
    const activeNames = new Set();
    for (const group of groups) {
      if (group.kind !== KIND_PLAYER) continue;
      for (const entry of group.results ?? []) {
        activeNames.add(normalizeName(entry.record?.label ?? ''));
      }
    }
    if (isHistoricalSeason) return activeData.playerEntries;
    return activeData.playerEntries.filter((entry) => !activeNames.has(normalizeName(entry.record.label)));
  }, [activeData.playerEntries, groups, isHistoricalSeason]);

  return {
    answer: activeData.answer,
    playerEntries: deduplicatedPlayers,
    availableSeasons: activeData.availableSeasons,
  };
}
