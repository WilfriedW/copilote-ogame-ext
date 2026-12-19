/* ---------- les chantiers ----------
   Les files de construction d'une planète (`fileDe`, `enCours`, `fileBat`),
   et ce qui dit qu'une partie de l'empire a pris du retard : les mines
   déséquilibrées (`cibleMines`, `mineEnRetard`), les nanites et les robots
   (`naniteRetard`, `robotsOuNanites`), le labo (`laboEnRetard`, `labOkPour`),
   les recherches que le style de jeu vise (`profilVise`, `reglesRecherche`),
   et ce qu'un chantier fini dépose sur la planète (`addBuilt`).

   Domaine de l'issue #49. Il ne lit que le noyau, la production, la défense
   et le moteur de règles : le plan du jour l'importe, il n'importe pas le
   plan. */
import { DEF, defsOf } from '../defense/defense.js';
import { MISSILES } from '../defense/missiles.js';
import { S } from '../core/etat.js';
import { B, T } from '../core/formules.js';
import { buildTime } from '../core/serveur.js';
import { rankUpgrades, besoinEmpire, groupesPlanetes } from '../plan/vocations.js';
import { labPlanet, reqOk } from './centre.js';
import { parseC } from '../flotte/vaisseaux.js';
import { REGLES_PAR_ID, regle, regleActive, regleParam } from '../regles/moteur.js';
import { REGLES, aSoi } from '../regles/fichier.js';
/* Une file est occupée quand le jeu y montre un chantier, nommé ou non : même
   lecture que simulateDay. */
export const fileDe = (p, test) => (S.timers || []).filter(t => t && t.pid === p.id && test(t));
export const enCours = t => !t.done && t.end > Date.now();
export const fileBat = t => t.kind === 'b' || (t.kind === 'x' && t.queue === 'building');

/* La cible d'écart entre la mine de métal et celle de cristal : le style du
   profil, ajusté par la position. Lue dans rules.json, jamais saisie. Rien sans
   style ni position lisible : une cible inventée serait pire que pas de cible. */
function cibleMines(p){
  const st = S.profil && S.profil.style, mb = REGLES.mineBalance || {};
  if(!st || !aSoi(mb.byStyle, st) || !Number.isFinite(+mb.byStyle[st])) return null;
  const c = parseC(p && p.coords); if(!c) return null;
  let adj = null;
  for(const [k, v] of Object.entries(mb.byPosition || {})){
    const m = /^(\d+)-(\d+)$/.exec(k);
    if(m && c[2] >= +m[1] && c[2] <= +m[2] && Number.isFinite(+v)){ adj = +v; break; }
  }
  if(adj == null) return null;
  /* ISS-552 : sur une planète à cristal ou à deut, la mine du groupe monte
     jusqu'à la plus haute (RES_MINE_GROUPE). Le bonus métal du style l'en
     empêchait : C 90 3 visait +1, le cristal ne passait jamais devant. */
  const groupe = groupesPlanetes()[p.id], sansStyle = groupe === 'crystal' || groupe === 'deut';
  const r = {cible:(sansStyle ? 0 : +mb.byStyle[st]) + adj, actuel:(p.b.metal || 0) - (p.b.crystal || 0), position:c[2]};
  if(sansStyle) r.styleIgnore = groupe;
  return r;
}
/* La mine en retard sur la cible. Une bande de tolérance, des deux côtés, évite
   que la planète oscille d'une mine à l'autre à chaque session : d'un seul
   côté, le métal repartait dès un niveau sous la cible (ISS-135). */
/**
 * Les robots sous leur cible (INST_ROBOTS_TARGET) : la moitié de la plus haute
 * mine, plafonnée. Les deux nombres vivent dans rules.json, plus dans le plan.
 * @returns {{niveau:number, cible:number}|null}
 */
