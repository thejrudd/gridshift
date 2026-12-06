import { useEffect, useMemo, useState } from 'react';
import { getHistoricalPlayer, getHistoricalPlayerGameLog } from '../../../api/historyApi.js';
import { getLegibleTeamColor, getTeamVisualTheme } from '../../../utils/teamVisualTheme.js';
import { useTheme } from '../../../context/ThemeContext.jsx';
import { getCompanionInitials, getNflTeamLogoUrl } from '../../../utils/companionAssetVisuals.js';
import { positionGroup } from '../../../utils/playerMetrics.js';
import { isFinalGame } from '../../../utils/liveScoringFeed.js';
import Spinner from '../../ui/Spinner.jsx';

function formatStat(value, decimals = 0) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '0';
  return decimals > 0 ? n.toFixed(decimals) : Math.round(n).toLocaleString('en-US');
}

function resolveStatColumns(profile) {
  const group = positionGroup(profile?.position || profile?.positionGroup);
  const career = profile?.career ?? {};
  if (group === 'QB' || Number(career.passAtt) >= 20) {
    return [
      { key: 'passCmp', label: 'Cmp', format: (r) => formatStat(r.passCmp) },
      { key: 'passAtt', label: 'Att', format: (r) => formatStat(r.passAtt) },
      { key: 'passYd', label: 'Pass Yd', format: (r) => formatStat(r.passYd) },
      { key: 'passTd', label: 'Pass TD', format: (r) => formatStat(r.passTd) },
      { key: 'passInt', label: 'INT', format: (r) => formatStat(r.passInt) },
      { key: 'rushYd', label: 'Rush Yd', format: (r) => formatStat(r.rushYd) },
      { key: 'rushTd', label: 'Rush TD', format: (r) => formatStat(r.rushTd) },
    ];
  }
  if (group === 'RB' || Number(career.rushYd) >= Number(career.recYd)) {
    return [
      { key: 'rushAtt', label: 'Car', format: (r) => formatStat(r.rushAtt) },
      { key: 'rushYd', label: 'Rush Yd', format: (r) => formatStat(r.rushYd) },
      { key: 'rushTd', label: 'Rush TD', format: (r) => formatStat(r.rushTd) },
      { key: 'rec', label: 'Rec', format: (r) => formatStat(r.rec) },
      { key: 'recYd', label: 'Rec Yd', format: (r) => formatStat(r.recYd) },
      { key: 'recTd', label: 'Rec TD', format: (r) => formatStat(r.recTd) },
    ];
  }
  if (group === 'WR' || group === 'TE' || Number(career.rec) > 0) {
    return [
      { key: 'recTgt', label: 'Tgt', format: (r) => formatStat(r.recTgt) },
      { key: 'rec', label: 'Rec', format: (r) => formatStat(r.rec) },
      { key: 'recYd', label: 'Rec Yd', format: (r) => formatStat(r.recYd) },
      { key: 'recTd', label: 'Rec TD', format: (r) => formatStat(r.recTd) },
      { key: 'rushYd', label: 'Rush Yd', format: (r) => formatStat(r.rushYd) },
    ];
  }
  if (group === 'K' || Number(career.fga) > 0) {
    return [
      { key: 'fg', label: 'FG', format: (r) => `${r.fgm ?? 0}/${r.fga ?? 0}` },
      { key: 'totalPoints', label: 'Pts', format: (r) => formatStat(r.totalPoints) },
    ];
  }
  return [
    { key: 'tackles', label: 'Tkl', format: (r) => formatStat(r.tackles) },
    { key: 'sacks', label: 'Sck', format: (r) => formatStat(r.sacks, 1) },
    { key: 'defInt', label: 'INT', format: (r) => formatStat(r.defInt) },
  ];
}

function headlineStats(profile) {
  const group = positionGroup(profile?.position || profile?.positionGroup);
  const career = profile?.career ?? {};
  const list = [{ label: 'Games', value: formatStat(career.gamesPlayed) }];
  if (group === 'QB' || Number(career.passAtt) >= 20) {
    list.push(
      { label: 'Pass Yards', value: formatStat(career.passYd) },
      { label: 'Pass TDs', value: formatStat(career.passTd) },
      { label: 'INTs', value: formatStat(career.passInt) },
    );
  } else if (group === 'RB' || Number(career.rushYd) >= Number(career.recYd)) {
    list.push(
      { label: 'Rush Yards', value: formatStat(career.rushYd) },
      { label: 'Rush TDs', value: formatStat(career.rushTd) },
      { label: 'Rec Yards', value: formatStat(career.recYd) },
    );
  } else if (group === 'WR' || group === 'TE' || Number(career.rec) > 0) {
    list.push(
      { label: 'Receptions', value: formatStat(career.rec) },
      { label: 'Rec Yards', value: formatStat(career.recYd) },
      { label: 'Rec TDs', value: formatStat(career.recTd) },
    );
  } else if (group === 'K' || Number(career.fga) > 0) {
    list.push(
      { label: 'Field Goals', value: `${career.fgm ?? 0}/${career.fga ?? 0}` },
      { label: 'Points', value: formatStat(career.totalPoints) },
    );
  } else {
    list.push(
      { label: 'Tackles', value: formatStat(career.tackles) },
      { label: 'Sacks', value: formatStat(career.sacks, 1) },
      { label: 'INTs', value: formatStat(career.defInt) },
    );
  }
  return list;
}

