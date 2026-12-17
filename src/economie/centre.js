/* ---------- le centre et son labo ----------
   La planète où vivent le labo et le chantier (`centreIndex`, `centrePlanet`,
   `centreWhy`), et ce qui s'en déduit : la planète de recherche et son labo
   (`labPlanet`, `labLevel`, `labEffectif`), la durée d'une recherche
   (`researchTime`), les prérequis qui manquent (`reqOk`), la planète des
   liens de page (`centreOrHub`) et celle qui porte la plus grosse soute
   (`cargoHomeIndex`).

   Domaine de l'issue #49. Le centre lit la production pour départager deux
   planètes, et le labo se lit sur le centre : les deux vivent ensemble, sans
   quoi la production et le centre se liraient l'un l'autre. Les plans de
   flotte, qui n'ont pas de centre (`FOCUS_VAISSEAU`), vivent ici pour la même
   raison. */
import { S } from '../core/etat.js';
import { B_SHORT, T, levelCost, POS } from '../core/formules.js';
import { planetById, planetIndexById } from '../core/planetes.js';
import { ecoSpeed, researchDiv } from '../core/serveur.js';
import { parseC } from '../flotte/vaisseaux.js';
import { production, mse } from './production.js';
import { tenueEnCours } from '../core/tenue.js';
/* Les plans qui vivent de leurs vaisseaux. Ils partagent deux conséquences :
   pas de centre, parce que les planètes doivent rester dispersées — le wiki le
   dit du joueur de flotte, et un pilleur est une cible pour la même raison —
   et les Mécas en tête des formes de vie, pour le chantier et les vaisseaux. */
export const FOCUS_VAISSEAU = {fleet:1, raid:1};
/* Le centre d'abord : une recherche se lance depuis une planète, et c'est son
   labo à elle qui en fixe la durée et les prérequis. Sans centre — joueur de
   flotte, planète unique — on retombe sur le plus haut labo de l'empire,
   c'est-à-dire sur le comportement d'avant. */
/** La planète de recherche habituelle : celle d'où la dernière recherche est
    partie, sinon le centre. C'est à elle que « recherche à l'arrêt » se rattache. */
export function planeteRecherche(){ return planetById(S.rechPid) || labPlanet(); }
export function labPlanet(){ return centrePlanet() || S.planets.reduce((a,p)=>(!a || p.b.lab>a.b.lab) ? p : a, null); }
/* Le labo du centre, et non plus le maximum de l'empire : les deux
   coïncidaient tant que le centre était par construction la planète du plus
   haut labo, et ils divergent dès que le joueur reprend la main. Annoncer le
   maximum ferait promettre une durée que le jeu ne tiendra pas, et lancer une
   recherche depuis un labo trop petit. */
export function labLevel(){ const p = labPlanet(); return p ? (p.b.lab || 0) : 0; }
/**
 * Le niveau de labo qui décide de la VITESSE d'une recherche, Réseau compris.
 * Le Réseau de recherche intergalactique relie les N meilleurs labos des autres
 * planètes à celui d'où part la recherche, N étant son niveau : la durée se
 * calcule sur la somme. Page officielle de Gameforge : « Effective Lab Level =
 * Main Lab Level + Sum of N highest Colony Lab Levels (N = IRN Level) », avec
 * l'exemple 15 + 4×12 = 63.
 *
 * Il ne faut pas confondre avec `labLevel()`, qui décide de ce qui est
 * DÉBLOQUÉ : un prérequis est une propriété de la planète, et le Réseau n'aide
 * jamais à le remplir. Les deux questions passaient par la même fonction, donc
 * les labos des autres planètes ne servaient à rien.
 *
 * Seuls comptent les labos qui ont au moins le niveau de labo que la
 * recherche demande (ENH-138, règle du jeu confirmée par Wilfried, page
 * Intergalactic Research Network) : un labo 2 n'aide pas une recherche qui
 * exige un labo 7. Le sort des lunes reste non sourcé (le wiki fandom répond
 * 402) ; on somme les N plus hauts tels quels.
 * Lit `S.planets`, donc marche aussi sur l'empire simulé que `simulateDay`
 * met à la place : ses copies portent `b`, le seul champ touché ici.
 * @param {number} [requis] niveau de labo que la recherche demande ; 0 compte tous les labos
 * @returns {number} niveau de labo effectif
 */