export function robotsEnRetard(p){
  const div = regleParam('INST_ROBOTS_TARGET', 'diviseur', 2);
  const cible = Math.min(regleParam('INST_ROBOTS_TARGET', 'plafond', 10), Math.floor(Math.max(p.b.metal, p.b.crystal) / (div > 0 ? div : 2)));
  return p.b.robot < cible ? {niveau:p.b.robot || 0, cible} : null;
}
export function mineEnRetard(p){
  const r = cibleMines(p); if(!r) return null;
  const tol = regleParam('RES_MINE_BALANCE', 'tolerance', 1);
  const k = r.actuel < r.cible - tol ? 'metal' : r.actuel > r.cible + tol ? 'crystal' : null;
  return k ? Object.assign({k}, r) : null;
}
/**
 * La mine du groupe de la planète (ENH-464), tant qu'elle n'a pas `-ecart`
 * niveaux d'avance sur la plus haute des deux autres. Le classement par
 * rentabilité la laisse en arrière pour de bon : une mine de deutérium coûte
 * environ quatre fois une mine de métal du même niveau et le froid ne lui
 * rend que 10 à 20 %. Choix de Wilfried : la mine de la ressource de la
 * planète mène (ENH-586, `ecart` −1) ; à 0, elle ne fait que rattraper, et
 * l'égalité laissait le classement monter le métal d'une planète à cristal.
 * @param {object} p planète (réelle ou simulée, même `id`)
 * @returns {{k:string, niveau:number, max:number}|null} `max` : la plus
 *   haute des deux autres mines
 */
export function mineDuGroupeEnRetard(p){
  const k = groupesPlanetes()[p && p.id];
  if(!k || !p.b) return null;
  const niveau = p.b[k] || 0, max = Math.max(...['metal', 'crystal', 'deut'].filter(x => x !== k).map(x => p.b[x] || 0));
  const ecart = Number(regleParam('RES_MINE_GROUPE', 'ecart', 0)) || 0;
  return niveau < max - ecart ? {k, niveau, max} : null;
}
export const signe = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
/* Ce qu'une règle d'installation pousse dans pickBuildings, calculé au même
   endroit pour le constat et pour le plan : sinon les deux finiraient par ne
   plus dire la même chose. */
export function naniteRetard(p){
  const max = Math.max(0, ...S.planets.map(x => x.b.nanite || 0)), n = p.b.nanite || 0;
  return n < max - regleParam('INST_NANITES_LAGGING', 'ecart', 2) && !reqOk(B.nanite.req, p).length ? {n, max} : null;
}
/**
 * ENH-227 : l'Usine de nanites N+1 se paie quand elle fait gagner plus de
 * temps sur les prochaines mines qu'elle n'en coûte. Chaque niveau divise par
 * deux le temps des chantiers : le gain est la moitié des durées des `horizon`
 * prochains niveaux de mines, pris dans l'ordre du classement du plan, sans
 * compter un niveau déjà en construction. Rend la montée, son temps, le gain
 * et les mines comptées ; null si la montée ne se paie pas.
 */
export function naniteRentable(p){
  if(reqOk(B.nanite.req, p).length) return null;
  const K = Math.max(1, Math.floor(regleParam('INST_NANITES_PAYBACK', 'horizon', 3)));
  const facteur = regleParam('INST_NANITES_PAYBACK', 'facteurGain', 1);
  const MINES = ['metal', 'crystal', 'deut'], b = Object.assign({}, p.b);
  for(const t of fileDe(p, t => fileBat(t) && enCours(t)))
    if(MINES.includes(t.k) && t.lvl) b[t.k] = Math.max(b[t.k] || 0, t.lvl);
  /* `q` est une copie hors de S.planets : monter ses mines ne change pas le
     besoin de l'empire, qui se calcule donc une fois pour les K tours. */
  const q = Object.assign({}, p, {b}), mines = [], besoin = besoinEmpire();
  for(let i = 0; i < K; i++){
    const u = rankUpgrades(q, besoin).find(x => MINES.includes(x.key) && x.payback < Infinity);
    if(!u) break;
    mines.push({k:u.key, lvl:u.lvl, secs:buildTime(u.key, u.lvl, q)});
    q.b = Object.assign({}, q.b, {[u.key]:u.lvl});
  }
  if(!mines.length) return null;
  const n = p.b.nanite || 0, tNan = buildTime('nanite', n + 1, p), gain = mines.reduce((a, m) => a + m.secs, 0) / 2;
  return gain >= facteur * tNan ? {n, vise:n + 1, tNan, gain, mines} : null;
}
/* Le plan ne propose jamais de robots au-delà de 10 : ce cas ne naît que d'une
   priorité du joueur. Le copilote la sert, et chiffre l'autre chemin. */
