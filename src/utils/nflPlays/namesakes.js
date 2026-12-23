// namesakes.js — tells apart teammates the gamebook could write the same way.
//
// The gamebook shortens a first name to the letters that set the player apart
// from the teammates dressed that day: "Bi.Robinson" and "Br.Robinson" while
// ATL's Bijan and Brian Robinson both play, plain "B.Robinson" once Brian is
// out. So a bare initial that fits two rostered teammates still has one owner,
// and two pieces of evidence name them:
//
// 1. Spelling. A player this game writes with a longer prefix ("Av.Terrell")
//    is not the one it writes "A.Terrell".
// 2. The week's stat lines, once the game is final. A teammate with no line
//    while the other has one was not in the game, and one with no defensive
//    stat did not make the tackle. During a game a line can trail the play, so
//    a missing stat proves nothing.
//
// With neither, the name stays ambiguous. Nothing here guesses from a depth
// chart or a roster status: both name players who did not play.
//
// Fantasy surfaces index only the players they care about, so a namesake who is
// not one of them (`findNamesakes`) is carried beside the index. He is never
// credited; he only stops a starter from taking his plays.

const SUFFIX = /\s+(?:Jr\.?|Sr\.?|II|III|IV|V)$/i;
const letters = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

const fits = (first, prefix) => first.startsWith(prefix) || prefix.startsWith(first);

/** `{ first, rest }` in bare letters: "A.J. Terrell Jr." → aj / terrell. */
function splitName(name) {
  const [first = '', ...rest] = String(name ?? '').trim().replace(SUFFIX, '').split(/\s+/);
  return { first: letters(first), rest: letters(rest.join('')) };
}

/** "Av.Terrell" → `{ prefix: 'av', rest: 'terrell' }`; null for a full name ("C.J. Stroud"). */
export function readWrittenName(name) {
  const match = /^([A-Za-z]{1,5})\.\s?([A-Za-z].*)$/.exec(String(name ?? '').trim());
  if (!match || /^[A-Z]\./.test(match[2])) return null;
  return { prefix: letters(match[1]), rest: letters(match[2].replace(SUFFIX, '')) };
}

