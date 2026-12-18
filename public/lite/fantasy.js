import { el, link } from './ui.js';

export function chooseLeague(view, page, choose) {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem('sleeper_state_v1'));
  } catch { /* Direct ID entry also works with browser storage disabled. */ }
  const defaultId = saved?.selectedLeagueId ?? saved?.league?.league_id;
  if (!choose && defaultId) return String(defaultId);
  const list = el('div', el('h2', 'Choose a league'));
  const leagues = new Map();
  for (const entry of [saved?.league, ...(saved?.leagues ?? []), ...Object.values(saved?.leaguesBySeason ?? {}).flat()]) {
    if (entry?.league_id) leagues.set(entry.league_id, entry);
  }
  for (const [id, entry] of leagues) {
    list.append(el('div', link([entry.name, entry.season].filter(Boolean).join(' · ') || id, page(view, id))));
  }
  const input = el('input');
  input.inputMode = 'numeric';
  input.pattern = '[0-9]{1,24}';
  input.required = true;
  const submit = el('button', 'Open');
  submit.className = 'primary';
  const form = el('form', el('label', 'Sleeper league ID', input), submit);
  form.onsubmit = event => {
    event.preventDefault();
    location.href = page(view, input.value);
  };
  list.append(form);
  return list;
}