export function labEffectif(requis){
  const p = labPlanet(); if(!p) return 0;
  const mien = p.b.lab || 0;
  const n = Math.max(0, Math.trunc(+S.tech.irn) || 0);
  if(!n) return mien;
  const min = Math.max(0, +requis || 0);
  const autres = S.planets.filter(x => x !== p).map(x => x.b.lab || 0).filter(l => l >= min).sort((a,b) => b-a);
  return mien + autres.slice(0, n).reduce((a,b) => a+b, 0);
}
/**
 * Monter le labo de cette planète au niveau `lvl` accélère-t-il la recherche ?
 * Oui pour le centre ; ailleurs, seulement si ce labo entre alors parmi les N
 * meilleurs que le Réseau relie (labEffectif). Un labo hors du Réseau ne sert
 * qu'à débloquer, jamais à aller plus vite (ISS-613).
 * @param {string} id planète (id local)
 * @param {number} lvl niveau visé
 * @returns {boolean}
 */
export function laboAccelere(id, lvl){
  const c = labPlanet();
  if(!c || c.id === id) return true;
  const n = Math.max(0, Math.trunc(+S.tech.irn) || 0);
  if(!n) return false;
  const autres = S.planets.filter(x => x.id !== c.id && x.id !== id).map(x => x.b.lab || 0).sort((a,b) => b-a);
  return autres.length < n || lvl > autres[n-1];
}
/** Research time in seconds. */
export function researchTime(key, L){
  const c = levelCost(T[key], L);
  let h = (c[0]+c[1]) / (1000 * (1+labEffectif((T[key].req || {}).lab)) * ecoSpeed() * researchDiv());
  if(S.settings.cls==='explorer') h *= .75;
  return Math.max(1, h*3600);
}
export function reqOk(req, p){
  const miss=[];
  if(!req) return miss;
  if(req.lab && labLevel()<req.lab) miss.push(`Labo ${req.lab}`);
  if(req.b) for(const [k,v] of Object.entries(req.b)) if(!p || p.b[k]<v) miss.push(`${B_SHORT[k]} ${v}`);
  if(req.t) for(const [k,v] of Object.entries(req.t)) if(S.tech[k]<v) miss.push(`${T[k].n.replace('Technologie ','')} ${v}`);
  return miss;
}
/** Ce que cette planète produit entre deux connexions, en métal. */
export function tournee(p){ const r = production(p); return mse(r.m, r.c, r.d) * Math.max(15,+S.day.interval||90)/60; }
export function hubIndex(){ let best=0; S.planets.forEach((p,i)=>{ if(p.b.lab+p.b.shipyard > S.planets[best].b.lab+S.planets[best].b.shipyard) best=i; }); return best; }
/* ---------- le centre ---------- */
/* La planète où vivent le labo et le chantier. Le wiki l'appelle Vault Planet
   et dit ce qu'on y fait : « should build most of your fleets, defenses, and
   do most of the research ». Il en donne aussi les trois règles, et ce sont
   elles qu'on applique ici : c'est la plus grande planète ; ce n'est pas la
   planète mère, dont le nombre de cases est borné ; et un joueur de flotte
   n'en veut pas, ses planètes devant rester dispersées.
   Ce que ça corrige : `labP` prenait la planète au plus haut labo, donc, sur
   un empire neuf où toutes sont à zéro, la première de la liste — la mère.
   Le premier labo de la partie atterrissait par accident et y restait, la
   règle se nourrissant d'elle-même. */