function formatGameStatLine(entry, group) {
  if (group === 'QB' || Number(entry.passing_attempts) >= 5) {
    return `${entry.passing_completions ?? 0}/${entry.passing_attempts ?? 0}, ${entry.passing_yards ?? 0} pass yd, ${entry.passing_touchdowns ?? 0} TD`;
  }
  if (group === 'RB' || Number(entry.rushing_attempts) > 0) {
    return `${entry.rushing_attempts ?? 0} car, ${entry.rushing_yards ?? 0} rush yd, ${entry.receptions ?? 0} rec, ${entry.receiving_yards ?? 0} rec yd`;
  }
  if (group === 'WR' || group === 'TE' || Number(entry.receptions) > 0) {
    return `${entry.receptions ?? 0}/${entry.receiving_targets ?? 0} tgt, ${entry.receiving_yards ?? 0} yd, ${entry.receiving_touchdowns ?? 0} TD`;
  }
  if (group === 'K' || Number(entry.field_goal_attempts) > 0) {
    return `FG ${entry.field_goals_made ?? 0}/${entry.field_goal_attempts ?? 0}, ${entry.total_points ?? 0} pts`;
  }
  return `${entry.total_tackles ?? 0} tkl, ${entry.defensive_sacks ?? 0} sck, ${entry.defensive_interceptions ?? 0} int`;
}