/** Surname → the prefixes longer than an initial that these texts write it with. */
export function collectWrittenPrefixes(texts) {
  const bySurname = new Map();
  (texts ?? []).forEach((text) => {
    for (const [, prefix, surname] of String(text ?? '').matchAll(/(?<![A-Za-z.])([A-Z][A-Za-z]{1,4})\.\s?((?:St\. ?)?[A-Z][A-Za-z'’-]+)/g)) {
      const key = letters(surname);
      if (!bySurname.has(key)) bySurname.set(key, new Set());
      bySurname.get(key).add(letters(prefix));
    }
  });
  return bySurname;
}

/**
 * What a weekly stat line shows its player did: `{ played, offense, defense }`.
 * `defense` includes special-teams tackles, which the same names carry.
 */
export function readAppearance(line) {
  const keys = Object.entries(line ?? {})
    .filter(([key, value]) => Number(value) > 0 && !/^(?:pos_rank|rank|tm_|pts_|gms_active|week$|season$)/.test(key))
    .map(([key]) => key);
  return {
    played: keys.length > 0,
    offense: keys.some((key) => /^(?:pass|rush|rec|fum)(?:_|$)/.test(key)),
    defense: keys.some((key) => /^(?:idp|st)_(?!snp)/.test(key)),
  };
}

/**
 * For each subject, the teammates with the same surname, whatever the initial.
 * `entries` are `{ id, name, team, position }`.
 */
export function findNamesakes(subjects, entries) {
  const keyOf = ({ name, team }) => {
    const { first, rest } = splitName(name);
    return first && rest && team ? `${team}|${rest}` : null;
  };
  const wanted = new Set((subjects ?? []).map(keyOf).filter(Boolean));
  const groups = new Map();
  (entries ?? []).forEach((entry) => {
    const key = keyOf(entry);
    if (!wanted.has(key)) return;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  });
  return new Map((subjects ?? []).flatMap((subject) => {
    const others = (groups.get(keyOf(subject)) ?? []).filter((entry) => String(entry.id) !== String(subject.id));
    return others.length ? [[subject.id, others]] : [];
  }));
}

/** Every entry who shares a subject's surname, by surname, on any team. */
export function groupBySurname(subjects, entries) {
  const groups = new Map((subjects ?? []).map((subject) => [splitName(subject.name).rest, []]));
  (entries ?? []).forEach((entry) => { groups.get(splitName(entry.name).rest)?.push(entry); });
  return groups;
}

/**
 * Whether a teammate outside the index owns this first name or prefix, so a
 * surname fallback must not give it to `record` ("M.Jones" is NE's Marcus
 * Jones, not the one indexed Jones).
 */
export function belongsToNamesake(nameIndex, record, writtenName) {
  const first = readWrittenName(writtenName)?.prefix ?? splitName(writtenName).first;
  return Boolean(first) && (nameIndex?.namesakes?.get?.(record?.id) ?? [])
    .some((entry) => fits(splitName(entry.name).first, first));
}

/**
 * The index for one game, with what its texts and the week's lines show.
 * `teams` are the game's two teams in the index's spelling. Pass
 * `appearanceOf` only for a finished game.
 */
export function withNamesakeEvidence(nameIndex, { texts = null, teams = null, appearanceOf = null } = {}) {
  if (!nameIndex) return nameIndex;
  return {
    ...nameIndex,
    ...(teams ? { gameTeams: teams.filter(Boolean) } : {}),
    ...(texts ? { writtenPrefixes: collectWrittenPrefixes(texts) } : {}),
    ...(appearanceOf ? { appearanceOf } : {}),
  };
}

/**
 * The one of `records` a written name means, or null.
 *
 * A single record is kept unless the evidence gives the name to a namesake
 * outside the index; several need the evidence to leave exactly one. `credit`
 * is the kind of credit the name carries: 'offense', 'defense', or null.
 */
export function pickNamesake(nameIndex, records, writtenName, { credit = null, prefer = null } = {}) {
  const written = readWrittenName(writtenName);
  if (!written) return records.length === 1 ? records[0] : null;

  const outside = [...new Map(records.flatMap((record) => nameIndex?.namesakes?.get?.(record.id) ?? [])
    .filter((entry) => !records.some((record) => String(record.id) === String(entry.id)))
    .map((entry) => [String(entry.id), entry])).values()]
    .filter((entry) => fits(splitName(entry.name).first, written.prefix));
  if (records.length === 1 && !outside.length) return records[0];

  let pool = [...records, ...outside];
  // "A.St. Brown" is Amon-Ra St. Brown, never Aamaris Brown.
  const narrow = (test) => {
    const kept = pool.filter(test);
    if (kept.length) pool = kept;
  };
  narrow((record) => splitName(record.name).rest === written.rest);
  if (prefer) narrow(prefer);

  const appearanceOf = nameIndex?.appearanceOf;
  if (appearanceOf) narrow((record) => appearanceOf(record.id)?.played);

  // A longer prefix that fits an opponent may be his, so it proves nothing.
  const team = records[0]?.team;
  const opponents = [...(nameIndex?.sameSurname?.get?.(written.rest) ?? nameIndex?.meta?.values?.() ?? [])]
    .filter((entry) => entry.team && entry.team !== team && nameIndex?.gameTeams?.includes(entry.team))
    .map((entry) => splitName(entry.name))
    .filter(({ rest }) => rest === written.rest);
  const longer = [...(nameIndex?.writtenPrefixes?.get?.(written.rest) ?? [])].filter((prefix) => prefix.length > written.prefix.length
    && !opponents.some(({ first }) => first.startsWith(prefix)));
  const firsts = new Map(pool.map((record) => [record, splitName(record.name).first]));
  const spelledLonger = new Set(longer.flatMap((prefix) => {
    const owners = pool.filter((record) => firsts.get(record).startsWith(prefix));
    return owners.length === 1 ? owners : [];
  }));
  narrow((record) => !spelledLonger.has(record));

  if (appearanceOf && credit) narrow((record) => appearanceOf(record.id)?.[credit]);

  if (records.length === 1) return pool.includes(records[0]) ? records[0] : null;
  return pool.length === 1 && records.includes(pool[0]) ? pool[0] : null;
}
