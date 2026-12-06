import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import useMediaQuery from '../hooks/useMediaQuery';
import { buildStatisticsStandings, compareStandingRows, CONFERENCE_ORDER, DIVISION_ORDER } from '../utils/statisticsStandings';
import { getTeamVisualTheme } from '../utils/teamVisualTheme';
import { CURRENT_SEASON } from '../utils/playerApi';
import { getHistoricalSeasons, getHistoricalStandings } from '../api/historyApi';

const SCOPE_LABELS = { division: 'Division', conference: 'Conference' };

const COLUMNS = [
  { key: 'rank', full: 'Rank', short: '#' },
  { key: 'team', full: 'Team' },
  { key: 'record', full: 'Record', short: 'Rec' },
  { key: 'pct', full: 'Winning percentage', short: 'Pct' },
  { key: 'division', full: 'Division record', short: 'Div' },
  { key: 'conference', full: 'Conference record', short: 'Conf' },
  { key: 'differential', full: 'Point differential', short: '+/-' },
];

const teamLogo = (teamId) => `https://a.espncdn.com/i/teamlogos/nfl/500/${String(teamId).toLowerCase()}.png`;

function getTeamName(team = {}) {
  return team.name || [team.city, team.nickname].filter(Boolean).join(' ') || team.id || 'TBD';
}