/** L'index du centre dans S.planets, ou -1 quand l'empire n'en a pas. */
export function centreIndex(auto){
  /* Sous `sousTenue`, l'empire ne bouge pas : le classement d'une planète
     demandait le centre jusqu'à mille fois par journée simulée (ENH-503). */
  const tenue = tenueEnCours(), cle = auto ? 'centreAuto' : 'centre';
  if(tenue){
    if(!(cle in tenue)) tenue[cle] = centreCalcule(auto);
    return tenue[cle];
  }
  return centreCalcule(auto);
}
function centreCalcule(auto){
  const P = S.planets;
  /* Une planète seule n'est le centre de rien, et le joueur de flotte n'en
     veut pas : dans les deux cas tout le reste retombe sur l'ancien
     comportement. */
  if(P.length < 2 || FOCUS_VAISSEAU[S.day.focus]) return -1;
  if(!auto && S.centre){ const i = planetIndexById(S.centre); if(i >= 0) return i; }
  /* Les cases décident tant que rien n'est bâti, le bâti décide ensuite : un
     bâtiment payé est payé, et en déplacer un coûterait tout ce qu'il a déjà
     coûté. Le centre ne bouge donc jamais de lui-même. */
  /* Seul le labo décide. Le chantier n'a aucune prétention sur le centre : le
     laisser derrière ne coûte rien, puisqu'une colonie monte le sien dès
     qu'elle en a besoin. Le labo, lui, est suivi par `labP` et `labLevel()` :
     un centre posé ailleurs ferait repayer un labo déjà payé, et c'est le pire
     conseil que le copilote puisse donner. Le faire décider par le chantier
     faisait exactement ça — une colonie au chantier plus haut que le labo de
     la mère emportait la recherche — et faisait bouger le centre tout seul au
     premier chantier de transporteur. */
  const cases = p => ((POS[(parseC(p.coords)||[])[2]] || {}).avg) || 0;
  const pose = P.some(p => (p.b.lab||0) > 0);
  const note = p => pose ? (p.b.lab||0) : cases(p);
  /* Chaque planète une fois : la boucle relisait la tenante à chaque tour, et
     centreIndex() se rappelle des milliers de fois par journée simulée. */
  const vals = [];
  const valeur = p => { const i = P.indexOf(p); if(vals[i] === undefined){ const r = production(p); vals[i] = mse(r.m, r.c, r.d); } return vals[i]; };
  /* À note égale la production départage ; à production égale, l'index le
     plus grand l'emporte, c'est-à-dire une colonie plutôt que la mère. Seules
     les planètes à la note la plus haute se départagent : comparer d'abord
     les autres entre elles, comme le faisait un seul passage, calculait la
     production de planètes qui ne pouvaient pas gagner (ENH-479). */
  const notes = P.map(note);
  let best = 0;
  for(let i = 1; i < P.length; i++) if(notes[i] > notes[best]) best = i;
  for(let i = best + 1; i < P.length; i++){
    if(notes[i] === notes[best] && valeur(P[i]) >= valeur(P[best])) best = i;
  }
  return best;
}
/** L'index du centre, ou celui que `hubIndex` désignait avant lui : les liens
    de page n'ont besoin que d'une planète, et sans centre rien ne change. */
export function centreOrHub(){ const i = centreIndex(); return i >= 0 ? i : hubIndex(); }
/** L'index de la planète qui porte la plus grosse soute — la même mesure que
    `donorsOf` pour choisir sa base. 0 quand aucune n'a de transporteur. */
export function cargoHomeIndex(){
  const cargo = p => (((p.ships||{}).lc)||0)*25000 + (((p.ships||{}).sc)||0)*5000;
  let best = 0;
  S.planets.forEach((p,i)=>{ if(cargo(p) > cargo(S.planets[best])) best = i; });
  return best;
}
/** Ce qu'on ajoute à la raison d'un bâtiment d'empire : pourquoi là et pas
    ailleurs. Vide quand l'empire n'a pas de centre. */
/* La même phrase sur la carte du plan et sur celle de pickBuildings : écrite
   deux fois, elles auraient dérivé. */
export const POURQUOI_LABO = 'Débloque la recherche suivante.';
export function centreNote(){ return centreIndex() >= 0 ? ' Ton centre : c\'est de là que partent tes recherches et tes vaisseaux.' : ''; }
/** Le centre, ou null. */
export function centrePlanet(){ const i = centreIndex(); return i >= 0 ? S.planets[i] : null; }
/** Pourquoi le copilote a désigné cette planète, ou '' quand c'est le joueur
    qui l'a désignée : une raison qu'on n'a pas donnée ne se conteste pas. */
export function centreWhy(){
  const i = centreIndex();
  /* Elle ne se tait que si le joueur a choisi autrement que le conseil :
     confirmer le conseil ne doit pas faire disparaître sa raison au moment
     même où il est d'accord avec elle. */
  if(i < 0 || i !== centreIndex(true)) return '';
  const p = S.planets[i];
  if((p.b.lab||0) > 0) return `elle porte déjà le labo ${p.b.lab} : le déplacer coûterait tout ce qu'il a coûté`;
  const pos = (parseC(p.coords) || [])[2], avg = ((POS[pos] || {}).avg) || 0;
  return avg ? `position ${pos}, ${avg} cases en moyenne : un centre est d'abord de la place` : '';
}

