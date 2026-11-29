// ── Scout prospect search records ──────────────────────────────────────────
// Indexes the local 2026 rookie prospect board (`ROOKIES_2026`) so users can
// jump straight to Scout by prospect name, school, or position with zero
// network cost.

import { ROOKIES_2026 } from '../../../data/rookies.js';
import { tokenizeText } from '../tokenIndex.js';
import { KIND_PROSPECT, makeRecord, nameTokens } from './record.js';

function prospectWeight(rank) {
  const numeric = Number(rank);
  if (!Number.isFinite(numeric) || numeric <= 0) return 12;
  // Slightly below active NFL star weights so established NFL players win ties,
  // while top prospects still rank high on direct name/school queries.
  return Math.max(10, 48 - Math.floor(numeric / 12));
}

export function buildProspectRecords(prospects = ROOKIES_2026) {
  if (!Array.isArray(prospects) || !prospects.length) return [];

  const records = [];
  for (const prospect of prospects) {
    const name = String(prospect?.name ?? '').trim();
    if (!name || prospect?.id == null) continue;

    const pos = String(prospect.position ?? prospect.pos ?? '').trim().toUpperCase();
    const posGroup = String(prospect.positionGroup ?? '').trim().toUpperCase();
    const school = String(prospect.college ?? prospect.school ?? '').trim();
    const rawRank = prospect.bigBoardRank ?? prospect.rank;
    const rank = Number.isFinite(Number(rawRank)) ? Number(rawRank) : null;
    const rawGrade = prospect.nflGrade ?? prospect.grade;
    const grade = Number.isFinite(Number(rawGrade)) ? Number(rawGrade) : null;
    const draftTeam = prospect.draftTeam ? String(prospect.draftTeam).trim().toUpperCase() : null;
    const draftTeamName = String(prospect.draftTeamName ?? '').trim();

    const sublabel = [
      pos || null,
      school || null,
      rank != null ? `Scout #${rank}` : '2026 Prospect',
    ].filter(Boolean).join(' · ');

    const tokens = [
      ...nameTokens(name),
      ...tokenizeText(school),
      pos.toLowerCase(),
      posGroup.toLowerCase(),
      'prospect',
      'rookie',
      'scout',
      '2026',
    ];
    if (draftTeam) tokens.push(draftTeam.toLowerCase());
    if (draftTeamName) tokens.push(...tokenizeText(draftTeamName));

    records.push(makeRecord({
      kind: KIND_PROSPECT,
      id: `prospect:${prospect.id}`,
      label: name,
      sublabel,
      tokens,
      route: {
        activeTab: 'scout',
        scoutView: 'prospects',
        scoutProspectId: prospect.id,
      },
      weight: prospectWeight(rank),
      meta: {
        prospectId: prospect.id,
        position: pos || null,
        positionGroup: posGroup || null,
        school: school || null,
        rank,
        grade,
        team: draftTeam,
        draftRound: prospect.draftRound ?? null,
        draftPick: prospect.draftPick ?? null,
        draftOverall: prospect.draftOverall ?? null,
        draftTeamName: draftTeamName || null,
      },
    }));
  }

  return records;
}
