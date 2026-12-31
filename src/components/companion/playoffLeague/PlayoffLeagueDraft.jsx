import { useMemo } from 'react';
import { buildDraftOrder, buildDraftRounds } from '../../../utils/playoffLeague/playoffLeagueModel.js';
import Section from '../../ui/Section.jsx';
import { PlayoffPlayerRow, PlayoffTeamAvatar } from './PlayoffLeagueParts.jsx';
import { formatDraftStart } from './playoffLeagueViews.js';

const STATUS_LABELS = { pre_draft: 'Not started', drafting: 'Live', paused: 'Paused', complete: 'Complete' };

function formatPickTimer(seconds) {
  const value = Number(seconds);
  if (!(value > 0)) return 'No limit';
  if (value < 60) return `${value} sec`;
  if (value < 3600) return `${Math.round((value / 60) * 10) / 10} min`;
  return `${Math.round((value / 3600) * 10) / 10} hr`;
}

export default function PlayoffLeagueDraft({ draft, picks, teams, players, onOpenPlayer }) {
  const live = draft?.status === 'drafting' || draft?.status === 'paused';
  const rounds = useMemo(() => {
    const list = buildDraftRounds(picks, teams);
    // The newest pick leads while the draft runs.
    return live ? list.reverse().map((round) => ({ ...round, picks: [...round.picks].reverse() })) : list;
  }, [live, picks, teams]);
  const order = useMemo(() => buildDraftOrder(draft, teams), [draft, teams]);
  const teamCount = Number(draft?.settings?.teams) || teams.length;
  const facts = [
    ['Status', STATUS_LABELS[draft?.status] ?? 'Not started'],
    ['Starts', formatDraftStart(draft?.start_time) ?? 'Not set'],
    ['Rounds', draft?.settings?.rounds ?? '—'],
    ['Pick time', formatPickTimer(draft?.settings?.pick_timer)],
  ];

  return (
    <>
      <dl className="playoff-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="gs-text-meta">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {rounds.map(({ round, picks: roundPicks }) => (
        <Section key={round} title={`Round ${round}`}>
          <ol className="playoff-list">
            {roundPicks.map((pick) => (
              <li key={pick.pickNo} className={pick.team?.isMine ? 'is-mine' : undefined}>
                <PlayoffPlayerRow
                  playerId={pick.playerId}
                  players={players}
                  metadata={pick.metadata}
                  meta={[pick.team?.name]}
                  leading={<span className="playoff-rank">{`${round}.${String(pick.pickNo - (round - 1) * teamCount).padStart(2, '0')}`}</span>}
                  onOpenPlayer={onOpenPlayer}
                />
              </li>
            ))}
          </ol>
        </Section>
      ))}
      {rounds.length === 0 && (
        <Section title="Draft order" meta={order ? null : 'Not set'}>
          <ol className="playoff-list">
            {(order ?? teams.map((team) => ({ slot: null, team }))).map(({ slot, team }, index) => (
              <li key={slot ?? team.rosterId} className={`playoff-team${team?.isMine ? ' is-mine' : ''}`}>
                <div className="playoff-team__summary">
                  {slot && <span className="playoff-rank">{slot}</span>}
                  <PlayoffTeamAvatar team={team ?? { name: `Pick ${index + 1}` }} />
                  <strong>{team?.name ?? 'Open spot'}</strong>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}