export default function HistoricalPlayerProfile({
  bdlPlayerId,
  initialSeason = null,
  backLabel = 'Statistics',
  onBack,
  onViewGameStats = null,
}) {
  const { darkMode } = useTheme();
  const [profileState, setProfileState] = useState({ id: null, status: 'loading', data: null, error: null });
  const [phaseTab, setPhaseTab] = useState('regular');
  const [selectedLogSeason, setSelectedLogSeason] = useState(initialSeason);
  const [gameLogState, setGameLogState] = useState({ key: null, status: 'idle', games: [], error: null });

  useEffect(() => {
    if (!bdlPlayerId) return undefined;
    const controller = new AbortController();
    getHistoricalPlayer(bdlPlayerId, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setProfileState({ id: bdlPlayerId, status: 'ready', data: payload, error: null });
        if (initialSeason && payload?.seasons?.some((s) => s.season === initialSeason)) {
          setSelectedLogSeason(initialSeason);
        } else if (payload?.seasons?.[0]?.season) {
          setSelectedLogSeason(payload.seasons[0].season);
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setProfileState({
          id: bdlPlayerId,
          status: 'error',
          data: null,
          error: error?.message || 'Player history is unavailable.',
        });
      });
    return () => controller.abort();
  }, [bdlPlayerId, initialSeason]);

  const activeState = profileState.id === bdlPlayerId
    ? profileState
    : { status: 'loading', data: null, error: null };

  const profile = activeState.data;
  const primaryTeam = profile?.team || '';
  const teamTheme = primaryTeam ? getTeamVisualTheme(primaryTeam, darkMode, { logoSide: 'end' }) : null;
  const teamColor = getLegibleTeamColor(teamTheme?.primary, darkMode);
  const logoUrl = primaryTeam ? getNflTeamLogoUrl(teamTheme?.logoKey ?? primaryTeam.toLowerCase()) : null;
  const columns = useMemo(() => resolveStatColumns(profile), [profile]);
  const careerCards = useMemo(() => (profile ? headlineStats(profile) : []), [profile]);
  const visibleSeasons = phaseTab === 'postseason'
    ? (profile?.postseasonSeasons ?? [])
    : (profile?.seasons ?? []);

  const logKey = bdlPlayerId && selectedLogSeason ? `${bdlPlayerId}:${selectedLogSeason}` : null;
  const activeLog = gameLogState.key === logKey ? gameLogState : null;

  const loadSeasonLog = async (year) => {
    if (!year || !bdlPlayerId) return;
    setSelectedLogSeason(year);
    const key = `${bdlPlayerId}:${year}`;
    setGameLogState({ key, status: 'loading', games: [], error: null });
    try {
      const payload = await getHistoricalPlayerGameLog(bdlPlayerId, year);
      setGameLogState({
        key,
        status: 'ready',
        games: Array.isArray(payload?.games) ? payload.games : [],
        error: null,
      });
    } catch (error) {
      setGameLogState({
        key,
        status: 'error',
        games: [],
        error: error?.message || 'Game log data is unavailable right now.',
      });
    }
  };

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-1.5 text-sm font-semibold min-h-[44px]"
      style={{ color: 'var(--color-accent)' }}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
      {backLabel}
    </button>
  );

  if (activeState.status === 'loading') {
    return (
      <div className="statistics-detail-page space-y-4">
        {backButton}
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm" role="status" style={{ color: 'var(--color-label-secondary)' }}>
          <Spinner size="md" style={{ color: 'var(--color-accent)' }} />
          <span>Loading player history…</span>
        </div>
      </div>
    );
  }

  if (activeState.status === 'error' || !profile) {
    return (
      <div className="statistics-detail-page space-y-4">
        {backButton}
        <div className="py-12 text-center text-sm" style={{ color: 'var(--color-label-secondary)' }}>
          {activeState.error || 'Player history is unavailable.'}
        </div>
      </div>
    );
  }

  const yearsSpan = profile.firstSeason === profile.lastSeason
    ? String(profile.firstSeason)
    : `${profile.firstSeason}–${profile.lastSeason}`;
  const metaParts = [
    yearsSpan,
    profile.teams?.length ? profile.teams.join(', ') : null,
    profile.jerseyNumber ? `#${profile.jerseyNumber}` : null,
    profile.height || null,
    profile.weight || null,
    profile.college || null,
  ].filter(Boolean);

  return (
    <div className="statistics-detail-page space-y-5">
      {backButton}

      <section
        className="statistics-player-hero"
        style={{
          background: teamTheme?.gradient || 'var(--color-bg-secondary)',
          '--statistics-hero-accent': teamTheme?.borderColor ?? 'var(--color-accent)',
          '--statistics-hero-fg': teamTheme?.gradientForeground ?? 'var(--color-label)',
          '--statistics-hero-muted': teamTheme?.gradientMuted ?? 'var(--color-label-secondary)',
          '--statistics-hero-subtle': teamTheme?.gradientSubtle ?? 'var(--color-fill-secondary)',
        }}
      >
        {logoUrl && (
          <img src={logoUrl} alt="" className="statistics-player-hero__watermark" aria-hidden="true" />
        )}
        <div className="statistics-player-hero__inner">
          <div className="statistics-player-hero__avatar-stack">
            <div className="statistics-player-hero__avatar statistics-player-hero__avatar-fallback">
              {getCompanionInitials(profile.name)}
            </div>
            <span className="statistics-player-hero__position">
              {profile.position || profile.positionGroup || '-'}
            </span>
          </div>

          <div className="statistics-player-hero__body">
            <div className="statistics-player-hero__identity-row">
              <h1 className="statistics-player-hero__name">{profile.name}</h1>
            </div>
            <div className="statistics-player-hero__meta">
              {metaParts.map((item) => (
                <span key={item} className="statistics-player-hero__meta-item">{item}</span>
              ))}
            </div>
            <div className="statistics-player-hero__pills">
              <span className="statistics-player-hero__pill">{yearsSpan}</span>
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Career totals">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {careerCards.map((card) => (
            <div
              key={card.label}
              className="rounded-xl px-4 py-3"
              style={{
                background: 'var(--color-bg-secondary)',
                border: '1px solid var(--color-separator)',
              }}
            >
              <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-label-secondary)' }}>
                {card.label}
              </div>
              <div className="mt-1 text-2xl font-bold font-display" style={{ color: teamColor?.color ?? 'var(--color-label)' }}>
                {card.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-label="Career seasons">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold font-display tracking-wide" style={{ color: 'var(--color-label)' }}>
            Season totals
          </h2>
          {profile.postseasonSeasons?.length > 0 && (
            <div className="inline-flex rounded-lg p-1 gap-1" style={{ background: 'var(--color-fill)' }} role="tablist">
              {[
                { id: 'regular', label: 'Regular season' },
                { id: 'postseason', label: 'Postseason' },
              ].map((tab) => {
                const active = phaseTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPhaseTab(tab.id)}
                    className="px-3 min-h-[36px] rounded-md text-xs font-semibold transition-colors"
                    style={{
                      background: active ? 'var(--color-signature)' : 'transparent',
                      color: active ? 'var(--color-signature-fg)' : 'var(--color-label-secondary)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="rounded-xl overflow-x-auto"
          style={{
            background: 'var(--color-bg-secondary)',
            border: '1px solid var(--color-separator)',
          }}
        >
          <div
            role="table"
            aria-label={`${profile.name} ${phaseTab} seasons`}
            className="min-w-[540px]"
          >
            <div
              role="row"
              className="grid items-center px-3 py-2 text-xs font-semibold uppercase tracking-wide sticky top-[-16px] lg:top-[-24px] z-10"
              style={{
                background: 'var(--color-bg-secondary)',
                borderBottom: '1px solid var(--color-separator)',
                color: 'var(--color-label-secondary)',
                gridTemplateColumns: `4.5rem 4rem 3rem repeat(${columns.length}, minmax(3.5rem, 1fr)) 5.5rem`,
              }}
            >
              <div role="columnheader">Year</div>
              <div role="columnheader">Team</div>
              <div role="columnheader" className="text-right">GP</div>
              {columns.map((col) => (
                <div key={col.key} role="columnheader" className="text-right">{col.label}</div>
              ))}
              <div role="columnheader" className="text-right">Games</div>
            </div>
            <div role="rowgroup">
              {visibleSeasons.map((entry) => (
                <div
                  key={`${entry.season}-${entry.postseason ? 'post' : 'reg'}`}
                  role="row"
                  className="grid items-center px-3 py-2.5 text-sm"
                  style={{
                    borderBottom: '1px solid var(--color-separator)',
                    color: 'var(--color-label)',
                    gridTemplateColumns: `4.5rem 4rem 3rem repeat(${columns.length}, minmax(3.5rem, 1fr)) 5.5rem`,
                  }}
                >
                  <div role="cell" className="font-semibold">{entry.season}</div>
                  <div role="cell" style={{ color: 'var(--color-label-secondary)' }}>{entry.team || '—'}</div>
                  <div role="cell" className="text-right">{entry.gamesPlayed}</div>
                  {columns.map((col) => (
                    <div key={col.key} role="cell" className="text-right tabular-nums">
                      {col.format(entry)}
                    </div>
                  ))}
                  <div role="cell" className="text-right">
                    {!entry.postseason && (
                      <button
                        type="button"
                        onClick={() => loadSeasonLog(entry.season)}
                        className="text-xs font-semibold px-2 py-1 rounded min-h-[32px]"
                        style={{ color: 'var(--color-accent)' }}
                      >
                        Log
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {selectedLogSeason && (
        <section className="space-y-3" aria-label="Season game log">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold font-display tracking-wide" style={{ color: 'var(--color-label)' }}>
              {selectedLogSeason} Game log
            </h2>
            {(!activeLog || activeLog.status === 'idle') && (
              <button
                type="button"
                onClick={() => loadSeasonLog(selectedLogSeason)}
                className="px-3 min-h-[44px] rounded-lg text-sm font-semibold"
                style={{
                  background: 'var(--color-fill)',
                  color: 'var(--color-accent)',
                }}
              >
                Load {selectedLogSeason} game log
              </button>
            )}
          </div>

          {activeLog?.status === 'loading' && (
            <div className="py-6 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--color-label-secondary)' }}>
              <Spinner size="sm" style={{ color: 'var(--color-accent)' }} />
              <span>Loading game log…</span>
            </div>
          )}

          {activeLog?.status === 'error' && (
            <p className="py-4 text-center text-sm" style={{ color: 'var(--color-label-secondary)' }}>
              {activeLog.error}
            </p>
          )}

          {activeLog?.status === 'ready' && (
            activeLog.games.length === 0 ? (
              <p className="py-4 text-center text-sm" style={{ color: 'var(--color-label-secondary)' }}>
                No regular-season game rows recorded for {selectedLogSeason}.
              </p>
            ) : (
              <div
                className="rounded-xl divide-y"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-separator)',
                }}
              >
                {activeLog.games.map((entry, idx) => {
                  const game = entry.game ?? {};
                  const week = game.week ?? idx + 1;
                  const home = game.home_team?.abbreviation ?? '';
                  const away = game.visitor_team?.abbreviation ?? '';
                  const matchup = home && away ? `${away} @ ${home}` : `Week ${week}`;
                  const canOpen = Boolean(onViewGameStats && game.id && isFinalGame(game));
                  return (
                    <div key={`${game.id ?? idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <span className="font-semibold" style={{ color: 'var(--color-label)' }}>
                          Week {week} · {matchup}
                        </span>
                        <div className="text-xs" style={{ color: 'var(--color-label-secondary)' }}>
                          {formatGameStatLine(entry, positionGroup(profile.position))}
                        </div>
                      </div>
                      {canOpen && (
                        <button
                          type="button"
                          onClick={() => onViewGameStats({
                            id: String(game.id),
                            season: game.season ?? selectedLogSeason,
                            phase: 'regular',
                            week: game.week,
                            section: 'overview',
                          })}
                          className="text-xs font-semibold min-h-[36px] px-2"
                          style={{ color: 'var(--color-accent)' }}
                        >
                          Box score
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
}
