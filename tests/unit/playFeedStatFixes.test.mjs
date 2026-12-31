// Real 2026 plays the feed once read wrongly (weekly play-feed audits, weeks
// 1–16). Each expected line is the player's or team's official credit for that
// play; `null` means no credit, or no such stat.
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPlayEvents, buildStarterNameIndex } from '../../src/utils/livePlaysFeed.js';
import { buildPlayPointsBreakdown } from '../../src/utils/matchupPlayBreakdown.js';
import { buildPlayerGame } from '../../src/utils/playerSeason/playerSeasonGames.js';

const SCORED = [
  'pass_att', 'pass_int', 'rush_att', 'rush_yd', 'rush_td', 'rec', 'rec_yd', 'rec_td', 'fum', 'fum_lost', 'xpm', 'xpmiss',
  'idp_tkl', 'idp_sack', 'idp_ff', 'idp_fr', 'st_ff', 'st_td', 'sack', 'sack_yd', 'safe', 'int', 'int_ret_yd', 'tkl_loss',
  'def_kr_yd', 'def_st_td', 'rush_fd', 'idp_qbhit', 'def_4_and_stop', 'fum_ret_yd', 'def_st_tkl_solo',
];
const SCORING = Object.fromEntries(SCORED.map((key, index) => [key, 1 + index / 100]));