export function robotsOuNanites(p, lvl){
  if(!(lvl > 10) || (p.b.robot || 0) < 10 || reqOk(B.nanite.req, p).length) return null;
  return {robots:lvl, nanite:(p.b.nanite || 0) + 1, gain:((lvl + 1) / lvl).toFixed(2).replace('.', ',')};
}
/* Les labos que le Réseau fait compter : celui du centre, et les N meilleurs
   des autres planètes, N étant le niveau du Réseau (labEffectif). */
export function laboEnRetard(p){
  const n = S.tech.irn || 0, c = labPlanet();
  if(!n || !c || c.id === p.id || !((p.b.lab || 0) >= 1)) return null;
  const comptes = S.planets.filter(x => x.id !== c.id).sort((a, b) => (b.b.lab || 0) - (a.b.lab || 0)).slice(0, n);
  return comptes.some(x => x.id === p.id) && p.b.lab <= (c.b.lab || 0) - regleParam('INST_LAB_NETWORK', 'ecart', 3)
    ? {niveau:p.b.lab, centre:c.b.lab || 0} : null;
}
/* Le prérequis de labo d'une recherche, sur CETTE planète. `reqOk` lit le labo
   du centre (labLevel) : juste pour ce qui est débloqué, faux pour dire d'où on
   peut la lancer — un prérequis est une propriété de la planète. Les
   prérequis de technologie, eux, sont ceux de l'empire, et nextResearch ne rend
   que des pas déjà débloqués. */
export const labOkPour = (k, p) => (p.b.lab || 0) >= ((T[k].req || {}).lab || 0) && (p.b.lab || 0) >= 1;
/* Une recherche que le profil réclame : le style, ou un focus. */
export const profilVise = r => (Array.isArray(r.styles) && r.styles.includes(S.profil.style))
  || (Array.isArray(r.focus) && r.focus.some(f => (S.profil.focus || []).includes(f)));
/* Les pas de recherche que les règles poussent en tête de la feuille de route,
   derrière les priorités du joueur. Toute règle de condition techBelow y entre :
   en ajouter une au fichier ne demande pas de code. */
export function reglesRecherche(){
  const out = [];
  for(const id of Object.keys(REGLES_PAR_ID)){
    const r = regle(id);
    if(r.condition !== 'techBelow' || !regleActive(id) || !aSoi(T, r.tech) || !profilVise(r)) continue;
    if((S.tech[r.tech] || 0) < r.parametres.niveauCible) out.push([r.tech, r.parametres.niveauCible, '', id]);
  }
  return out;
}
/* Le chantier sort trois choses qui ne se rangent pas au même endroit : des
   vaisseaux, des foreuses que production() compte à part, et de la défense,
   comptée par type et par total. Chaque file le réinventait ; un seul endroit
   le dit, sinon un lot de lanceurs finit dans p.ships et ne défend rien. */
export function addBuilt(p, ships){
  for(const [k,n] of Object.entries(ships||{})){
    if(k==='crawl') p.crawlers=(p.crawlers||0)+n;
    /* Le détail part du relevé, pas de rien : sur une planète dont on ne
       connaissait que le total, poser {ll:2} effacerait les lanceurs déjà au
       sol et le plan les redemanderait un par un. */
    else if(DEF[k]){ const d = Object.assign({}, defsOf(p)); d[k] = (d[k]||0)+n; p.def=(p.def||0)+n; p.defs = d; }
    /* ENH-621 : un missile entre au silo, pas dans la défense au sol. */
    else if(MISSILES[k]){ const m = Object.assign({abm:0, ipm:0}, p.missiles); m[k] += n; p.missiles = m; }
    else { p.ships=p.ships||{}; p.ships[k]=(p.ships[k]||0)+n; }
  }
}
