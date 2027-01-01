import { el, block, link, playerLabel, points, request, row } from './ui.js';

const tabs = { scores: 'Scores', matchups: 'Matchups', rosters: 'Rosters', standings: 'Standings' };

const params = new URLSearchParams(location.search);
const view = Object.hasOwn(tabs, params.get('view')) ? params.get('view') : 'scores';
let league = params.get('league');
const section = document.querySelector('section');
const title = document.querySelector('h1');
const refresh = document.querySelector('.meta-action');
const notice = document.querySelector('#notice');
const timestamp = document.querySelector('#time');
const showNotice = text => notice.replaceChildren(...(text ? [block('notice', text)] : []));
const page = (name, id = league, team) => '?' + new URLSearchParams({
  view: name, ...(id && { league: id }), ...(team && { team }),
});

function navigation() {
  document.querySelector('nav').replaceChildren(...Object.entries(tabs).map(([key, text]) =>
    key === view ? el('b', text) : link(text, page(key))));
}

function score(a, b, status, detail, live) {
  const state = el('span', status);
  if (live) state.className = 'live';
  return block('score', el('span', a[0]), el('b', a[1] ?? '–'),
    el('span', b[0]), el('b', b[1] ?? '–'), el('small', state, el('br'), detail));
}

function scores({ games }) {
  if (!games.length) return el('p', 'No games scheduled.');
  const columns = [el('div'), el('div')];
  const groups = { live: 'In progress', final: 'Final', upcoming: 'Upcoming' };
  let first = true;
  for (const [state, heading] of Object.entries(groups)) {
    const group = games.filter(game => game.state === state);
    if (!group.length) continue;
    const column = columns[first ? 0 : 1];
    column.append(el('h2', heading));
    for (const g of group) {
      column.append(score([g.away, g.awayScore], [g.home, g.homeScore], g.status, g.detail, state === 'live'));
    }
    first = false;
  }
  return block(columns[1].children.length ? 'pair' : '', ...columns);
}

function matchups({ teams, myTeamId }) {
  const list = el('div');
  const seen = new Set();
  const byId = new Map(teams.map(t => [t.id, t]));
  for (const team of teams) {
    if (seen.has(team.id)) continue;
    const opponent = byId.get(team.opponentId);
    seen.add(team.id);
    if (opponent) seen.add(opponent.id);
    if (!opponent) {
      list.append(row(team.name, 'No opponent'));
      continue;
    }
    const mine = myTeamId && [team.id, opponent.id].includes(myTeamId);
    list.append(score([team.name, points(team.score)], [opponent.name, points(opponent.score)],
      mine ? 'My matchup' : '', link('Roster', page('rosters', league, team.id)), false));
  }
  return list;
}

function standings({ teams }) {
  return el('div', el('h2', 'Team · Record · Points for'), ...teams.map((t, i) =>
    row(link((i + 1) + '. ' + t.name, page('rosters', league, t.id)),
      el('span', el('b', [t.wins, t.losses, t.ties || null].filter(n => n != null).join('–')),
        '  ', points(t.pointsFor)))));
}

function rosters({ teams, myTeamId }) {
  const selected = params.get('team') ?? myTeamId;
  const team = teams.find(t => String(t.id) === String(selected)) ?? teams[0];
  const list = el('div');
  const picker = el('select');
  picker.setAttribute('aria-label', 'Team');
  for (const t of teams) picker.add(new Option(t.name, t.id, false, t === team));
  picker.onchange = () => { location.href = page('rosters', league, picker.value); };
  list.append(picker, el('h2', 'Roster'));
  for (const p of team.players ?? []) list.append(row(playerLabel(p.slot ?? '', p), points(p.points)));
  if (!team.players?.length) list.append(el('p', 'No players on this roster.'));
  return list;
}

// ESPN can refuse the server while it still answers browsers.
async function loadScores() {
  try {
    return await request('/api/lite/scores');
  } catch (error) {
    try {
      const { espnScores } = await import('./espn.js');
      return await espnScores();
    } catch {
      throw error;
    }
  }
}

const views = { scores, matchups, standings, rosters };
async function load(message = '') {
  section.inert = true;
  refresh.disabled = true;
  showNotice('Loading…');
  try {
    if (view !== 'scores' && !league) {
      const { chooseLeague } = await import('./fantasy.js');
      const choice = await chooseLeague(view, page, params.has('choose'));
      if (choice instanceof Node) {
        section.replaceChildren(choice);
        showNotice('');
        return;
      }
      league = choice;
      navigation();
    }
    const data = view === 'scores' ? await loadScores()
      : await request('/api/lite/leagues/' + encodeURIComponent(league) + '?view=' + view);
    const updated = new Date(data.updatedAt ?? Date.now());
    const week = data.week ? 'Week ' + data.week : '';
    document.querySelector('#week').textContent = week;
    document.querySelector('.label').textContent = data.name || updated.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    timestamp.textContent = 'Updated ' + updated.toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    });
    refresh.hidden = false;
    title.textContent = tabs[view] ?? 'Rosters';
    if (view === 'scores') title.textContent = 'NFL scores';
    showNotice(message);
    section.replaceChildren(view !== 'scores' && !data.teams.length
      ? el('p', 'No teams available.') : views[view](data));
    if (view !== 'scores') section.append(link('Change league', page(view, null) + '&choose=1'));
  } catch (error) {
    showNotice(error.status === 401 ? 'Sign in to view your league.' :
      error.status ? error.message : 'Could not refresh. Check your connection and try again.');
    if (!timestamp.textContent && view !== 'scores') {
      section.replaceChildren(link('Change league', page(view, null) + '&choose=1'));
    }
  } finally {
    section.inert = false;
    refresh.disabled = false;
  }
}

navigation();
title.textContent = view === 'scores' ? 'NFL scores' : tabs[view];
refresh.onclick = () => load();
load();
