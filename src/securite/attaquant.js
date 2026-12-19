/* ---------- qui m'attaque ----------
   ENH-623 : demande de Wilfried (2026-12-19), après une attaque subie avec
   Geof. Pendant qu'une flotte hostile arrive, savoir qui l'envoie et où sont
   toutes ses planètes, pour chercher d'un clic dans la Galaxie celle qui
   serait moins défendue que la planète de départ.

   Tout vient de ce qui est déjà lu : la coordonnée de départ des flottes
   hostiles (encart des événements) et l'API publique de l'univers
   (`universe.xml`, `players.xml`, `highscore.xml`). Aucun appel de plus, aucune
   page ouverte seule. La défense d'une planète n'est dans aucune API : seul un
   rapport d'espionnage la dit, et la sonde reste le clic du joueur. */
import { S } from '../core/etat.js';
import { API } from '../core/serveur.js';
import { mouvements, parseC } from '../flotte/vaisseaux.js';
import { occupied, sysDiff } from '../univers/univers.js';
import { MISSIONS_ATTAQUE } from './securite.js';

// l'espionnage annonce souvent l'attaque : son joueur se montre aussi
const MISSION_ESPIONNAGE = 6;
// les cibles espionnées gardées : bien plus que les planètes de quelques attaquants
const ESPIONS_MAX = 300;

/**
 * ENH-629 : fond dans l'état les rapports d'espionnage relevés par le worker.
 * Le plus récent d'une cible remplace l'ancien, d'où qu'il vienne (l'autre
 * poste aussi).
 * @param {Object<string, object>} lus par cible « g:s:p|P » ou « |L »
 */
export function espionsRecoit(lus){
  if(!lus || typeof lus !== 'object') return;
  const e = S.espions && typeof S.espions === 'object' ? S.espions : {};
  for(const [cle, r] of Object.entries(lus)){
    if(!/^\d+:\d+:\d+\|[PL]$/.test(cle) || !r || !(r.at > 0)) continue;
    if(e[cle] && e[cle].at >= r.at) continue;
    e[cle] = r;
  }
  const k = Object.keys(e);
  if(k.length > ESPIONS_MAX) k.sort((a, b) => e[a].at - e[b].at).slice(0, k.length - ESPIONS_MAX).forEach(x => delete e[x]);
  S.espions = e;
}
/** Le dernier rapport d'espionnage d'une planète ou de sa lune, ou null. */
export function rapportDe(coords, lune){
  return (S.espions && S.espions[coords + (lune ? '|L' : '|P')]) || null;
}

/**
 * Ma planète la plus proche d'une coordonnée : même galaxie d'abord, puis le
 * moins de systèmes. Une autre galaxie se dit telle quelle, sans distance.
 * @param {string} coords
 * @returns {{nom: string, systemes: number|null}|null}
 */
function plusProche(coords){
  const c = parseC(coords); if(!c) return null;
  let best = null;
  for(const p of S.planets){
    const d = parseC(p.coords); if(!d) continue;
    const cle = d[0] === c[0] ? sysDiff(c[1], d[1]) : Infinity;
    if(!best || cle < best.cle) best = {cle, nom: p.name};
  }
  return best && {nom: best.nom, systemes: Number.isFinite(best.cle) ? best.cle : null};
}

/**
 * Les joueurs dont une flotte hostile (attaque ou espionnage) est en route
 * vers moi, chacun avec toutes ses planètes connues de l'API publique.
 *
 * Ordre des planètes : sans lune d'abord, puis la plus récente (le plus grand
 * id de planète). Une colonie jeune est souvent la moins défendue : c'est une
 * habitude de jeu, pas une certitude, et la carte le dit.
 * @param {number} now
 * @returns {{joueurs: Array<{id: string, nom: string, statut: string, rang: number|null,
 *   vols: object[], planetes: Array<{coords: string, nom: string, id: number, lune: {nom: string, taille: number}|null,
 *   depart: boolean, departLune: boolean, proche: object|null, rapport: object|null, rapportLune: object|null}>,
 *   faible: {coords: string, lune: boolean, valeur: number}|null}>, inconnus: object[]}}
 */
export function attaquants(now){
  const vols = mouvements().filter(v => v.hostile && v.sens === 'aller' && v.arrivee > now
    && (MISSIONS_ATTAQUE.includes(v.mission) || v.mission === MISSION_ESPIONNAGE));
  if(!vols.length) return {joueurs: [], inconnus: []};
  const occ = API ? occupied() : new Map(), par = new Map(), inconnus = [];
  for(const v of vols){
    const id = occ.get(v.origine.coords);
    /* Un départ absent de l'univers publié : une colonie plus récente que le
       fichier, que le serveur ne republie que de loin en loin. */
    if(!id || String(id) === String(S.me)){ inconnus.push(v); continue; }
    if(!par.has(id)) par.set(id, []);
    par.get(id).push(v);
  }
  const joueurs = [...par].map(([id, vs]) => {
    const [nom = '', statut = ''] = (API && API.players && API.players[id]) || [];
    const sc = API && API.scores && API.scores[id];
    const departs = new Set(vs.map(v => v.origine.coords));
    const departsLune = new Set(vs.filter(v => v.origine.lune).map(v => v.origine.coords));
    /* [coords, joueur, id, nom, lune, taille] ; un univers lu par une version
       d'avant n'a que les deux premiers : nom, lune et ordre restent vides. */
    const planetes = ((API && API.planets) || []).filter(x => String(x[1]) === String(id)).map(x => ({
      coords: x[0], nom: x[3] || '', id: +x[2] || 0,
      /* Une lune plus récente que l'univers publié se connaît par son rapport. */
      lune: x[4] != null ? {nom: x[4] || 'Lune', taille: +x[5] || 0} : rapportDe(x[0], true) ? {nom: 'Lune', taille: 0} : null,
      depart: departs.has(x[0]), departLune: departsLune.has(x[0]), proche: plusProche(x[0]),
      rapport: rapportDe(x[0], false), rapportLune: rapportDe(x[0], true)
    })).sort((a, b) => (a.lune ? 1 : 0) - (b.lune ? 1 : 0) || b.id - a.id);
    /* La plus faible : la moins chère à affronter, défense et flotte comprises,
       parmi les cibles dont un rapport dit les deux. Une valeur masquée
       n'est pas zéro : sa cible n'entre pas en compte. */
    let faible = null;
    for(const p of planetes) for(const [r, lune] of [[p.rapport, false], [p.rapportLune, true]]){
      if(!r || r.def == null || r.flotte == null) continue;
      const v = r.def + r.flotte;
      if(!faible || v < faible.valeur) faible = {coords: p.coords, lune, valeur: v};
    }
    return {id: String(id), nom: nom || `joueur ${id}`, statut, rang: sc ? sc[1] || null : null, vols: vs, planetes, faible};
  });
  return {joueurs, inconnus};
}