const CASES = [
  {
    name: 'a sack in the end zone is a sack and a safety for the defense',
    // W13 DET at ATL
    game: ['DET', 'ATL'],
    players: ['Za\'Darius Smith|LB|ATL', 'ATL|DEF|ATL', 'DET|DEF|DET'],
    play: { id: '401873098599', type_slug: 'safety', text: '(Shotgun) J.Goff sacked in End Zone for -7 yards, SAFETY (Z.Smith).', short_text: 'Jared Goff Sacked by Za\'Darius Smith in the endzone for Safety', stat_yardage: -7, scoring_play: true, period: 1, clock_display: '7:04', start_down: 2, start_distance: 13, end_down: -1, end_distance: 10, team: { abbreviation: 'ATL' } },
    expected: { 'Za\'Darius Smith': { idp_sack: 1 }, ATL: { sack: 1, safe: 1, sack_yd: 7 }, DET: null },
  },
  {
    name: 'a passer who tackles his own interception earns the tackle',
    // W13 BUF at NE
    game: ['BUF', 'NE'],
    players: ['Josh Allen|QB|BUF'],
    play: { id: '4018731051731', type_slug: 'pass-interception-return', text: '(Shotgun) J.Allen pass short right intended for D.Kincaid INTERCEPTED by M.Jones at BUF 47. M.Jones to BUF 17 for 30 yards (J.Allen).', short_text: 'Marcus Jones 30 Yd Interception Return', stat_yardage: 30, scoring_play: false, period: 2, clock_display: '3:43', start_down: 3, start_distance: 7, end_down: 1, end_distance: 10, team: { abbreviation: 'NE' } },
    expected: { 'Josh Allen': { pass_int: 1, idp_tkl: 1 } },
  },
  {
    name: 'the tacklers before a lost fumble and the one on its return all count',
    // W15 SF at LAC
    game: ['SF', 'LAC'],
    players: ['Nate Hobbs|CB|SF', 'Marques Sigle|S|SF', 'Justin Herbert|QB|LAC'],
    play: { id: '401873124193', type_slug: 'fumble-recovery-opponent', text: '(Shotgun) O.Hampton up the middle to SF 34 for 4 yards (N.Hobbs; M.Sigle). FUMBLES (N.Hobbs), RECOVERED by SF-N.Bosa at SF 35. N.Bosa to SF 37 for 2 yards (J.Herbert).', short_text: 'Omarion Hampton 3 Yd Rush Omarion Hampton Fumble Nick Bosa 2 Yd Fumble Recovery', stat_yardage: 2, scoring_play: false, period: 1, clock_display: '11:56', start_down: 3, start_distance: 2, end_down: 1, end_distance: 10, team: { abbreviation: 'SF' } },
    expected: { 'Nate Hobbs': { idp_tkl: 1, idp_ff: 1 }, 'Marques Sigle': { idp_tkl: 1 }, 'Justin Herbert': { idp_tkl: 1 } },
  },
  {
    name: 'a teammate who falls on a fumble has no carry and no fumble',
    // W13 PHI at ARI
    game: ['PHI', 'ARI'],
    players: ['Harrison Wallace III|WR|ARI', 'Tyler Allgeier|RB|ARI'],
    play: { id: '401873104229', type_slug: 'fumble-recovery-own', text: 'T.Allgeier up the middle to PHI 34 for 2 yards (J.Carter). FUMBLES (J.Carter), recovered by ARZ-H.Wallace at PHI 36.', short_text: 'Tyler Allgeier Rush, No Gain Tyler Allgeier Fumble Harrison Wallace III 0 Yd Fumble Recovery Harrison Wallace III Rush, No Gain', stat_yardage: 0, scoring_play: false, period: 1, clock_display: '11:03', start_down: 1, start_distance: 10, end_down: 2, end_distance: 10, team: { abbreviation: 'ARI' } },
    expected: { 'Harrison Wallace III': null, 'Tyler Allgeier': { rush_att: 1, fum: 1 } },
  },
  {
    name: 'a passer who drops the snap and throws keeps the fumble',
    // W13 SF at NYG
    game: ['SF', 'NYG'],
    players: ['Brock Purdy|QB|SF'],
    play: { id: '401873095951', type_slug: 'fumble-recovery-own', text: '(Shotgun) B.Purdy to SF 29 for -6 yards. FUMBLES, and recovers at SF 29. B.Purdy pass incomplete deep left to C.McCaffrey (T.Nubin) [V.Miller].', short_text: 'Brock Purdy Incomplete Pass, Intended For Christian McCaffrey Brock Purdy Fumble Brock Purdy 0 Yd Fumble Recovery Brock Purdy Rush, No Gain', stat_yardage: 0, scoring_play: false, period: 1, clock_display: '3:15', start_down: 3, start_distance: 9, end_down: 4, end_distance: 9, team: { abbreviation: 'SF' } },
    expected: { 'Brock Purdy': { pass_att: 1, fum: 1 } },
  },
  {
    name: 'a blocked field goal returned for a score counts without the word touchdown',
    // W15 SF at LAC
    game: ['SF', 'LAC'],
    players: ['Donte Jackson|CB|LAC', 'LAC|DEF|LAC'],
    play: { id: '4018731244436', type_slug: 'blocked-field-goal-touchdown', text: 'Donte Jackson 54 Yd Return of Blocked Field Goal (Two-Point Pass Conversion Failed)', short_text: 'Donte Jackson 54 Yd Return of Blocked Field Goal (Two-Point Pass Conversion Failed)', stat_yardage: 54, scoring_play: true, period: 4, clock_display: '1:18', start_down: 4, start_distance: 4, end_down: -1, end_distance: 10, team: { abbreviation: 'LAC' } },
    expected: { 'Donte Jackson': { st_td: 1 }, LAC: { def_st_td: 1 } },
  },
  {
    name: 'a reporting note does not hide a loose snap thrown for an interception',
    // W14 NYG at SEA
    game: ['NYG', 'SEA'],
    players: ['Jameis Winston|QB|NYG', 'John Michael Schmitz Jr.|C|NYG', 'Isaiah Likely|TE|NYG'],
    play: { id: '4018731213641', type_slug: 'fumble-recovery-own', text: 'J.Schmitz reported in as eligible.  J.Winston to SEA 5 for -4 yards. FUMBLES, and recovers at SEA 9. J.Winston pass intended for I.Likely INTERCEPTED by E.Jones at SEA -3. Touchback.', short_text: 'Ernest Jones IV  Interception Return, No Gain Jameis Winston Fumble Jameis Winston 0 Yd Fumble Recovery Jameis Winston Rush, No Gain', stat_yardage: 0, scoring_play: false, period: 4, clock_display: '8:22', start_down: 1, start_distance: 1, end_down: 1, end_distance: 10, team: { abbreviation: 'SEA' } },
    expected: { 'Jameis Winston': { pass_att: 1, pass_int: 1, fum: 1, rush_att: null }, 'John Michael Schmitz Jr.': null, 'Isaiah Likely': null },
  },
  {
    name: 'a direct-snap note does not hide a loose snap',
    // W15 DEN at LV
    game: ['DEN', 'LV'],
    players: ['Ashton Jeanty|RB|LV', 'Fernando Mendoza|QB|LV'],
    play: { id: '4018731371362', type_slug: 'fumble-recovery-own', text: '(Shotgun) Direct snap to A.Jeanty.  A.Jeanty FUMBLES (Aborted) at DEN 46, and recovers at DEN 49. A.Jeanty to DEN 49 for no gain (Z.Allen; D.Tillman). Penalty on LV-F.Mendoza, Offensive Offside, declined.', short_text: 'Ashton Jeanty Aborted Snap Ashton Jeanty Fumble Ashton Jeanty 0 Yd Fumble Recovery', stat_yardage: -9, scoring_play: false, period: 2, clock_display: '9:02', start_down: 1, start_distance: 10, end_down: 2, end_distance: 19, team: { abbreviation: 'LV' } },
    expected: { 'Ashton Jeanty': { fum: 1, rush_yd: null }, 'Fernando Mendoza': null },
  },
  {
    name: 'the tackle that ends the offense\'s own fumble recovery counts',
    // W1 GB at MIN
    game: ['GB', 'MIN'],
    players: ['Domonique Orange|DT|MIN', 'MIN|DEF|MIN'],
    play: { id: '4018729273724', type_slug: 'fumble-recovery-own', text: '(Shotgun) J.Love sacked at GB 18 for -9 yards (D.Turner). FUMBLES (D.Turner) [D.Turner], recovered by GB-Z.Bako-Bewele at GB 16. Z.Bako-Bewele to GB 23 for 7 yards (D.Orange).', short_text: 'Jordan Love Sacked Jordan Love Fumble Zach Bako-Bewele 0 Yd Fumble Recovery by Dallas Turner For 4 Yd Loss', stat_yardage: -4, scoring_play: false, period: 4, clock_display: '5:52', start_down: 2, start_distance: 13, end_down: 3, end_distance: 17, team: { abbreviation: 'GB' } },
    expected: { 'Domonique Orange': { idp_tkl: 1 }, MIN: { sack: 1, sack_yd: 4 } },
  },
  {
    name: 'a passer who tackles and strips the interceptor earns both',
    // W14 PIT at JAX
    game: ['PIT', 'JAX'],
    players: ['Trevor Lawrence|QB|JAX'],
    play: { id: '4018731233671', type_slug: 'fumble-recovery-own', text: '(Shotgun) T.Lawrence pass short middle intended for B.Tuten INTERCEPTED by C.Heyward at JAX 38. C.Heyward to JAX 31 for 7 yards (T.Lawrence). FUMBLES (T.Lawrence), touched at JAX 31, recovered by PIT-P.Wilson at JAX 33. P.Wilson to JAX 31 for 2 yards (B.Strange; E.Pregnon).', short_text: 'Cameron Heyward 7 Yd Interception Return Cameron Heyward Fumble Payton Wilson 2 Yd Fumble Recovery', stat_yardage: 7, scoring_play: false, period: 4, clock_display: '4:30', start_down: 3, start_distance: 8, end_down: 1, end_distance: 10, team: { abbreviation: 'PIT' } },
    expected: { 'Trevor Lawrence': { pass_int: 1, idp_tkl: 1, idp_ff: 1 } },
  },
  {
    name: 'a kicker who strips the returner earns the forced fumble',
    // W10 JAX at TEN
    game: ['JAX', 'TEN'],
    players: ['Joey Slye|K|TEN'],
    play: { id: '4018730572405', type_slug: 'kickoff', text: 'J.Slye kicks 58 yards from TEN 35 to JAX 7. J.Cameron to JAX 32 for 25 yards (J.Slye; T.Burgess). FUMBLES (J.Slye), recovered by JAX-J.Tavai at JAX 29. J.Tavai to JAX 29 for no gain (O.Oladejo).', short_text: 'Josh Cameron Fumble Jahlani Tavai 0 Yd Fumble Recovery Joey Slye 58 Yd Kickoff Josh Cameron 22 Yd Kickoff Return', stat_yardage: 22, scoring_play: false, period: 3, clock_display: '12:35', start_down: 0, start_distance: 0, end_down: 1, end_distance: 10, team: { abbreviation: 'JAX' } },
    expected: { 'Joey Slye': { idp_ff: 1, st_ff: 1 } },
  },
  {
    name: 'a flag on the team alone leaves the receiver\'s name whole',
    // W14 TEN at DET
    game: ['TEN', 'DET'],
    players: ['Jameson Williams|WR|DET'],
    play: { id: '4018731173981', type_slug: 'pass-reception', text: '(Shotgun) J.Goff pass short middle to J.Williams to TEN 23 for 23 yards (T.Adams). PENALTY on TEN, Unsportsmanlike Conduct, 12 yards, enforced at TEN 23.', short_text: 'Jared Goff Pass Complete for 23 Yds to Jameson Williams TEN 12 Yd Pnlty', stat_yardage: 23, scoring_play: false, period: 4, clock_display: '6:27', start_down: 2, start_distance: 11, end_down: 1, end_distance: 10, team: { abbreviation: 'DET' } },
    expected: { 'Jameson Williams': { rec: 1, rec_yd: 23 } },
  },
  {
    name: 'a two-way player who falls on his own team\'s fumble has no recovery',
    // W15 JAX at HOU
    game: ['JAX', 'HOU'],
    players: ['Travis Hunter|CB|JAX'],
    play: { id: '4018731322518', type_slug: 'fumble-recovery-own', text: 'Q.Ewers FUMBLES (Aborted) at JAX 44, touched at JAX 39, recovered by JAX-T.Hunter at JAX 36.', short_text: 'Quinn Ewers Aborted Snap Quinn Ewers Fumble Travis Hunter 0 Yd Fumble Recovery', stat_yardage: -17, scoring_play: false, period: 3, clock_display: '12:58', start_down: 2, start_distance: 9, end_down: 3, end_distance: 26, team: { abbreviation: 'JAX' } },
    expected: { 'Travis Hunter': null },
  },
  {
    name: 'a surname with a particle does not drop the tackle group',
    // W11 NO at CHI
    game: ['NO', 'CHI'],
    players: ['James van den Berg|DT|CHI', 'Cam Lewis|CB|CHI'],
    play: { id: '4018730712843', type_slug: 'rush', text: 'T.Etienne left end to CHI 49 for 3 yards (J.van den Berg; C.Lewis).', short_text: 'Travis Etienne Jr. 3 Yd Rush', stat_yardage: 3, scoring_play: false, period: 3, clock_display: '4:26', start_down: 1, start_distance: 10, end_down: 2, end_distance: 7, team: { abbreviation: 'NO' } },
    expected: { 'James van den Berg': { idp_tkl: 1 }, 'Cam Lewis': { idp_tkl: 1 } },
  },
  {
    name: 'a lateral that replay took away is not read',
    // W14 IND at PHI
    game: ['IND', 'PHI'],
    players: ['Laquon Treadwell|WR|IND', 'Tyler Warren|TE|IND'],
    play: { id: '4018731142100', type_slug: 'pass-reception', text: '(Shotgun) A.Richardson pass short right to L.Treadwell to PHI 48 for 11 yards. Lateral to T.Warren to PHI 46 for 2 yards (A.Mukuba). The Replay Official reviewed the backward pass ruling, and the play was REVERSED. (Shotgun) A.Richardson pass short right to L.Treadwell to PHI 48 for 11 yards. PENALTY on IND-L.Treadwell, Illegal Forward Pass, 5 yards, enforced at PHI 48.', short_text: 'Anthony Richardson Sr. Pass Complete for 11 Yds to Laquon Treadwell Laquon Treadwell 5 Yd Pnlty', stat_yardage: 1, scoring_play: false, period: 2, clock_display: '0:24', start_down: 2, start_distance: 10, end_down: 3, end_distance: 4, team: { abbreviation: 'IND' } },
    expected: { 'Laquon Treadwell': { rec: 1, rec_yd: 11 }, 'Tyler Warren': null },
  },
  {
    name: 'an extra point the defense returned is a miss',
    // W14 TB at BAL
    game: ['TB', 'BAL'],
    players: ['Chase McLaughlin|K|TB'],
    play: { id: '4018731163863', type_slug: 'passing-touchdown', text: '(Shotgun) B.Mayfield pass short left to T.Hurst for 5 yards, TOUCHDOWN. C.McLaughlin extra point is Blocked (E.Burke), Center-E.Deckers, Holder-R.Dixon. DEFENSIVE TWO-POINT ATTEMPT. E.Burke recovered the blocked kick. ATTEMPT SUCCEEDS.', short_text: 'Ted Hurst III 5 Yd pass from Baker Mayfield PAT Attempt Blocked. Recovered by C. Awuzie. Lateral to E.Burke for Defensive Two Point conversion.', stat_yardage: 5, scoring_play: true, period: 4, clock_display: '4:31', start_down: 3, start_distance: 5, end_down: -1, end_distance: 10, team: { abbreviation: 'TB' } },
    expected: { 'Chase McLaughlin': { xpmiss: 1 } },
  },
  {
    name: 'a run past the line and an illegal throw keep only the run',
    // W1 CLE at JAX
    game: ['CLE', 'JAX'],
    players: ['Trevor Lawrence|QB|JAX'],
    play: { id: '401872922708', type_slug: 'rush', text: 'T.Lawrence left end to CLV 44 for 2 yards. T.Lawrence pass incomplete short left [C.Schwesinger].PENALTY on JAX-T.Lawrence, Illegal Forward Pass, 5 yards, enforced at CLV 44.', short_text: 'Trevor Lawrence 2 Yd Rush Trevor Lawrence Incomplete Pass Trevor Lawrence 5 Yd Pnlty', stat_yardage: -8, scoring_play: false, period: 1, clock_display: '4:03', start_down: 1, start_distance: 15, end_down: 2, end_distance: 18, team: { abbreviation: 'JAX' } },
    expected: { 'Trevor Lawrence': { rush_att: 1, rush_yd: 2, pass_att: null } },
  },
  {
    name: 'a loose snap stopped behind the line is the defense\'s tackle for loss',
    // W15 SEA at PHI
    game: ['SEA', 'PHI'],
    players: ['SEA|DEF|SEA'],
    play: { id: '4018731253772', type_slug: 'fumble-recovery-own', text: '(No Huddle) T.McKee FUMBLES (Aborted) at SEA 35, and recovers at SEA 36. T.McKee to SEA 39 for -3 yards (C.O\'Toole).', short_text: 'Tanner McKee Aborted Snap Tanner McKee Fumble Tanner McKee 0 Yd Fumble Recovery', stat_yardage: -5, scoring_play: false, period: 4, clock_display: '0:24', start_down: 2, start_distance: 3, end_down: 3, end_distance: 8, team: { abbreviation: 'PHI' } },
    expected: { SEA: { tkl_loss: 1 } },
  },
  {
    name: 'a flag on a player known by another name keeps the return',
    // W5 IND at PIT
    game: ['IND', 'PIT'],
    players: ['IND|DEF|IND'],
    play: { id: '4018729852130', type_slug: 'kickoff', text: 'C.Boswell kicks 63 yards from PIT 35 to IND 2. S.McGowan to IND 24 for 22 yards (C.Bruener).PENALTY on IND-A.Ogletree, Illegal Block Above the Waist, 10 yards, enforced at IND 24.', short_text: 'Chris Boswell 63 Yd Kickoff Seth McGowan 22 Yd Kickoff Return Drew Ogletree 10 Yd Pnlty', stat_yardage: 12, scoring_play: false, period: 2, clock_display: '0:21', start_down: 0, start_distance: 0, end_down: 1, end_distance: 10, team: { abbreviation: 'IND' } },
    expected: { IND: { def_kr_yd: 22 } },
  },
  {
    name: 'an interception return ends at the foul',
    // W15 NYJ at ARI
    game: ['NYJ', 'ARI'],
    players: ['ARI|DEF|ARI'],
    play: { id: '40187313584', type_slug: 'pass-interception-return', text: 'G.Smith pass short middle intended for G.Wilson INTERCEPTED by G.Williams at NYJ 49. G.Williams pushed ob at NYJ 30 for 19 yards (A.Membou). PENALTY on ARZ-K.King, Unnecessary Roughness, 15 yards, enforced at NYJ 46.', short_text: 'Garrett Williams 3 Yd Interception Return Kalen King 15 Yd Pnlty', stat_yardage: 1, scoring_play: false, period: 1, clock_display: '14:18', start_down: 2, start_distance: 6, end_down: 1, end_distance: 10, team: { abbreviation: 'ARI' } },
    expected: { ARI: { int: 1, int_ret_yd: 3 } },
  },
  {
    name: 'a kick return with a lateral ends at the foul',
    // W15 DEN at LV
    game: ['DEN', 'LV'],
    players: ['LV|DEF|LV'],
    play: { id: '4018731372144', type_slug: 'kickoff', text: 'W.Lutz kicks 61 yards from DEN 35 to LV 4. D.Thompkins to LV 13 for 9 yards. Lateral to D.Laube pushed ob at LV 24 for 11 yards (J.Skinner). PENALTY on LV-D.Young, Illegal Block Above the Waist, 7 yards, enforced at LV 14.', short_text: 'Wil Lutz 61 Yd Kickoff Deven Thompkins 9 Yd Kickoff Return Dareke Young 7 Yd Pnlty', stat_yardage: 2, scoring_play: false, period: 3, clock_display: '15:00', start_down: 0, start_distance: 0, end_down: 1, end_distance: 10, team: { abbreviation: 'LV' } },
    expected: { LV: { def_kr_yd: 10 } },
  },
  {
    name: 'a try written twice is one try',
    // W15 CLE at NYG
    game: ['CLE', 'NYG'],
    players: ['Cam Skattebo|RB|NYG', 'Ben Sauls|K|NYG'],
    play: { id: '4018731302438', type_slug: 'rushing-touchdown', text: 'C.Skattebo left tackle for 4 yards, TOUCHDOWN. CLV-T.Campbell was injured during the play. B.Sauls extra point is GOOD, Center-B.Mann, Holder-J.Stout. PENALTY on CLV-S.Williams, Unsportsmanlike Conduct, 15 yards, enforced between downs. Penalty on CLV-J.Verse, Unsportsmanlike Conduct, declined.', short_text: 'Cam Skattebo 4 Yd Rush (Ben Sauls Kick) (Ben Sauls Kick)', stat_yardage: 4, scoring_play: true, period: 3, clock_display: '5:52', start_down: 1, start_distance: 4, end_down: -1, end_distance: 10, team: { abbreviation: 'NYG' } },
    expected: { 'Cam Skattebo': { rush_att: 1, rush_yd: 4, rush_td: 1 }, 'Ben Sauls': { xpm: 1 } },
  },
  {
    name: 'a stray period after the try does not make the kicker the receiver',
    // W1 CLE at JAX
    game: ['CLE', 'JAX'],
    players: ['Andre Szmyt|K|CLE', 'Denzel Boston|WR|CLE'],
    play: { id: '4018729223566', type_slug: 'passing-touchdown', text: 'Denzel Boston 46 Yd pass from Deshaun Watson (Andre Szmyt Kick).', short_text: 'Denzel Boston 46 Yd pass from Deshaun Watson (Andre Szmyt Kick).', stat_yardage: 46, scoring_play: true, period: 4, clock_display: '1:52', start_down: 2, start_distance: 5, end_down: -1, end_distance: 10, team: { abbreviation: 'CLE' } },
    expected: { 'Andre Szmyt': { xpm: 1, rec: null }, 'Denzel Boston': { rec: 1, rec_yd: 46, rec_td: 1 } },
  },
  {
    name: 'a stray period before the try does not lose the extra point',
    // W12 PHI at DAL
    game: ['PHI', 'DAL'],
    players: ['Jake Elliott|K|PHI'],
    play: { id: '4018730803336', type_slug: 'blocked-punt-touchdown', text: 'B.Anger punt is BLOCKED by T.Robinson, Center-T.Sieg, RECOVERED by PHI-K.Moore at DAL 3. K.Moore for 3 yards, TOUCHDOWN. J.Elliott extra point is GOOD, Center-R.Underwood, Holder-B.Mann. ** Injury Update: DAL-Q.Williams has returned to the game.', short_text: 'Kenny Moore II 3 Yd return of blocked punt. (Jake Elliott Kick)', stat_yardage: 3, scoring_play: true, period: 4, clock_display: '13:46', start_down: 4, start_distance: 6, end_down: -1, end_distance: 10, team: { abbreviation: 'PHI' } },
    expected: { 'Jake Elliott': { xpm: 1 } },
  },
  {
    name: 'a strip-sack counts to the first touch, not the return',
    // W11 TEN at DAL
    game: ['TEN', 'DAL'],
    players: ['DAL|DEF|DAL'],
    play: { id: '4018730734004', type_slug: 'sack-opp-fumble-recovery', text: '(Shotgun) C.Ward sacked at DAL 20 for -11 yards (Q.Williams). FUMBLES (Q.Williams) [Q.Williams], touched at DAL 18, RECOVERED by DAL-M.Bell at DAL 15. M.Bell to TEN 15 for 70 yards (C.Tate).', short_text: 'Cam Ward Sacked Cam Ward Fumble Markquese Bell 70 Yd Fumble Recovery by Quinnen Williams For 70 Yd Loss', stat_yardage: 70, scoring_play: false, period: 4, clock_display: '6:48', start_down: 2, start_distance: 7, end_down: 1, end_distance: 10, team: { abbreviation: 'DAL' } },
    expected: { DAL: { sack: 1, sack_yd: 9 } },
  },
  {
    name: 'the offense\'s own recovery and run count in the sack yards',
    // W1 DAL at NYG
    game: ['DAL', 'NYG'],
    players: ['DAL|DEF|DAL'],
    play: { id: '4018729301658', type_slug: 'fumble-recovery-own', text: '(No Huddle, Shotgun) J.Dart sacked at DAL 36 for -8 yards (C.Downs). FUMBLES (C.Downs) [C.Downs], recovered by NYG-J.Runyan at DAL 34. J.Runyan to DAL 29 for 5 yards (D.Winters).', short_text: 'Jaxson Dart Sacked Jaxson Dart Fumble Jon Runyan 0 Yd Fumble Recovery by Caleb Downs For 1 Yd Loss', stat_yardage: -1, scoring_play: false, period: 2, clock_display: '2:36', start_down: 1, start_distance: 10, end_down: 2, end_distance: 11, team: { abbreviation: 'NYG' } },
    expected: { DAL: { sack: 1, sack_yd: 1 } },
  },
  {
    name: 'a runner who recovers their own fumble in the end zone keeps the touchdown',
    // W16 CIN at IND
    game: ['CIN', 'IND'],
    players: ['Jonathan Taylor|RB|IND'],
    play: { id: '401873145575', type_slug: 'fumble-recovery-own', text: 'J.Taylor left guard to CIN 1 for 7 yards (B.Cook; D.Hill). FUMBLES (B.Cook), and recovers at CIN 0. TOUCHDOWN. The Replay Official reviewed the runner broke the plane ruling, and the play was Upheld. The ruling on the field stands. S.Shrader extra point is No Good, Wide Right, Center-L.Rhodes, Holder-R.Sanchez.', short_text: 'Jonathan Taylor 8 Yd Run (Spencer Shrader PAT failed)', stat_yardage: 8, scoring_play: true, period: 1, clock_display: '4:09', start_down: 1, start_distance: 8, end_down: -1, end_distance: 10, team: { abbreviation: 'IND' } },
    expected: { 'Jonathan Taylor': { rush_att: 1, rush_yd: 8, rush_td: 1, fum: 1, fum_lost: null } },
  },
  {
    name: 'a running back who stops a fake punt earns the tackle',
    // W16 NE at NYJ
    game: ['NE', 'NYJ'],
    players: ['Lan Larison|RB|NE'],
    play: { id: '4018731513598', type_slug: 'rush', text: '(Punt formation) Direct snap to M.Moore.  M.Moore up the middle to NYJ 39 for 2 yards (L.Larison; M.Brown).', short_text: 'Malachi Moore 2 Yd Rush', stat_yardage: 2, scoring_play: false, period: 4, clock_display: '9:06', start_down: 4, start_distance: 1, end_down: 1, end_distance: 10, team: { abbreviation: 'NYJ' } },
    expected: { 'Lan Larison': { idp_tkl: 1 } },
  },
  {
    name: 'a long snapper who loses the snap before a punt is charged the fumble',
    // W16 CLE at BAL
    game: ['CLE', 'BAL'],
    players: ['Nick Moore|LS|BAL', 'CLE|DEF|CLE'],
    play: { id: '4018731494230', type_slug: 'fumble-recovery-own', text: 'N.Moore to BLT 19 for -14 yards. FUMBLES, recovered by BLT-R.Eckley at BLT 19. R.Eckley punts 30 yards to CLV 37, out of bounds.', short_text: 'Ryan Eckley 30 Yd Punt, OB at 63 Nick Moore Fumble Ryan Eckley 0 Yd Fumble Recovery Ryan Eckley Rush, No Gain', stat_yardage: 0, scoring_play: false, period: 4, clock_display: '1:00', start_down: 4, start_distance: 6, end_down: 1, end_distance: 10, team: { abbreviation: 'CLE' } },
    expected: { 'Nick Moore': { fum: 1, fum_lost: null, rush_att: null }, CLE: null },
  },
  {
    name: 'a punter who drops the snap is charged on the punting side, not a namesake',
    // W9 NYG at PHI
    game: ['NYG', 'PHI'],
    players: ['Braden Mann|P|PHI', 'Ben Mann|LS|NYG'],
    play: { id: '4018730443828', type_slug: 'fumble-recovery-own', text: 'B.Mann to PHI 28 for -14 yards. FUMBLES, and recovers at PHI 21. B.Mann punts -2 yards to PHI 40, out of bounds.PENALTY on PHI-D.Cooper, Illegal Shift, 5 yards, enforced at PHI 40.Penalty on PHI-R.Underwood, Ineligible Downfield Kick, declined.', short_text: 'Braden Mann -2 Yd Punt, OB at 35 Braden Mann Fumble Braden Mann Rush, No Gain Braden Mann 0 Yd Fumble Recovery Darius Cooper 5 Yd Pnlty', stat_yardage: -5, scoring_play: false, period: 4, clock_display: '6:53', start_down: 4, start_distance: 18, end_down: 1, end_distance: 10, team: { abbreviation: 'NYG' } },
    expected: { 'Braden Mann': { fum: 1 }, 'Ben Mann': null },
  },
  {
    name: 'a runner who recovers their own fumble and runs on keeps the run',
    // W1 ATL at PIT
    game: ['ATL', 'PIT'],
    players: ['Bijan Robinson|RB|ATL'],
    play: { id: '4018726581569', type_slug: 'fumble-recovery-own', text: '(No Huddle, Shotgun) Bi.Robinson up the middle to ATL 48 for -6 yards (J.Dean). FUMBLES (J.Dean), and recovers at ATL 47. Bi.Robinson to ATL 47 for no gain (P.Wilson).', short_text: 'Bijan Robinson Rush, Loss of 7 Bijan Robinson Fumble Bijan Robinson 0 Yd Fumble Recovery Bijan Robinson Rush, No Gain', stat_yardage: -7, scoring_play: false, period: 2, clock_display: '8:29', start_down: 3, start_distance: 1, end_down: 4, end_distance: 8, team: { abbreviation: 'ATL' } },
    expected: { 'Bijan Robinson': { rush_att: 1, rush_yd: -7, fum: 1, fum_lost: null } },
  },
  {
    name: 'a lost fumble touched behind the runner cuts the gain when a summary replaced it',
    // W16 CLE at BAL
    game: ['CLE', 'BAL'],
    players: ['Derrick Henry|RB|BAL'],
    play: { id: '4018731494055', type_slug: 'fumble-return-touchdown', text: 'D.Henry up the middle to CLV 45 for 5 yards (J.Verse). FUMBLES (J.Verse), touched at 50, RECOVERED by CLV-D.Ward at CLV 47. D.Ward for 53 yards, TOUCHDOWN. A.Szmyt extra point is GOOD, Center-R.Sunahara, Holder-C.Bojorquez.', short_text: 'Denzel Ward 53 Yd Fumble Return (Andre Szmyt Kick)', stat_yardage: 53, scoring_play: true, period: 4, clock_display: '1:37', start_down: 1, start_distance: 10, end_down: -1, end_distance: 10, team: { abbreviation: 'CLE' } },
    expected: { 'Derrick Henry': { rush_att: 1, rush_yd: null, fum_lost: 1 } },
  },
  {
    name: 'intentional grounding on fourth down is still a stop on downs',
    // W16 SF at KC
    game: ['SF', 'KC'],
    players: ['Brock Purdy|QB|SF', 'Drue Tranquill|LB|KC', 'KC|DEF|KC'],
    play: { id: '4018731532774', type_slug: 'pass-incompletion', text: '(Shotgun) B.Purdy pass incomplete short middle [D.Tranquill]. PENALTY on SF-B.Purdy, Intentional Grounding, 11 yards, enforced at KC 2.', short_text: 'Brock Purdy Incomplete Pass Brock Purdy 11 Yd Pnlty', stat_yardage: -22, scoring_play: false, period: 3, clock_display: '0:19', start_down: 4, start_distance: 2, end_down: 1, end_distance: 10, team: { abbreviation: 'KC' } },
    expected: { 'Brock Purdy': { pass_att: 1 }, 'Drue Tranquill': { idp_qbhit: 1 }, KC: { def_4_and_stop: 1 } },
  },
  {
    name: 'a holding foul that takes the ball back short of the line is no first down',
    // W16 BUF at DEN
    game: ['BUF', 'DEN'],
    players: ['James Cook III|RB|BUF'],
    play: { id: '401873142905', type_slug: 'rush', text: 'T.Grable reported in as eligible.  J.Cook right end pushed ob at DEN 43 for 24 yards (T.Hufanga). PENALTY on BUF-A.Anderson, Offensive Holding, 10 yards, enforced at BUF 43.', short_text: 'James Cook III 10 Yd Rush Alec Anderson 10 Yd Pnlty', stat_yardage: -10, scoring_play: false, period: 2, clock_display: '14:45', start_down: 1, start_distance: 10, end_down: 1, end_distance: 10, team: { abbreviation: 'BUF' } },
    expected: { 'James Cook III': { rush_yd: 10, rush_fd: null } },
  },
  {
    name: 'a fumbled punt return the coverage team runs back counts the tackle and the run',
    // W16 NE at NYJ
    game: ['NE', 'NYJ'],
    players: ['NYJ|DEF|NYJ'],
    play: { id: '4018731511949', type_slug: 'fumble-recovery-opponent', text: 'A.McNamara punts 48 yards to NE 32, Center-T.Hennessy. M.Jones to NE 35 for 3 yards (M.Moore). FUMBLES (M.Moore), touched at NE 35, RECOVERED by NYJ-M.Moore at NE 34. M.Moore to NE 27 for 7 yards (M.Brown; E.Hunter).', short_text: 'Austin McNamara 48 Yd Punt Marcus Jones 3 Yd Punt Return Marcus Jones Fumble Malachi Moore 7 Yd Fumble Recovery', stat_yardage: 7, scoring_play: false, period: 2, clock_display: '1:12', start_down: 4, start_distance: 26, end_down: 1, end_distance: 10, team: { abbreviation: 'NYJ' } },
    expected: { NYJ: { def_st_tkl_solo: 1, fum_ret_yd: 7 } },
  },
];

