import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import PlayerMatchupBreakdown from '../../../src/components/companion/PlayerMatchupBreakdown.jsx';
import { applyDefender, applyPosition, buildFixture } from './fixtures.js';

const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.classList.add('dark');
const fixture = buildFixture({
  phase: params.get('phase') ?? 'pregame',
  source: params.get('source') ?? 'balldontlie',
  bench: params.get('bench') !== '0',
  bdl: params.get('bdl') !== '0',
  sparse: params.get('sparse') === '1',
  dip: params.get('dip') === '1',
});
// ?position=QB|RB|TE features that position instead of the receiver.
if (params.get('position')) applyPosition(fixture, params.get('position'));
// ?week=bye or unknown removes this week's opponent.
if (params.get('week')) fixture.props.enrichedPlayer = { ...fixture.props.enrichedPlayer, oppTeam: params.get('week') === 'bye' ? 'BYE' : null };
// ?status=Q tags the player with an injury designation.
if (params.get('status')) fixture.props.enrichedPlayer = { ...fixture.props.enrichedPlayer, availabilityStatus: params.get('status') };
// ?defense=1 lists the player as Sleeper lists a team defense: no full_name.
if (params.get('defense') === '1') {
  const { playerId } = fixture.props;
  fixture.sleeper.players[playerId] = { first_name: 'Cincinnati', last_name: 'Bengals', position: 'DEF', team: 'CIN' };
}
// ?defender=returns|dst|lb plays a full defensive season instead; ?opener=1 has no games yet.
if (params.get('defender')) applyDefender(fixture, params.get('defender'), { opener: params.get('opener') === '1' });
fixture.timelineDelay = Number(params.get('timelineDelay')) || 0;
globalThis.__drilldownHarness = fixture;
// Callbacks are recorded so the spec can assert they fired.
window.__drilldownEvents = [];
const record = name => (...args) => window.__drilldownEvents.push({ name, args });

createRoot(document.getElementById('root')).render(
  <PlayerMatchupBreakdown
    {...fixture.props}
    onClose={record('close')}
    onViewStats={record('viewStats')}
    onViewBenchPlayer={record('viewBench')}
    onViewScheduleGame={record('viewScheduleGame')}
    // ?scores=1 mounts it as Fantasy Matchups does, with a Statistics Scores target.
    onViewScoresGame={params.get('scores') === '1' ? record('viewScoresGame') : null}
    onOpenInjuries={record('openInjuries')}
  />,
);
