import { useState } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { getCompanionInitials } from '../../../utils/companionAssetVisuals.js';
import { getPlayerAvailabilityStatus } from '../../../utils/playerAvailabilityStatus.js';
import { formatPlayoffPoints } from '../../../utils/playoffLeague/playoffLeagueScores.js';
import { toPlayoffPlayer } from '../../../utils/playoffLeague/playoffLeagueModel.js';
import Section from '../../ui/Section.jsx';
import { SkeletonCard } from '../../ui/Skeleton.jsx';
import CompanionPlayerRow, { CompanionPlayerMetric } from '../CompanionPlayerRow.jsx';
import PlayerStatusBadge from '../PlayerStatusBadge.jsx';
import { formatPlayerGame } from './playoffLeagueViews.js';

export function PlayoffTeamAvatar({ team }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const url = team?.avatarUrl;
  return (
    <span className="playoff-team-avatar" aria-hidden="true">
      {url && failedUrl !== url
        ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailedUrl(url)} />
        : getCompanionInitials(team?.name)}
    </span>
  );
}

/** The shared player row with this league's defaults: photo, NFL team gradient, and logo. */
export function PlayoffPlayerRow({ playerId, players, metadata = null, meta = [], leading = null, columns = null, onOpenPlayer }) {
  const { darkMode } = useTheme();
  if (!players && !metadata) return <SkeletonCard height="68px" />;
  const player = toPlayoffPlayer(playerId, players, metadata);
  const isDefense = player.position === 'DEF';
  const status = getPlayerAvailabilityStatus(player.record);
  const template = [
    leading != null && 'auto', 'auto', 'minmax(0, 1fr)', !isDefense && 'auto', columns && 'auto',
  ].filter(Boolean).join(' ');
  return (
    <CompanionPlayerRow
      player={player}
      darkMode={darkMode}
      leading={leading}
      positionPlacement="identity"
      showAccentRail={false}
      useTeamLogoAsAvatar={isDefense}
      showTeamLogo={!isDefense}
      metaSegments={[
        player.team ?? 'Free agent',
        status && <PlayerStatusBadge key="status" status={status} compact />,
        ...meta,
      ]}
      columns={columns}
      gridTemplate={template}
      onClick={isDefense || !player.record ? null : () => onOpenPlayer?.(player.sleeperId)}
      className="playoff-player-row"
      dataTestId="playoff-player-row"
    />
  );
}

/** One lineup player. With round scores, the row adds the game and points. */
function LineupPlayer({ playerId, playerRows, players, onOpenPlayer }) {
  const score = playerRows?.get(playerId);
  const game = score && formatPlayerGame(score);
  return (
    <PlayoffPlayerRow
      playerId={playerId}
      players={players}
      onOpenPlayer={onOpenPlayer}
      meta={game ? [score.state === 'live' ? <span key="game" className="playoff-live">{game}</span> : game] : []}
      columns={score ? [<CompanionPlayerMetric key="points" label="PTS" value={formatPlayoffPoints(score.points)} />] : null}
    />
  );
}

export function PlayoffLineup({ team, players, onOpenPlayer, headingAs = 'h2' }) {
  const shared = { playerRows: team.playerRows, players, onOpenPlayer };
  return (
    <div className="playoff-lineup">
      <Section title="Starters" headingAs={headingAs}>
        <ul className="playoff-lineup__list">
          {team.starters.map(({ slot, playerId }, index) => (
            <li key={`${slot}-${index}`}>
              <span className="playoff-lineup__slot">{slot}</span>
              {playerId
                ? <LineupPlayer playerId={playerId} {...shared} />
                : <span className="playoff-lineup__empty">Empty</span>}
            </li>
          ))}
        </ul>
      </Section>
      {team.bench.length > 0 && (
        <Section title="Bench" headingAs={headingAs}>
          <ul className="playoff-lineup__list">
            {team.bench.map((playerId) => (
              <li key={playerId}>
                <span className="playoff-lineup__slot">BN</span>
                <LineupPlayer playerId={playerId} {...shared} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