CASES.forEach(({ name, game: [away, home], players, play, expected }) => {
  test(name, () => {
    const rows = players.map((entry) => {
      const [fullName, position, team] = entry.split('|');
      return { id: fullName, player: { full_name: fullName, position, team } };
    });
    const game = { id: 'game', visitor_team: { abbreviation: away }, home_team: { abbreviation: home }, date: '2026-10-04T17:00:00.000Z' };
    const events = buildPlayEvents(
      { game: [play] }, buildStarterNameIndex(rows), SCORING,
      new Map(rows.map(({ id, player }) => [id, player.position])), new Map([['game', game]]),
    );
    Object.entries(expected).forEach(([id, stats]) => {
      const line = events.find((event) => event.playerId === id)?.stats ?? null;
      if (!stats) return assert.equal(line, null, `${id} is credited ${JSON.stringify(line)}`);
      assert.ok(line, `${id} has no credit`);
      return Object.entries(stats).forEach(([key, value]) => assert.equal(line[key] || null, value, `${id} ${key}`));
    });
  });
});

const caseNamed = (name) => CASES.find((entry) => entry.name === name);

test("a passer's forced fumble on a return has its own points row", () => {
  const { play } = caseNamed('a passer who tackles and strips the interceptor earns both');
  const scoring = { pass_int: -2, idp_ff: 3, idp_tkl: 1 };
  const rows = [{ id: 'qb', player: { full_name: 'Trevor Lawrence', position: 'QB', team: 'JAX' } }];
  const game = { id: 'game', visitor_team: { abbreviation: 'PIT' }, home_team: { abbreviation: 'JAX' } };
  const [event] = buildPlayEvents({ game: [play] }, buildStarterNameIndex(rows), scoring, new Map([['qb', 'QB']]), new Map([['game', game]]));
  const { rows: points, total } = buildPlayPointsBreakdown(event, scoring);
  assert.equal(total, 2);
  assert.deepEqual(points.map(({ key, pts }) => [key, pts]).sort(), [['idp_ff', 3], ['idp_tkl', 1], ['pass_int', -2]]);
  assert.match(event.desc, /made the tackle and forced a fumble\.$/);
});

test('the season page credits a play as Fantasy Live does', () => {
  const { play } = caseNamed('a passer who tackles his own interception earns the tackle');
  const team = (abbreviation) => ({ abbreviation });
  const detail = { game: { id: 1, week: 13, status: 'Final', visitor_team: team('BUF'), home_team: team('NE') }, plays: [play], playerStats: [], teamStats: [] };
  const built = buildPlayerGame(detail, { name: 'Josh Allen', team: 'BUF', position: 'QB' });
  assert.equal(built.game.plays[0].fs.idp_tkl, 1);
});