function formatRecord(wins = 0, losses = 0, ties = 0) {
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

function formatPct(value = 0) {
  const safeValue = Number.isFinite(value) ? value : 0;
  return safeValue.toFixed(3).replace(/^0/, '');
}

function formatDiff(value = 0) {
  if (value > 0) return `+${value}`;
  return String(value);
}

function getStandingRowStyle(team, darkMode) {
  const theme = getTeamVisualTheme(team?.id, darkMode, { logoSide: 'start' });
  if (!theme?.gradient) return undefined;

  return {
    '--statistics-standings-row-bg': theme.gradient,
    '--statistics-standings-row-fg': theme.gradientFullForeground ?? theme.gradientForeground,
    '--statistics-standings-row-muted': theme.gradientFullMuted ?? theme.gradientMuted,
    '--statistics-standings-row-border': theme.borderColor,
  };
}

function buildHistoricalStandingGroups(rows = []) {
  const normalized = rows.map((entry) => ({
    teamId: entry.id,
    team: { id: entry.id, name: entry.name },
    division: entry.division || 'Unassigned',
    conference: entry.conference || 'Unassigned',
    wins: Number(entry.wins ?? 0),
    losses: Number(entry.losses ?? 0),
    ties: Number(entry.ties ?? 0),
    winPct: Number(entry.winPct ?? 0),
    divisionWins: Number(entry.divisionWins ?? 0),
    divisionLosses: Number(entry.divisionLosses ?? 0),
    divisionTies: Number(entry.divisionTies ?? 0),
    divisionPct: (() => {
      const gp = (entry.divisionWins ?? 0) + (entry.divisionLosses ?? 0) + (entry.divisionTies ?? 0);
      return gp > 0 ? ((entry.divisionWins ?? 0) + (entry.divisionTies ?? 0) * 0.5) / gp : 0;
    })(),
    conferenceWins: Number(entry.conferenceWins ?? 0),
    conferenceLosses: Number(entry.conferenceLosses ?? 0),
    conferenceTies: Number(entry.conferenceTies ?? 0),
    conferencePct: (() => {
      const gp = (entry.conferenceWins ?? 0) + (entry.conferenceLosses ?? 0) + (entry.conferenceTies ?? 0);
      return gp > 0 ? ((entry.conferenceWins ?? 0) + (entry.conferenceTies ?? 0) * 0.5) / gp : 0;
    })(),
    pointsFor: Number(entry.pointsFor ?? 0),
    pointsAgainst: Number(entry.pointsAgainst ?? 0),
    pointDifferential: Number(entry.pointDiff ?? 0),
  }));

  const groupBy = (order, key, scope) => {
    const map = new Map();
    for (const row of normalized) {
      const label = row[key] || 'Unassigned';
      if (!map.has(label)) map.set(label, []);
      map.get(label).push(row);
    }
    const keys = [
      ...order.filter((k) => map.has(k)),
      ...[...map.keys()].filter((k) => !order.includes(k)).sort((a, b) => a.localeCompare(b)),
    ];
    return keys.map((label) => ({
      id: label,
      label,
      rows: map.get(label)
        .slice()
        .sort((left, right) => compareStandingRows(left, right, scope))
        .map((row, idx) => ({ ...row, rank: idx + 1 })),
    }));
  };

  return {
    divisionGroups: groupBy(DIVISION_ORDER, 'division', 'division'),
    conferenceGroups: groupBy(CONFERENCE_ORDER, 'conference', 'conference'),
  };
}

function TeamIdentity({ team, compact }) {
  const name = getTeamName(team);
  return (
    <span className="statistics-standings-team">
      {team?.id && (
        <img
          src={teamLogo(team.id)}
          alt=""
          className="statistics-standings-team-logo"
          loading="lazy"
          decoding="async"
          onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
        />
      )}
      <span className="statistics-standings-team-copy">
        <abbr className="statistics-standings-team-code" title={name}>{team?.id ?? 'TBD'}</abbr>
        {!compact && <span className="statistics-standings-team-name">{name}</span>}
      </span>
    </span>
  );
}

function StandingRow({ row, darkMode, compact, onOpenSchedule, interactive = true }) {
  const teamName = getTeamName(row.team);
  const clickable = interactive && Boolean(row.teamId && onOpenSchedule);
  return (
    <div
      className="statistics-standings-row"
      role="row"
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `View ${teamName} schedule` : undefined}
      style={getStandingRowStyle(row.team, darkMode)}
      onClick={() => clickable && onOpenSchedule?.(row.teamId)}
      onKeyDown={(event) => {
        if (!clickable || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        onOpenSchedule?.(row.teamId);
      }}
    >
      <div className="statistics-standings-cell" role="cell"><span className="statistics-standings-rank">{row.rank}</span></div>
      <div className="statistics-standings-cell" role="cell"><TeamIdentity team={row.team} compact={compact} /></div>
      <div className="statistics-standings-cell statistics-standings-record" role="cell">{formatRecord(row.wins, row.losses, row.ties)}</div>
      <div className="statistics-standings-cell" role="cell">{formatPct(row.winPct)}</div>
      <div className="statistics-standings-cell" role="cell">{formatRecord(row.divisionWins, row.divisionLosses, row.divisionTies)}</div>
      <div className="statistics-standings-cell" role="cell">{formatRecord(row.conferenceWins, row.conferenceLosses, row.conferenceTies)}</div>
      <div className="statistics-standings-cell" role="cell">{formatDiff(row.pointDifferential)}</div>
    </div>
  );
}

// One table per scope: the column header freezes at the top of the scroll
// area, and each division/conference group header freezes just below it while
// that group's rows scroll past underneath.
//
// This is built from divs with ARIA table roles instead of a real <table>
// specifically so each group is a genuine block container — the same reason
// Schedule's div-per-group kickoff headers hand off to each other for free.
// A sticky cell inside a <tbody>/<tr> has no such containing block (table row
// groups don't bound sticky descendants), so every group's header would lock
// into the same slot and stack instead of releasing; a plain div doesn't have
// that problem, and needs no JS to work around it.
function StandingsSection({ scope, groups, darkMode, compact, abbreviate, onOpenSchedule, interactive = true }) {
  const scopeLabel = SCOPE_LABELS[scope] ?? scope;
  return (
    <section className="statistics-standings-section">
      <div className="statistics-standings-table" role="table" aria-label={`${scopeLabel} standings`}>
        <div className="statistics-standings-thead-row" role="row">
          {COLUMNS.map((column) => (
            <div key={column.key} className="statistics-standings-th" role="columnheader">
              {abbreviate && column.short
                ? <abbr title={column.full}>{column.short}</abbr>
                : column.full}
            </div>
          ))}
        </div>
        {groups.map((group) => (
          <div key={group.id} className="statistics-standings-group" role="rowgroup">
            <div className="statistics-standings-group-row" role="row">
              <div className="statistics-standings-group-name-cell" role="columnheader" aria-colspan={COLUMNS.length}>
                <span className="statistics-standings-group-name">{group.label}</span>
              </div>
            </div>
            {group.rows.map((row) => (
              <StandingRow
                key={row.teamId}
                row={row}
                darkMode={darkMode}
                compact={compact}
                onOpenSchedule={onOpenSchedule}
                interactive={interactive}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function StatisticsStandings({
  teams = [],
  scheduleData = {},
  routeSeason = null,
  onSeasonChange = null,
  onOpenSchedule,
  onOpenTeam = null,
}) {
  const { darkMode } = useTheme();
  // Two independent narrowing steps: column labels abbreviate before the team
  // column gets tight enough that the full team name would have to be clipped.
  const abbreviate = useMediaQuery('(max-width: 1179px)');
  const compact = useMediaQuery('(max-width: 639px)');
  const currentSeason = Number(scheduleData?.season) || CURRENT_SEASON;
  const [seasonList, setSeasonList] = useState([currentSeason]);
  const [historicalState, setHistoricalState] = useState({ season: null, status: 'idle', teams: [], error: null });

  useEffect(() => {
    const controller = new AbortController();
    getHistoricalSeasons({ signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const years = (payload?.seasons ?? []).map((entry) => Number(entry.season)).filter(Number.isInteger);
        if (!years.includes(currentSeason)) years.unshift(currentSeason);
        const uniqueSorted = [...new Set(years)].sort((a, b) => b - a);
        setSeasonList(uniqueSorted);
      })
      .catch(() => {
        // Keep current live season only if historical seasons are unavailable.
      });
    return () => controller.abort();
  }, [currentSeason]);

  const selectedSeason = routeSeason != null && seasonList.includes(Number(routeSeason))
    ? Number(routeSeason)
    : (routeSeason != null ? Number(routeSeason) : currentSeason);
  const isHistorical = selectedSeason !== currentSeason;

  useEffect(() => {
    if (!isHistorical) return undefined;
    const controller = new AbortController();
    getHistoricalStandings(selectedSeason, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setHistoricalState({
          season: selectedSeason,
          status: 'ready',
          teams: Array.isArray(payload?.teams) ? payload.teams : [],
          error: null,
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setHistoricalState({
          season: selectedSeason,
          status: 'error',
          teams: [],
          error: error?.message || 'Standings for that season are not available.',
        });
      });
    return () => controller.abort();
  }, [isHistorical, selectedSeason]);

  const liveStandings = useMemo(
    () => buildStatisticsStandings({ teams, scheduleData }),
    [teams, scheduleData],
  );

  const activeHistorical = isHistorical && historicalState.season === selectedSeason
    ? historicalState
    : { status: isHistorical ? 'loading' : 'idle', teams: [], error: null };

  const historicalStandings = useMemo(
    () => (isHistorical && activeHistorical.status === 'ready'
      ? buildHistoricalStandingGroups(activeHistorical.teams)
      : null),
    [activeHistorical.status, activeHistorical.teams, isHistorical],
  );

  const displayed = historicalStandings ?? liveStandings;
  const handleRowAction = isHistorical
    ? (selectedSeason >= 2022 && onOpenTeam ? (teamId) => onOpenTeam({ id: teamId }, selectedSeason) : undefined)
    : onOpenSchedule;

  return (
    <div className="statistics-standings">
      {seasonList.length > 1 && (
        <div className="flex items-center justify-end mb-3">
          <label className="scores-season-select">
            <span>Season</span>
            <select
              aria-label="Standings season"
              value={selectedSeason}
              className="min-h-[44px] text-base px-3 rounded-lg"
              style={{
                background: 'var(--color-bg-secondary)',
                color: 'var(--color-label)',
                border: '1px solid var(--color-separator)',
              }}
              onChange={(event) => {
                const next = Number(event.target.value);
                onSeasonChange?.(next === currentSeason ? null : next);
              }}
            >
              {seasonList.map((year) => (
                <option key={year} value={year}>
                  {year}{year === currentSeason ? ' · current' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {isHistorical && activeHistorical.status === 'loading' ? (
        <div className="py-12 text-center text-sm" role="status" style={{ color: 'var(--color-label-secondary)' }}>
          Loading {selectedSeason} standings…
        </div>
      ) : isHistorical && activeHistorical.status === 'error' ? (
        <div className="py-12 text-center text-sm" style={{ color: 'var(--color-label-secondary)' }}>
          {activeHistorical.error}
        </div>
      ) : (
        <>
          <StandingsSection
            scope="division"
            groups={displayed.divisionGroups}
            darkMode={darkMode}
            compact={compact}
            abbreviate={abbreviate}
            onOpenSchedule={handleRowAction}
            interactive={Boolean(handleRowAction)}
          />

          <StandingsSection
            scope="conference"
            groups={displayed.conferenceGroups}
            darkMode={darkMode}
            compact={compact}
            abbreviate={abbreviate}
            onOpenSchedule={handleRowAction}
            interactive={Boolean(handleRowAction)}
          />
        </>
      )}
    </div>
  );
}
