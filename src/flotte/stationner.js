/* ---------- les transporteurs en route pour se baser ailleurs (ISS-174) ----------
   Un rapatriement depuis une planète sans transporteur commence par un
   Stationner à vide depuis la planète d'accueil. Tant qu'ils volent, la
   planète qui les attend n'a pas à en recevoir d'autres ; à l'arrivée, ce
   sont ses vaisseaux. Deux sources le disent : le minuteur que pose « Lancé »
   et le mouvement lu dans le jeu. Le même vol peut être dit par les deux. */

/* Écart au-delà duquel un minuteur et un mouvement ne sont plus le même vol :
   le minuteur part de la durée annoncée, le jeu donne l'heure vraie. */
const MEME_VOL_MS = 10 * 60e3;

/**
 * Les Stationner de transporteurs encore en vol, un par vol.
 * Un mouvement lu prime sur le minuteur du même vol : il dit l'heure vraie et
 * les vaisseaux réellement partis.
 * @param {object[]} timers minuteurs (S.timers)
 * @param {object[]} moves mouvements lus (S.moves)
 * @param {number} now ms
 * @returns {{dest:string, at:number, ships:object}[]}
 */
export function stationnersEnRoute(timers, moves, now){
  const soute = s => ((s || {}).lc || 0) + ((s || {}).sc || 0) > 0;
  const lus = (moves || []).filter(m => m && m.mission === 4 && !m.ret && !m.hostile && m.ships && soute(m.ships) && m.arrival * 1000 > now)
    .map(m => ({dest:m.dest, at:m.arrival * 1000, ships:Object.assign({}, m.ships)}));
  const lances = (timers || []).filter(t => t && t.kind === 'x' && t.k === 'fleet' && t.manual && !t.done && t.mission === 4 && t.dest && soute(t.ships) && t.end > now)
    .filter(t => !lus.some(m => m.dest === t.dest && Math.abs(m.at - t.end) < MEME_VOL_MS))
    .map(t => ({dest:t.dest, at:t.end, ships:Object.assign({}, t.ships)}));
  return lus.concat(lances);
}
