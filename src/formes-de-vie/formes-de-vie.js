/* ---------- les formes de vie ----------
   Les espèces installées (`readLifeforms`), le coût
   d'un niveau et ce qu'on en retient (`lfCost`, `lfRemember`, `lfMerge`),
   les bâtiments à proposer (`lfCandidates`), l'espèce conseillée par
   position (`lfPourPos`, `bestLifeform`), les paliers de population, et les
   règles du moteur propres aux formes de vie, qui s'inscrivent dans EVAL.
   Les espèces et la race d'une planète (`LIFEFORMS`, `raceDe`) vivent dans
   cases.js : le moteur les lit, et ce module importe le moteur.

   Module de domaine (issue #49). Le rendu (`raceRows`, `lfRows`, `lfBloc`,
   `lfSettingsHtml`), le relevé des pages du jeu (`lfRelance`) et le bonus de
   production (`lfBonusOf`) restent dans app.js jusqu'à leurs étapes. Ce
   module emprunte encore à app.js les priorités, les files et la page du
   jeu : ce cycle-là est toléré tant qu'app.js existe, et rien n'y est lu au
   chargement. */
import { LF_RACES, LIFEFORMS, speciesOfPlanet, lfNomConnu, lfIds, lfNom, raceDe } from './cases.js';
import { S } from '../core/etat.js';
import { satEnergy, POS, B, levelCost } from '../core/formules.js';
import { fmt } from '../core/format.js';
import { dur } from '../core/temps.js';
import { fileDe, enCours } from '../economie/chantiers.js';
import { LF_READ_TTL, prodOf, production, planeteDurable, mse } from '../economie/production.js';
import { parseC } from '../flotte/vaisseaux.js';
import { goUrl } from '../jeu/liens.js';
import { priosLf, prioPalier } from '../plan/priorites.js';
import { rankUpgrades } from '../plan/vocations.js';
import { FOCUS_VAISSEAU } from '../economie/centre.js';
import { REGLES_PAR_ID, EVAL, regle, regleActive, regleTexte } from '../regles/moteur.js';
import { REGLES, aSoi } from '../regles/fichier.js';

/**
 * Le prix relevé vaut-il encore ? Il a été lu pour un niveau précis ; dès que
 * la case monte, il décrit un palier déjà franchi. La liste donne le niveau
 * courant à chaque visite, le panneau de détail ne se rouvre pas tout seul :
 * c'est la comparaison des deux qui dit si le chiffre est encore bon.
 * @param {object} v case relevée
 * @returns {boolean}
 */
function lfPriced(v){
  return !!(v && v.cost && v.cost.some(x=>x>0) && v.secs > 0
    && v.next === (v.lvl || 0) + 1);
}

/* Une case que le jeu refuse de construire, et que le plan ne sait pas
   débloquer : prérequis absent, ou population trop faible. Un seul garde, parce
   que trois appelants l'oubliaient chacun de leur côté — le plan, le relevé qui
   va ouvrir une case pour la chiffrer, et la carte qui réclame un prix — et
   qu'un état de plus devait les corriger tous les trois d'un coup.
   Le manque de ressources, lui, n'est pas un mur : le plan sait quand le stock
   sera là, c'est tout son intérêt. La population, il ne la modélise pas. */
/* ISS-758 : une case hors de la grille (réinitialisée, ou remplacée par une
   recherche d'une autre race) ne se lance pas : le jeu grise « Rechercher ». */
export const lfBloquee = v => !v || v.horsCase === true || v.state === 'locked' || v.state === 'pop';

/**
 * Cette case a-t-elle encore quelque chose à apprendre au copilote, qu'il
 * n'obtient qu'en l'ouvrant dans le jeu ? Le prix du prochain niveau, lu ou
 * estimé, et sa durée. Une case qu'on sait chiffrer mais que le plan écarte
 * (ENH-143 : elle ne produit rien) n'a plus rien à dire : la rouvrir ne la
 * rendrait pas plus utile. C'est la même question pour la carte qui le
 * réclame au joueur et pour le relevé qui l'ouvre à sa place : y répondre à
 * deux endroits, c'est ce qui laissait la carte réclamer ce que le relevé ne
 * cherchait plus.
 * @param {object} v case relevée
 * @returns {boolean}
 */
export const lfAOuvrirCase = v => !lfBloquee(v) && (!(v.secs > 0) || !lfCost(v, (v.lvl || 0) + 1));

/* Bornes de bon sens sur ce que le jeu publie : un niveau de case et un prix
   lus sur une page ne doivent jamais faire grossir la mémoire ni les calculs. */
const LF_LVL_MAX = 1000;
const LF_COST_MAX = 1e15;
/* Les coûts montent d'un niveau à l'autre. Un facteur hors de [1, 5] veut dire
   que les deux prix vus ne peuvent pas être justes ensemble (un bonus de coût a
   changé entre les deux) : on ne chiffre pas, plutôt que de chiffrer faux. */
const LF_FACTOR_MAX = 5;
/* Niveaux de prix gardés par case : deux suffisent au facteur, dix laissent de
   quoi le vérifier sans que le stockage grossisse. */
const LF_SEEN_KEEP = 10;

/**
 * Un coût lu, ramené à trois nombres finis entre 0 et LF_COST_MAX.
 * @param {number[]} c coût brut
 * @returns {number[]} [métal, cristal, deutérium]
 */
function lfClampCost(c){
  return [0,1,2].map(i => { const x = +(c || [])[i]; return Number.isFinite(x) ? Math.min(Math.max(x, 0), LF_COST_MAX) : 0; });
}

/**
 * Mémoire des prix vus d'une case : ajoute celui que vient de lire le panneau
 * de détail (prix du niveau `next`, avec l'heure de lecture) et ne garde que
 * les dix niveaux les plus hauts.
 * @param {object} prev case déjà connue (seen, seenAt), ou undefined
 * @param {object} v lecture de la case
 * @returns {{seen:object, seenAt:object}} prix {niveau:[m,c,d]} et heures {niveau:ms}
 */
function lfRemember(prev, v){
  const seen = Object.assign({}, prev && prev.seen), seenAt = Object.assign({}, prev && prev.seenAt);
  const n = Math.floor(+v.next);
  if(n >= 1 && n <= LF_LVL_MAX && Array.isArray(v.cost) && v.cost.some(x=>x>0)){ const c = lfClampCost(v.cost); /* l'heure ne bouge que si le prix est nouveau ou change */ if(!seen[n] || !seen[n].every((x,i)=>x===c[i])) seenAt[n] = Date.now(); seen[n] = c; }
  Object.keys(seen).map(Number).sort((a,b)=>b-a).slice(LF_SEEN_KEEP).forEach(k=>{ delete seen[k]; delete seenAt[k]; });
  return {seen, seenAt};
}

/**
 * Met en commun, entre planètes, ce que chaque case de forme de vie a coûté.
 *
 * Le prix d'une case ne dépend pas de la planète : l'identifiant porte déjà
 * l'espèce, donc la même case coûte la même chose partout où elle existe. Tant
 * que chaque planète ne se fiait qu'à ses propres lectures, le copilote ne
 * comparait que la case qu'on venait d'ouvrir — et la désignait donc
 * forcément, quelle qu'elle soit. En commun, un relevé apprend autant de cases
 * que le joueur a de planètes, et les niveaux différents d'une planète à
 * l'autre donnent enfin de quoi extrapoler le facteur.
 *
 * La durée, elle, est empruntée faute de mieux : elle dépend du chantier de la
 * planète autant que de la case. On ne la prête qu'à une planète qui n'en a
 * aucune, et la première lecture locale la remplace — comme pour le prix, le
 * local prime toujours.
 */
export function lfMetEnCommun(){
  const pool = {};
  const sac = id => (pool[id] = pool[id] || {niveaux:{}, secs:0});
  const pose = (id, n, cost, at) => {
    if(!(n >= 1 && n <= LF_LVL_MAX) || !Array.isArray(cost) || !cost.some(x=>x>0)) return;
    const b = sac(id), vu = b.niveaux[n];
    // deux planètes peuvent diverger après une mise à jour du jeu : la plus récente gagne
    if(!vu || (at || 0) > (vu.at || 0)) b.niveaux[n] = {cost: lfClampCost(cost), at: at || 0};
  };
  for(const p of S.planets) for(const [id, v] of Object.entries(p.lf || {})){
    if(!v) continue;
    for(const [n, c] of Object.entries(v.seen || {})) pose(id, +n, c, (v.seenAt || {})[n]);
    if(lfPriced(v)) pose(id, v.next, v.cost, (v.seenAt || {})[v.next]);
    if(v.secs > 0) sac(id).secs = Math.max(sac(id).secs, v.secs);
    if([0,1,2].includes(v.eff)) sac(id).eff = v.eff;
  }
  for(const p of S.planets) for(const [id, v] of Object.entries(p.lf || {})){
    const b = pool[id];
    if(!b || !v) continue;
    const seen = {}, seenAt = {};
    for(const [n, e] of Object.entries(b.niveaux)){ seen[n] = e.cost; seenAt[n] = e.at; }
    Object.assign(seen, v.seen || {});
    Object.assign(seenAt, v.seenAt || {});
    // même borne qu'une lecture seule : les dix niveaux les plus hauts
    Object.keys(seen).map(Number).sort((a, b2) => b2 - a).slice(LF_SEEN_KEEP)
      .forEach(k => { delete seen[k]; delete seenAt[k]; });
    v.seen = seen; v.seenAt = seenAt;
    if(!(v.secs > 0) && b.secs > 0) v.secs = b.secs;
    /* L'effet aussi tient à la case, pas à la planète. Sans lui, une case
       chiffrée grâce à une autre planète passait pour muette (ENH-143) : ni
       proposée, ni rouverte, puisqu'on en savait déjà le prix. */
    if(![0,1,2].includes(v.eff) && b.eff != null) v.eff = b.eff;
  }
}

/**
 * Adopte la lecture d'une case sans perdre ce que les lectures précédentes
 * avaient appris : les prix vus, et la durée quand la liste n'en porte pas.
 * @param {object} prev case déjà connue, ou undefined
 * @param {object} cur lecture du jour
 * @returns {object} case fusionnée
 */
/**
 * La case de vie que la page du jeu a vue en chantier dans la file `queue`
 * (ISS-570) : le minuteur de la file n'en dit pas toujours l'identifiant, et
 * sans lui la ferme qui monte ne servait pas les affamés. Une seule case
 * marquée, sinon on ne sait pas.
 * @param {object} p planète de l'état
 * @param {string} queue lfbuilding | lfresearch
 * @returns {number|null}
 */
export function lfCaseQuiMonte(p, queue){
  const ids = Object.entries((p && p.lf) || {}).filter(([id, v]) => v && v.monte && lfQueue(id) === queue).map(([id]) => +id);
  return ids.length === 1 ? ids[0] : null;
}
export function lfMerge(prev, cur){
  const out = Object.assign({}, cur, lfRemember(prev, cur));
  if(!cur.cost && prev && prev.secs > 0 && !(cur.secs > 0)) out.secs = prev.secs;
  /* Le nom se garde : une page relue depuis une version qui ne le relevait pas,
     ou un relevé partiel, rendrait la case anonyme alors qu'on la connaît. */
  const nom = cur.nom || cur.name || (prev && (prev.nom || prev.name));
  /* Replafonné ici aussi : une sauvegarde d'avant le plafond, ou un relevé
     d'une version plus ancienne, porterait un nom sans bornes. */
  if(typeof nom === 'string' && nom) out.nom = nom.slice(0, 80); else delete out.nom;
  /* L'effet ne se lit que sur le panneau de détail, que le joueur n'ouvre
     qu'une fois : une lecture de la liste l'effacerait. */
  const eff = [0,1,2].includes(cur.eff) ? cur.eff : ([0,1,2].includes(prev && prev.eff) ? prev.eff : null);
  if(eff === null) delete out.eff; else out.eff = eff;
  return out;
}

/**
 * Prix d'une case de forme de vie à un niveau donné, lu ou estimé. Les coûts
 * suivent base × facteur^(n−1) : deux niveaux vus donnent le facteur, projeté
 * depuis le plus haut. Un prix lu à ce niveau prime toujours.
 * @param {object} v case relevée (lvl, next, cost, secs, seen)
 * @param {number} niveau niveau visé
 * @returns {{cost:number[], src:'lu'|'estimé', at?:number}|null} `at` : heure de lecture d'un prix lu ;
 *   null quand rien ne permet de chiffrer
 */
export function lfCost(v, niveau){
  const n = Math.floor(+niveau);
  if(!v || !(n >= 1)) return null;
  if(lfPriced(v) && v.next === n) return {cost: lfClampCost(v.cost), src:'lu', at:(v.seenAt || {})[n]};
  const seen = v.seen || {};
  const nv = Object.keys(seen).map(Number).filter(k=>Number.isInteger(k) && k >= 1 && k <= LF_LVL_MAX).sort((a,b)=>a-b);
  if(seen[n] && lfClampCost(seen[n]).some(x=>x>0)) return {cost: lfClampCost(seen[n]), src:'lu', at:(v.seenAt || {})[n]};
  if(nv.length < 2) return null;
  const n1 = nv[nv.length-2], n2 = nv[nv.length-1];
  const c1 = lfClampCost(seen[n1]), c2 = lfClampCost(seen[n2]);
  const j = [0,1,2].find(i=>c1[i] > 0 && c2[i] > 0);
  if(j === undefined) return null;
  const f = Math.pow(c2[j]/c1[j], 1/(n2-n1));
  if(!(f >= 1 && f <= LF_FACTOR_MAX)) return null;
  const raw = c2.map(x=>Math.round(x * Math.pow(f, n-n2)));
  return raw.every(x=>Number.isFinite(x) && x <= LF_COST_MAX) ? {cost: raw, src:'estimé'} : null;
}

const LF_RES_NOM = ['métal', 'cristal', 'deutérium'];
/* ISS-538 : un bâtiment de forme de vie n'augmente que la production de sa
   planète (« sur la planète », dit le jeu) ; une recherche, celle de tout le
   compte (« sur toutes les planètes », Technique de catalyse). La file suffit
   à le dire, sans attendre une relecture du panneau de détail. */
const lfPortee = id => lfQueue(id) === 'lfresearch' ? 'sur toutes les planètes' : 'sur cette planète';
/* ENH-143 : ce que rules.json dit des cases qui ne servent plus. Une case au
   plafond n'est plus proposée : le niveau suivant ne rapporte rien. Portée
   « compte » : il suffit qu'une planète l'atteigne (Ambassadeurs
   intergalactiques, niveau 1 sur une seule planète, d'après la FAQ Lifeforms). */
function lfPlafondDef(id){
  const t = REGLES.lfPlafonds, x = t && typeof t === 'object' && aSoi(t, String(id)) ? t[String(id)] : null;
  return x && Number.isFinite(+x.niveau) && +x.niveau >= 0 ? {niveau:+x.niveau, portee:x.portee === 'compte' ? 'compte' : 'planete'} : null;
}
const lfNiv = (p, id) => +(((p && p.lf) || {})[id] || {}).lvl || 0;
/** Le plafond de la case `id` sur `p`, et s'il est atteint ; null sans plafond. */
export function lfPlafond(p, id){
  const d = lfPlafondDef(id); if(!d) return null;
  const n = d.portee === 'compte' ? Math.max(lfNiv(p, id), ...S.planets.map(x => lfNiv(x, id))) : lfNiv(p, id);
  return {niveau:d.niveau, portee:d.portee, atteint:n >= d.niveau};
}
/* Une case sans effet de production que rules.json rend proposable quand même. */
const lfUtile = id => Array.isArray(REGLES.lfUtiles) && REGLES.lfUtiles.map(Number).includes(+id);
/* Les cases productives se rangent par tranches de prix comptées depuis la
   moins chère : la première tranche va jusqu'à `lfCoutProche` fois son prix.
   Dans une tranche, la moins montée passe devant. Des tranches plutôt qu'une
   comparaison deux à deux, pour que le tri reste un ordre. */
const lfTranche = (c, min) => { const r = +REGLES.lfCoutProche > 1 ? +REGLES.lfCoutProche : 1.25, v = mse(...c.cost);
  return v > 0 && min > 0 ? Math.floor(Math.log(v / min) / Math.log(r) + 1e-9) : 0; };
/* ENH-718 : la production des mines de la planète, sans les bonus. C'est la
   base des bâtiments de forme de vie : sur les relevés de Wilfried, Fusion
   magmatique 12 rend 24 % de la ligne « Mine de métal », pas du total. */
const MINES_LIGNES = [/^mine de m[ée]tal/i, /^mine de cristal/i, /^synth[ée]tiseur de deut/i];
function lfBaseMines(p){
  const r = prodOf(p);
  if(!r || !Array.isArray(r.rows) || !(Date.now() - r.at < LF_READ_TTL)) return null;
  const v = MINES_LIGNES.map((re, j) => { const l = r.rows.find(x => x && re.test(String(x.label || ''))); return l && Array.isArray(l.v) ? +l.v[j] : NaN; });
  return v.every(Number.isFinite) ? v : null;
}
/**
 * En combien d'heures le prochain niveau d'un bâtiment de forme de vie se
 * rembourse, même unité que `payback` de `rankUpgrades`. L'énergie et la
 * population ne sont pas comptées : le jeu ne les publie pas case par case.
 * @param {object} p planète
 * @param {number} id la case
 * @param {number[]} cost prix du niveau
 * @returns {number|null} null quand le rendement ou la production manque
 */
export function lfRetour(p, id, cost){
  const t = (REGLES.lfRendement || {}).parNiveau, taux = t && aSoi(t, String(id)) ? t[String(id)] : null;
  const base = Array.isArray(taux) ? lfBaseMines(p) : null;
  if(!base) return null;
  const gain = mse(...base.map((b, j) => b * (+taux[j] || 0) / 100));
  return gain > 0 ? mse(...cost) / gain : null;
}
/* Ce que la planète doit encore monter pour ouvrir `id`, prérequis des
   prérequis compris : {case: niveau}. `vus` arrête une table qui tournerait
   en rond. */
function lfManquants(p, id, out = {}, vus = new Set()){
  const t = REGLES.lfPrerequis;
  if(vus.has(+id) || !t || !aSoi(t, String(id)) || !Array.isArray(t[String(id)])) return out;
  vus.add(+id);
  for(const [q, n] of t[String(id)]){
    if(lfNiv(p, q) >= n) continue;
    out[q] = Math.max(out[q] || 0, n);
    lfManquants(p, q, out, vus);
  }
  return out;
}
/**
 * ENH-718 : les cases de production que la planète n'a pas encore ouvertes, et
 * ce qui les ouvre. Leurs premiers niveaux sont les moins chers de tous, et
 * rien ne disait au joueur quel bâtiment les débloquait.
 * @param {object} p planète
 * @returns {{id:number, manque:object, retour:number}[]} `retour` en heures,
 *   prérequis compris ; Infinity quand un prix de la chaîne manque
 */
function lfVerrouillees(p){
  const rg = REGLES.lfRendement || {}, nb = +rg.niveauxComptes >= 1 ? Math.floor(+rg.niveauxComptes) : 1;
  return Object.keys(rg.parNiveau || {}).filter(id => ((p.lf || {})[id] || {}).state === 'locked').flatMap(id => {
    const manque = lfManquants(p, id), qs = Object.keys(manque);
    if(!qs.length) return [];
    const prix = [];
    for(const q of qs) for(let n = lfNiv(p, q) + 1; n <= manque[q]; n++) prix.push(lfCost(p.lf[q], n));
    /* Les premiers niveaux dont le prix est connu, au moins le premier. */
    const niveaux = [], n0 = lfNiv(p, id);
    for(let n = n0 + 1; n <= n0 + nb; n++){ const c = lfCost(p.lf[id], n); if(!c) break; niveaux.push(c); }
    const somme = prix.concat(niveaux).reduce((a, c) => c ? a.map((x, j) => x + c.cost[j]) : a, [0, 0, 0]);
    const h = niveaux.length && prix.every(Boolean) ? lfRetour(p, id, somme) : null;
    return [{id:+id, manque, retour: h === null ? Infinity : h / niveaux.length}];
  });
}
/**
 * Ce bâtiment rembourse-t-il trop lentement pour passer devant les mines ?
 * « À fond » donne aux formes de vie une avance (`margeMines`), pas un
 * chèque en blanc : Fusion à haute énergie 11 mettait 333 jours à se
 * rembourser, la mine de métal de la même planète 38.
 * @param {object} c candidat de `lfCandidates`
 * @param {number} mine retour en heures de la meilleure mine de la planète
 */
export function lfTropLent(c, mine){
  const m = +(REGLES.lfRendement || {}).margeMines;
  return !c.n2 && Number.isFinite(c.retour) && mine > 0 && mine < Infinity && c.retour > mine * (m > 0 ? m : 1);
}
/**
 * ENH-720 (demande de Wilfried) : le niveau du bâtiment de conversion qui ouvre
 * le prochain emplacement de recherche. Une recherche de forme de vie vaut
 * pour toutes les planètes, et rien ne menait à celles de niveau 2.
 * @param {object} p planète
 * @returns {{id:number, niveau:number, rang:number, seuil:number}|null} null
 *   sans relevé de population, sans emplacement à ouvrir ou au-delà du prix
 */
export function lfVersN2(p){
  const rg = REGLES.lfRecherchesN2 || {}, race = raceDe(p).race, id = race && aSoi(rg.batiments || {}, race) ? +rg.batiments[race] : 0;
  const v = (p.lf || {})[id], pop = p.vie && p.vie.pop, part = +rg.partParNiveau / 100;
  if(!v || !(pop > 0) || !(part > 0)) return null;
  const n = lfNiv(p, id), ouverts = new Set(lfIds(p).filter(x => lfQueue(x) === 'lfresearch').map(x => x % 100));
  /* La part atteinte au niveau actuel, et non `vie.n2` : pendant la journée
     simulée le bâtiment monte, le relevé de population non. */
  const suivant = Object.entries(rg.seuils || {}).map(([r, x]) => [+r, +x]).sort((a, b) => a[0] - b[0])
    .find(([r, x]) => !ouverts.has(r) && pop * n * part < x);
  if(!suivant) return null;
  const [rang, seuil] = suivant, niveau = Math.ceil(seuil / (pop * part) - 1e-9);
  let prix = 0;
  const pr = production(p), max = mse(pr.m, pr.c, pr.d) * (+rg.heuresProd || 0);
  for(let k = n + 1; k <= niveau; k++){
    const c = lfCost(v, k);
    /* Un niveau pas encore vu ne se chiffre pas : le premier suffit à avancer,
       les autres se liront en montant. */
    if(!c) break;
    prix += mse(...c.cost);
    if(prix > max) return null;
  }
  return {id, niveau, rang, seuil};
}
/* Les lignes que le jeu affiche avant tout bonus : la part d'une case de forme
   de vie se compte sur elles. */
const ENERGIE_LIGNES = /^(centrale [ée]lectrique|satellite solaire)/i;
/**
 * ENH-722 (demande de Wilfried) : la case de forme de vie qui donne de
 * l'énergie, quand la planète en manque ou que sa meilleure mine attend une
 * centrale, et qu'elle la donne moins cher que la centrale solaire.
 * Verrouillée, c'est ce qui l'ouvre qui se propose, prérequis compris dans le
 * prix comme pour les cases de production.
 * @param {object} p planète
 * @returns {{id:number, manque:object|null, gain:number, fois:number}|null}
 *   `manque` : {case: niveau} à monter d'abord ; `gain` en énergie sur les
 *   niveaux comptés ; `fois` moins cher que la centrale solaire
 */
export function lfPourEnergie(p){
  const rg = REGLES.lfEnergie || {}, t = rg.batiments || {}, lf = p.lf || {};
  const id = Object.keys(t).find(x => lf[x]);
  /* Un niveau déjà lancé par le plan : l'énergie relevée ne le compte pas
     encore, en proposer un second se ferait sur un manque peut-être comblé. */
  if(!id || lf[id].state === 'pop' || (p.lfMonte || {})[id]) return null;
  const manque = lf[id].state === 'locked' ? lfManquants(p, id) : null;
  if(manque && !Object.keys(manque).length) return null;
  const rel = prodOf(p);
  if(!rel || !Array.isArray(rel.rows) || !(Date.now() - rel.at < LF_READ_TTL)) return null;
  const x = t[id], n = lfNiv(p, id), prix = [], nb = manque && +rg.niveauxComptes >= 1 ? Math.floor(+rg.niveauxComptes) : 1;
  for(const [q, a] of Object.entries(manque || {})) for(let k = lfNiv(p, q) + 1; k <= a; k++) prix.push(lfCost(lf[q], k));
  if(!prix.every(Boolean)) return null;
  const base = rel.rows.filter(l => l && ENERGIE_LIGNES.test(String(l.label || '')) && Array.isArray(l.v)).reduce((s, l) => s + (+l.v[3] || 0), 0);
  const q = planeteDurable(p), pr = production(q);
  const conso = k => k * (+x.conso || 0) * Math.pow(+x.croissance || 1, k);
  const solaire = ((p.b || {}).solar || 0) + 1, gainSol = production(q, {solar:solaire}).eProd - pr.eProd;
  const parSolaire = mse(...levelCost(B.solar, solaire)) / gainSol;
  let total = prix.reduce((s, c) => s + mse(...c.cost), 0), gain = 0, fois = 0;
  for(let k = 1; k <= nb; k++){
    const c = lfCost(lf[id], n + k); if(!c) break;
    total += mse(...c.cost);
    const g = Math.floor(k * (base * (+x.bonus || 0) + pr.eCons * (+x.economie || 0)) / 100 - (conso(n + k) - conso(n)));
    if(g > 0 && parSolaire * g / total > fois){ gain = g; fois = parSolaire * g / total; }
  }
  if(!(fois > 1)) return null;
  /* Une planète déjà en manque se voit ici aussi : aucune mine n'y monte sans
     centrale. */
  const mine = rankUpgrades(p).filter(u => ['metal', 'crystal', 'deut'].includes(u.key)).sort((a, b) => a.payback - b.payback)[0];
  if(!mine || !(mine.extraSolar > 0)) return null;
  return {id:+id, manque, gain, fois};
}
/* Pourquoi cette case : l'énergie qu'elle donne, ou qu'elle ouvre. */
function lfEnergieTexte(p, o){
  const cher = `${o.fois >= 2 ? Math.floor(o.fois) + ' fois' : 'un peu'} moins cher qu'avec la centrale solaire`;
  return o.manque
    ? `Ouvre ${lfNom(p, o.id)}, qui donne l'énergie dont cette planète a besoin, ${cher}, prérequis compris. Il faut ${Object.entries(o.manque).map(([q, n]) => `${lfNom(p, q)} ${n}`).join(', ')}.`
    : `Donne environ ${fmt(o.gain)} d'énergie, dont cette planète a besoin, ${cher}.`;
}
/* À l'heure près sur trois cents jours, le chiffre se croirait exact. */
const lfRetourTexte = h => h >= 48 ? `${Math.round(h / 24)} jours` : dur(h * 3600);
/* Pourquoi monter une case qui ne produit rien : ce qu'elle ouvre. */
function lfOuvreTexte(p, c){
  const o = c.ouvre, taux = REGLES.lfRendement.parNiveau[o.id];
  const res = LF_RES_NOM.filter((_, j) => +taux[j] > 0).join(' et de ');
  return `Ouvre ${lfNom(p, o.id)}, qui augmente la production de ${res} sur cette planète. Il faut ${Object.entries(o.manque).map(([q, n]) => `${lfNom(p, q)} ${n}`).join(', ')}.`
    + (Number.isFinite(o.retour) ? ` Retour : ${lfRetourTexte(o.retour)}, prérequis compris, énergie non comptée.` : '');
}
/**
 * Cases de forme de vie proposables sur une planète : celles qui augmentent une
 * production d'abord, la moins chère ensuite.
 * Une case n'est proposable que si le jeu l'a dite constructible ET qu'on sait
 * en chiffrer le prochain niveau, lu ou estimé (`src`), avec une durée connue :
 * sans cela, on ne sait pas quand elle sera payable. À prix égal, le prix lu
 * passe devant l'estimé.
 * Une case que le joueur a mise en priorité prend la tête de sa file, à condition
 * d'être chiffrable et non verrouillée ; la première posée sur la planète agit.
 * @param {object} p planète simulée
 * @param {string} queue lfbuilding | lfresearch
 * @returns {object[]} candidats triés
 */
export function lfCandidates(p, queue){
  const voulues = new Set(priosLf().filter(x => x.pid === p.id).map(x => +x.k));
  const pousses = new Set(lfPousses(p, queue).flatMap(pz => pz.ids.map(Number)));
  const libres = Object.entries(p.lf || {}).filter(([id,v]) => lfQueue(id) === queue && !lfBloquee(v));
  const chiffrees = libres.flatMap(([id,v]) => {
    const next = (v.lvl||0) + 1, c = lfCost(v, next);
    if(!c || !(v.secs > 0)) return [];
    return [{id:+id, cost:c.cost, src:c.src, at:c.at, secs:v.secs, next,
      eff: [0,1,2].includes(v.eff) ? v.eff : null,
      nom: lfNomConnu(p, id) || 'Forme de vie'}];
  });
  /* Une case qui produit passe devant, quel que soit son prix : son gain dure
     toute la partie (sur sa planète pour un bâtiment, sur toutes pour une
     recherche), quand une case qui ne produit rien ne rembourse jamais. Le prix ne départage plus qu'à effet
     égal. ENH-143 : à prix proche, la case productive la moins montée
     d'abord : ses niveaux coûtent moins, et le bonus s'additionne pareil. */
  const minProd = Math.min(...chiffrees.filter(c => c.eff !== null).map(c => mse(...c.cost)));
  if(queue === 'lfbuilding') for(const c of chiffrees) if(c.eff !== null) c.retour = lfRetour(p, c.id, c.cost);
  if(queue === 'lfbuilding') for(const o of lfVerrouillees(p)) for(const c of chiffrees){
    if(!o.manque[c.id] || (c.ouvre && c.ouvre.retour <= o.retour)) continue;
    c.ouvre = o;
    if(c.eff === null || !(c.retour <= o.retour)) c.retour = o.retour;
  }
  const n2 = queue === 'lfbuilding' ? lfVersN2(p) : null;
  const versN2 = c => !!n2 && c.id === n2.id;
  const energie = queue === 'lfbuilding' ? lfPourEnergie(p) : null;
  const pourEnergie = c => !!energie && (energie.manque ? !!energie.manque[c.id] : c.id === energie.id);
  const utileIci = c => c.eff !== null || !!c.ouvre || versN2(c) || pourEnergie(c);
  /* L'énergie d'abord quand un seul niveau la donne : sans elle les mines
     tournent au ralenti. S'il faut encore l'ouvrir, la recherche passe devant,
     elle coûte bien moins. */
  const rangTete = c => pourEnergie(c) && !energie.manque ? 0 : versN2(c) ? 1 : pourEnergie(c) ? 2 : 3;
  /* Tous les retours connus, ou l'ancien classement : comparer des jours à un
     prix rangerait au hasard celles qu'on ne sait pas calculer. */
  const prods = chiffrees.filter(utileIci), parRetour = prods.length > 0 && prods.every(c => c.ouvre || versN2(c) || pourEnergie(c) || Number.isFinite(c.retour));
  const out = chiffrees.sort((a,b)=>rangTete(a)-rangTete(b) || utileIci(b)-utileIci(a) || (parRetour && utileIci(a) && a.retour !== b.retour ? a.retour-b.retour : 0) || (a.eff!==null && b.eff!==null ? lfTranche(a, minProd)-lfTranche(b, minProd) || a.next-b.next : 0)
    || mse(...a.cost)-mse(...b.cost) || (a.src==='lu' ? 0 : 1)-(b.src==='lu' ? 0 : 1))
  /* ENH-143 : ne monter que ce qui sert. Une case au plafond ne rapporte plus
     rien, et une case sans effet de production ne passe que si une règle la
     pousse (la population qui bloque, la base sous son palier), si rules.json
     la dit utile, ou si le joueur l'a mise en priorité. Avant, le prix seul
     choisissait entre elles : des Ambassadeurs au niveau 9, un Secteur
     résidentiel sans rien à débloquer. */
    .filter(c => voulues.has(c.id) || (!(lfPlafond(p, c.id) || {}).atteint && (utileIci(c) || pousses.has(c.id) || lfUtile(c.id))));
  /* Ne comptent comme « pas encore chiffrées » que celles qu'il faut ouvrir :
     une case chiffrée que le plan écarte n'attend rien du joueur. */
  const n = out.length, u = libres.filter(([,v]) => lfAOuvrirCase(v)).length;
  const reste = (u ? ` ${u} case${u>1?'s':''} pas encore chiffrée${u>1?'s':''}, non comparée${u>1?'s':''} : ouvre-${u>1?'les':'la'} dans le jeu.` : '');
  const moinsChere = `La moins chère des ${n} case${n>1?'s':''} chiffrée${n>1?'s':''} de cette file.`;
  const liste = out.map(c => Object.assign(c, versN2(c) ? {n2:true} : {}, {why: (pourEnergie(c) ? lfEnergieTexte(p, energie)
    : versN2(c) ? `Ouvre l'emplacement de recherche ${n2.rang} : il demande ${fmt(n2.seuil)} habitants de niveau 2, atteints au niveau ${n2.niveau}.`
    : c.ouvre && c.retour === c.ouvre.retour ? lfOuvreTexte(p, c) : c.eff === null ? moinsChere
    : `Augmente la production de ${LF_RES_NOM[c.eff]} ${lfPortee(c.id)} : elle passe devant les cases qui ne produisent rien.${Number.isFinite(c.retour) ? ` Retour : ${lfRetourTexte(c.retour)}, énergie non comptée.` : ''}`) + reste}));
  /* La case que le joueur a choisie prend la tête, mais seulement si elle est
     déjà dans la liste : sans prix lu ni durée, ou verrouillée, elle n'est pas
     candidate, priorité ou non. Ce que « en tête » coûte : l'appelant ne lit
     que lfCandidates(p, q)[0], donc une case plus chère que ce que le prix
     aurait choisi fait attendre toute la file jusqu'à ce qu'elle soit payable,
     et l'attente pose une réserve molle. C'est voulu : retomber sur la
     suivante rendrait la priorité inerte dans le cas qui l'a motivée, une
     habitation chère contre un bâtiment de nourriture bon marché, où le prix
     gagnerait toujours. Les mines n'en pâtissent pas : leur chemin ne compte
     pas la réserve molle. */
  /* Si la première posée n'est pas candidate (le plus souvent : pas encore
     chiffrée), la suivante de la même file passe : servir une priorité qu'on
     sait chiffrer vaut mieux que ne rien faire. */
  /* Les règles de forme de vie (FDV_POP_LIMIT, FDV_BASE_FIRST) mettent la base
     en tête, dans leur ordre ; une priorité du joueur passe encore devant. */
  for(const pz of lfPousses(p, queue)){
    const tetes = pz.ids.map(id => liste.find(c => c.id === id)).filter(Boolean);
    if(!tetes.length) continue;
    const pourquoi = regleTexte(pz.regle, 'raison', '', {bloquees:casesPop(p).map(id => lfNom(p, id)).join(', '),
      base:tetes.map(c => `${c.nom} ${c.next - 1}`).join(' et '), ...(pz.regle === 'FDV_POP_LIMIT' ? popTextes(p, baseDe(p)) : pz.regle === 'FDV_FAMINE' ? faimTextes(p, baseDe(p)) : pz.regle === 'FDV_LOGEMENT_PLEIN' ? logementTextes(p, baseDe(p)) : {})});
    for(const c of tetes) c.why = pourquoi + reste;
    liste.splice(0, liste.length, ...tetes, ...liste.filter(c => !tetes.includes(c)));
    break;
  }
  const voulue = priosLf().find(x => x.pid === p.id && liste.some(c => c.id === x.k));
  if(!voulue) return liste;
  const tete = liste.find(c => c.id === voulue.k);
  tete.voulue = true;
  const fait = tete.eff === null ? '' : ` Elle augmente la production de ${LF_RES_NOM[tete.eff]} ${lfPortee(tete.id)}.`;
  tete.why = 'Tu l\'as mise en priorité.' + fait + reste;
  return [tete].concat(liste.filter(c => c !== tete));
}

/* ---------- les règles du moteur : formes de vie ---------- */
export const RACE_SRC = {main:'posée à la main', ids:'déduite des identifiants', nom:'lue dans le tableau de production'};
export const nomRace = r => (LIFEFORMS[r] || {}).n || r;
/** L'habitat et la nourriture de la race de cette planète, ou null. */
function baseDe(p){
  const r = raceDe(p).race, b = r && (LF_RACES[r] || {}).base;
  return b && +b.habitat > 0 && +b.nourriture > 0 ? {habitat:+b.habitat, nourriture:+b.nourriture} : null;
}
/**
 * Ce qui manque pour conseiller sur les formes de vie de cette planète, du plus
 * bloquant au moins bloquant. Vide quand tout est là, ou quand la planète n'a
 * pas encore d'espèce : c'est alors un choix à faire, pas une donnée à relire.
 * @returns {{quoi:string, detail:string, page:string, ids?:number[]}[]}
 */
function lfManques(p){
  const ids = lfIds(p);
  if(!p || (!ids.length && !p.race)) return [];
  const r = raceDe(p);
  if(r.conflit) return [{quoi:'conflit', page:'lfbuildings',
    detail:`Race contradictoire : les identifiants disent ${r.ids.map(nomRace).join(' et ')}${r.nom ? `, le tableau de production ${nomRace(r.nom)}` : ''}`}];
  if(!r.race) return [{quoi:'race', page:'lfbuildings', detail:'Race inconnue'}];
  const out = [], nr = nomRace(r.race);
  const sansNom = ids.filter(id => !lfNomConnu(p, id));
  if(sansNom.length){
    const bat = sansNom.some(id => lfQueue(id) === 'lfbuilding'), rech = sansNom.some(id => lfQueue(id) === 'lfresearch');
    out.push({quoi:'noms', page:bat ? 'lfbuildings' : 'lfresearch', ids:sansNom,
      detail:`Noms ${bat && rech ? 'des bâtiments et des recherches' : bat ? 'des bâtiments' : 'des recherches'} ${nr} inconnus (${sansNom.length})`});
  } else if(!ids.length && !Object.keys((LF_RACES[r.race] || {}).buildings || {}).length)
    out.push({quoi:'noms', page:'encyclopedie', detail:`Noms ${nr} inconnus`});
  const sansNiv = ids.filter(id => !Number.isFinite(+((p.lf || {})[id] || {}).lvl));
  if(sansNiv.length) out.push({quoi:'niveau', page:lfQueue(sansNiv[0]) === 'lfresearch' ? 'lfresearch' : 'lfbuildings', ids:sansNiv,
    detail:`Niveau illisible pour ${sansNiv.length} case${sansNiv.length > 1 ? 's' : ''}`});
  return out;
}
/* Ce que FDV_DATA_MISSING suspend : toute la planète sans race, les seules
   cases concernées sans nom ou sans niveau. Un conseil sur une case qu'on ne
   sait pas nommer serait un conseil à l'aveugle. */
export function lfSuspendu(p){
  if(!regleActive('FDV_DATA_MISSING')) return {tout:false, ids:new Set()};
  const m = lfManques(p);
  return {tout:m.some(x => x.quoi === 'race' || x.quoi === 'conflit'), ids:new Set(m.flatMap(x => x.ids || []))};
}
EVAL.lifeformDataComplete = p => {
  const m = lfManques(p); if(!m.length) return [];
  const i = S.planets.indexOf(p), page = m[0].page;
  const url = page === 'encyclopedie' ? null : goUrl(page, i);
  return [{valeur:m.map(x => `${x.quoi}:${(x.ids || []).length}`).join(','),
    vars:{detail:m.map(x => x.detail).join(' · '), url,
      scanner:url ? 'Ouvre la page dans le jeu : le copilote la lit à son chargement' : 'Ouvre l\'Encyclopédie de cette race dans le jeu : le copilote y lira les noms'}}];
};
/* Une file de forme de vie vide. La recherche n'existe qu'une fois une case
   de bâtiment lue : avant, l'arbre n'est pas ouvert. */
EVAL.lfQueueEmpty = (p, prm, r) => {
  const ids = lfIds(p);
  if(!ids.some(id => lfQueue(id) === 'lfbuilding') || lfManques(p).length) return [];
  const l = fileDe(p, t => t.kind === 'x' && t.queue === r.file);
  if(l.some(enCours)) return [];
  /* ENH-143 : rien d'utile à y mettre, rien à signaler. */
  if(!lfCandidates(p, r.file).length) return [];
  /* ISS-368 : `remplit`, comme la file de construction (ISS-166) : sans
     case payable, un convoi de l'empire la remplit, sinon la ligne le dit. */
  return [{valeur:l.reduce((m, t) => Math.max(m, +t.end || 0), 0), repond:{kinds:['lf'], lfq:r.file, remplit:r.file}, vars:{}}];
};
/* Les cases que la population bloque. L'infobulle de la case ne dit pas si
   c'est la nourriture ou le logement ; la barre de ressources du jeu, si
   (ISS-377, `p.vie`) : `popFrein` en tire ce qui retient la population. */
const casesPop = p => Object.entries((p && p.lf) || {}).filter(([, v]) => v && v.state === 'pop').map(([id]) => +id);
/**
 * Ce qui retient la population d'une planète, d'après la barre de ressources
 * du jeu. Des affamés, ou plus de nourriture d'avance sans surproduction : la
 * nourriture. Une population au ras de son logement : le logement. Ni l'un ni
 * l'autre : elle monte d'elle-même, et ni la ferme ni l'habitat n'y changent
 * rien. Avant, le copilote poussait les deux à l'aveugle, et un joueur logé
 * à 60 % voyait encore « Enclave stoïque » à chaque carte.
 * ISS-674 : « elle monte d'elle-même » ne vaut que si elle bouge. Inchangée à
 * l'unité près entre deux relevés espacés de `figeeH`, sans nourriture d'avance
 * ni surproduction, elle bute sur la nourriture, sans qu'aucun affamé le dise.
 * @param {object} p planète
 * @returns {{nourriture:boolean, logement:boolean, figeeS:number, vie:object}|null}
 *   figeeS : secondes sans bouger, 0 si elle n'est pas figée ; null sans relevé
 */
export function popFrein(p){
  const v = p && p.vie;
  if(!v || !(v.pop >= 0) || !(v.logement > 0)) return null;
  const prm = (regle('FDV_POP_LIMIT') || {}).parametres || {};
  const plein = Number.isFinite(prm.logementPlein) ? prm.logementPlein : 0.98;
  const logement = v.pop >= v.logement * plein, sans = v.fixe > 0 && v.at > v.fixe ? (v.at - v.fixe) / 1000 : 0;
  const figeeH = Number.isFinite(prm.figeeH) ? prm.figeeH : 3;
  const figeeS = !logement && !(v.nour > 0) && !(v.surprod > 0) && sans >= figeeH * 3600 ? sans : 0;
  return {vie:v, logement, figeeS,
    /* ISS-381 : seuls des affamés disent que la nourriture manque. Une
       réserve à 0 sans surproduction est l'état normal d'une population qui
       croît : la croissance mange le surplus (constaté en jeu par Wilfried,
       tout le monde rassasié et +744 de croissance avec 0 en stock). */
    nourriture:v.affames > 0 || figeeS > 0};
}
/* Les cases de base que la règle pousse, dans l'ordre : la nourriture d'abord,
   une population qu'on loge sans la nourrir ne tenant pas. */
function popPousse(p, b){
  const f = popFrein(p);
  if(!f) return [b.nourriture, b.habitat];
  return [f.nourriture && b.nourriture, f.logement && b.habitat].filter(Boolean);
}
/* Le constat en clair, chiffres du jeu à l'appui. */
function popTextes(p, b){
  const f = popFrein(p), nom = id => lfNom(p, id);
  const cite = casesPop(p).map(id => p.lf[id].raison).find(Boolean);
  const jeu = cite ? ` (« ${cite} »)` : '';
  if(!f) return {jeu, frein:'Le jeu ne dit pas si c\'est la nourriture ou le logement : la nourriture d\'abord, puis le logement.',
    action:`${nom(b.nourriture)}, puis ${nom(b.habitat)}`};
  const v = f.vie, chiffres = `${fmt(v.pop)} habitants pour ${fmt(v.logement)} de logement`;
  const causes = [v.affames > 0 && `${fmt(v.affames)} affamés`, f.logement && 'logement plein',
    f.figeeS && `population inchangée depuis ${dur(f.figeeS)}, sans nourriture d'avance`].filter(Boolean);
  const croit = v.croissance > 0 ? ` (croissance ${String(v.croissance).replace('.', ',')} selon le jeu)` : '';
  const action = popPousse(p, b).map(nom).join(', puis ');
  return {jeu, frein:causes.length ? `${chiffres}, ${causes.join(' et ')} : c'est ce qui retient la population.`
      : `${chiffres}, tout le monde nourri : la population monte d'elle-même${croit}. Monter la nourriture ou le logement n'y change rien : il suffit d'attendre.`,
    action:action || 'Attendre que la population monte', attendre:!action};
}
EVAL.lifeformPop = p => {
  const b = baseDe(p), pop = casesPop(p);
  if(!b || !pop.length || lfManques(p).length) return [];
  const ids = popPousse(p, b), tx = popTextes(p, b);
  /* Le prix de la case poussée en tête : sans lui, la carte se disait à faire
     même quand la planète ne la paie pas, et le joueur cherchait le stock
     qu'on lui supposait (Culture du cristal à 513 k sur C 88 1, ISS-438). */
  const v = ids.length ? (p.lf || {})[ids[0]] : null, prix = v ? lfCost(v, (+v.lvl || 0) + 1) : null;
  return [{valeur:pop.join(','), ...(ids.length ? {repond:{kinds:['lf'], ids}} : {}), ...(prix ? {cost:prix.cost} : {}),
    vars:{bloquees:pop.map(id => lfNom(p, id)).join(', '), nourriture:lfNom(p, b.nourriture), habitat:lfNom(p, b.habitat), ...tx}}];
};
/* ENH-468 : des affamés sur une planète, même sans case refusée. Ils font
   baisser la population (constat de Wilfried) : la ferme de la planète passe
   en tête de sa file. Quand une case est refusée faute de population,
   FDV_POP_LIMIT le dit déjà : pas de seconde carte pour le même manque. */
const enFamine = p => { const f = popFrein(p); return !!(f && f.vie.affames > 0) && !(regleActive('FDV_POP_LIMIT') && casesPop(p).length); };
function faimTextes(p, b){
  const v = p.vie;
  return {affames:fmt(v.affames), nourriture:lfNom(p, b.nourriture),
    chiffres:`${fmt(v.pop)} habitants, dont ${fmt(v.affames)} affamés.`};
}
EVAL.lifeformFaim = p => {
  const b = baseDe(p);
  if(!b || lfManques(p).length || !enFamine(p)) return [];
  const v = (p.lf || {})[b.nourriture], prix = v ? lfCost(v, (+v.lvl || 0) + 1) : null;
  return [{valeur:Math.round(p.vie.affames), repond:{kinds:['lf'], ids:[b.nourriture]}, ...(prix ? {cost:prix.cost} : {}),
    vars:faimTextes(p, b)}];
};
/* ISS-607 : une population au ras de son logement ne monte plus, même quand
   le jeu ne refuse encore aucune case. Wilfried, sur C 88 1 : 36,85 M pour
   36,85 M de logement, et rien ne proposait l'Enclave stoïque, payable.
   Affamés, la faim passe d'abord (FDV_FAMINE) ; une case refusée, FDV_POP_LIMIT
   le dit déjà. Le seuil est `logementPlein` de FDV_POP_LIMIT. */
const logementPlein = p => { const f = popFrein(p); return !!(f && f.logement && !f.nourriture) && !(regleActive('FDV_POP_LIMIT') && casesPop(p).length); };
function logementTextes(p, b){
  const v = p.vie;
  return {habitat:lfNom(p, b.habitat), chiffres:`${fmt(v.pop)} habitants pour ${fmt(v.logement)} de logement.`};
}
EVAL.lifeformLogement = p => {
  const b = baseDe(p);
  if(!b || lfManques(p).length || !logementPlein(p)) return [];
  const v = (p.lf || {})[b.habitat], prix = v ? lfCost(v, (+v.lvl || 0) + 1) : null;
  return [{valeur:Math.round(p.vie.logement), repond:{kinds:['lf'], ids:[b.habitat]}, ...(prix ? {cost:prix.cost} : {}),
    vars:logementTextes(p, b)}];
};
/* La base sous son palier alors qu'une case avancée (rang 6 et plus) attend. */
function baseEnRetard(p){
  const b = baseDe(p); if(!b) return null;
  const n = id => +(((p.lf || {})[id] || {}).lvl) || 0;
  const prm = (regle('FDV_BASE_FIRST') || {}).parametres || {};
  const sous = [[b.nourriture, prm.nourriture], [b.habitat, prm.habitat]].filter(([id, x]) => Number.isFinite(x) && n(id) < x).map(([id]) => id);
  const avancee = lfIds(p).some(id => lfQueue(id) === 'lfbuilding' && id % 100 >= 6 && !lfBloquee(p.lf[id]));
  return sous.length && avancee ? sous : null;
}
EVAL.lifeformBase = p => {
  const sous = !lfManques(p).length && baseEnRetard(p); if(!sous) return [];
  return [{valeur:sous.map(id => `${id}:${+(p.lf[id] || {}).lvl || 0}`).join(','), repond:{kinds:['lf'], ids:sous},
    vars:{base:sous.map(id => `${lfNom(p, id)} ${+(p.lf[id] || {}).lvl || 0}`).join(' et ')}}];
};
/* ENH-143 : une case qu'on monte au-delà de son plafond. Elle reste au-delà
   pour toujours, un niveau ne baissant pas : le constat ne sort que pendant
   qu'elle monte, au moment où il sert encore. */
EVAL.lfOverCap = p => {
  if(lfManques(p).length) return [];
  const out = [];
  for(const id of lfIds(p)){
    const pl = lfPlafond(p, id);
    if(!pl || !pl.atteint || !fileDe(p, t => t.kind === 'x' && +t.techId === +id).some(enCours)) continue;
    out.push({valeur:id, vars:{nom:lfNom(p, id), niveau:lfNiv(p, id), plafond:pl.niveau,
      ou:pl.portee === 'compte' ? ' sur une seule planète du compte' : ''}});
  }
  return out;
};
/* ENH-143 : le niveau de la race monte avec les découvertes, et ajoute 1 % à
   toutes les recherches de formes de vie tous les 10 niveaux. Le copilote ne
   lit pas ce niveau : un rappel simple, sur la première planète qui a une race,
   que « Ignorer » met de côté pour la journée. */
EVAL.lfDiscovery = p => {
  const premiere = S.planets.find(x => raceDe(x).race);
  return premiere && premiere.id === p.id ? [{valeur:0, vars:{}}] : [];
};
/* Les cases que les règles de forme de vie mettent en tête de la file des
   bâtiments, dans l'ordre : la population bloquée d'abord, la base ensuite. */
function lfPousses(p, queue){
  if(queue !== 'lfbuilding') return [];
  const b = baseDe(p); if(!b) return [];
  /* ISS-377 : une population qui monte d'elle-même ne pousse rien, et ne
     laisse pas non plus la base sous son palier passer devant. */
  if(regleActive('FDV_POP_LIMIT') && casesPop(p).length){ const ids = popPousse(p, b); return ids.length ? [{ids, regle:'FDV_POP_LIMIT'}] : []; }
  if(regleActive('FDV_FAMINE') && enFamine(p)) return [{ids:[b.nourriture], regle:'FDV_FAMINE'}];
  if(regleActive('FDV_LOGEMENT_PLEIN') && logementPlein(p)) return [{ids:[b.habitat], regle:'FDV_LOGEMENT_PLEIN'}];
  const sous = regleActive('FDV_BASE_FIRST') && baseEnRetard(p);
  return sous ? [{ids:sous, regle:'FDV_BASE_FIRST'}] : [];
}
/**
 * La case est-elle poussée par une règle de population (refus du jeu,
 * affamés, logement plein) ? Une population bloquée ne gagne rien à attendre
 * l'épargne des bâtiments : le plan la laisse passer devant (ISS-607).
 * @param {object} p planète
 * @param {string} queue file de forme de vie
 * @param {number} id la case
 */
export function lfPousseePop(p, queue, id){
  return lfPousses(p, queue).some(pz => pz.regle !== 'FDV_BASE_FIRST' && pz.ids.includes(id));
}
/** Vide le cache des noms : utile après une mise à jour du jeu. La race posée
    à la main reste — c'est une décision du joueur, pas une lecture. */
export function rescanner(){
  S.lfNoms = {};
  for(const p of S.planets || []) for(const v of Object.values(p.lf || {})) if(v){ delete v.nom; delete v.name; }
}
/* Les noms lus sur n'importe quelle planète servent à toutes : la même case
   porte le même nom partout. Bornés : une page abîmée ne fait pas grossir le
   stockage. */
export function lfNomsRetiens(extra){
  const c = S.lfNoms && typeof S.lfNoms === 'object' ? S.lfNoms : (S.lfNoms = {});
  const pose = (id, nom) => { if(Number.isInteger(+id) && +id >= 11000 && +id < 100000 && typeof nom === 'string' && nom.trim() && nom.length <= 80) c[+id] = nom.trim(); };
  for(const p of S.planets || []) for(const [id, v] of Object.entries(p.lf || {})) if(v) pose(id, v.nom || v.name);
  if(extra && typeof extra === 'object') for(const [id, nom] of Object.entries(extra)) pose(id, nom);
}

/* ---------- les espèces lues dans le jeu ---------- */
/**
 * Espèces installées sur au moins une planète, d'après les relevés récents.
 * @returns {string[]}
 */
export function readLifeforms(){
  return [...new Set(S.planets.map(speciesOfPlanet).filter(Boolean))];
}
/**
 * Espèces connues du compte : celles cochées dans les réglages (découvertes)
 * plus celles lues sur les planètes (installées, donc découvertes). Une lecture
 * s'ajoute à la coche, elle n'en retire jamais.
 * @returns {string[]}
 */
export function foundLifeforms(){
  return [...new Set([...(S.lf.found || ['humans']), ...readLifeforms()])];
}
/**
 * Race conseillée pour un emplacement, parmi celles que le compte a trouvées.
 * Deux faits suffisent, et le panneau les tient de l'emplacement seul, sans
 * avoir rien lu sur place : le bonus de production (POS), et la température,
 * qui décide du rendement d'un satellite — donc du prix de l'énergie que
 * mangent les bâtiments de forme de vie. Les emplacements froids tirent leur
 * valeur du deutérium, que les Mécas augmentent ; partout ailleurs c'est métal
 * et cristal, et les bâtiments roctas, gourmands, trouvent là l'énergie la
 * moins chère. Lune et expéditions ne se déduisent d'aucun chiffre : elles
 * tiennent au rôle que le joueur donne à la planète, et la carte le lui dit en
 * clair plutôt que de le deviner à sa place.
 * @param {number} pos emplacement 1 à 15, 0 s'il est inconnu
 * @returns {string} clé de LIFEFORMS
 */
export function lfPourPos(pos){
  const f = foundLifeforms();
  const ordre = pos >= 13 || FOCUS_VAISSEAU[S.day.focus] ? ['mechas','kaelesh','rocktal','humans'] : ['rocktal','humans','mechas','kaelesh'];
  return ordre.find(k=>f.includes(k)) || 'humans';
}
/**
 * Ce que l'emplacement dit de la planète, en clair.
 * @param {number} pos emplacement 1 à 15
 * @returns {string} bonus, température et énergie d'un satellite
 */
export function lfRaisonPos(pos){
  const P = POS[pos];
  return P ? `emplacement ${pos}, ${P.bonus || 'sans bonus de production'}, ${P.t} °C — un satellite y rend ${satEnergy(P.t)} d'énergie`
           : 'emplacement inconnu';
}
/**
 * La race conseillée pour une planète, et pourquoi.
 * @param {object} p planète de S.planets
 * @returns {{n:string, why:string}}
 */
export function lfConseilPlanete(p){
  const pos = (parseC(p.coords) || [])[2] || 0;
  return {n: LIFEFORMS[lfPourPos(pos)].n, why: lfRaisonPos(pos)};
}
/** La race conseillée quand on ne sait rien de l'emplacement. */
function bestLifeform(){ return lfPourPos(0); }
/* Les paliers de population. Le wiki dit la même chose des quatre espèces :
   « each race has a building that generates population and another that
   generates food », et chez chacune ce sont les deux premières cases — Secteur
   résidentiel puis Ferme biosphérique chez les Humains, Enclave stoïque puis
   Culture du cristal chez les Roctas. Le rôle ne se devine donc pas, il est
   documenté. Les identifiants, eux, ne le sont pas : on ne les invente pas, on
   prend ceux que le relevé a vus ici et on exige qu'ils finissent par 01 et 02
   dans la même série. Si ce n'est pas le cas, on ne propose rien plutôt que de
   viser la mauvaise case.
   Les niveaux viennent du joueur, pas du jeu : le wiki ne documente aucun
   palier de population. Ils sont écrits ici pour être relus et changés. */
/* Les deux premiers paliers se lisent dans rules.json (FDV_BASE_FIRST) : la
   règle qui pousse la base et le bouton qui la pose visent le même niveau. */
export const LF_PALIER = (()=>{ const pr = (REGLES_PAR_ID.FDV_BASE_FIRST || {}).parametres || {};
  return {nourriture:Number.isFinite(pr.nourriture) ? pr.nourriture : 21, population:[Number.isFinite(pr.habitat) ? pr.habitat : 21, 41]}; })();
export function lfPopNourriture(p){
  const ids = lfIds(p);
  if(!ids.length) return null;
  /* La race d'abord : posée à la main, elle déplace l'habitat et la nourriture. */
  const b = baseDe(p);
  if(b && ids.includes(b.habitat) && ids.includes(b.nourriture)) return {pop:b.habitat, nour:b.nourriture};
  const serie = Math.floor(ids[0] / 100), pop = serie * 100 + 1, nour = serie * 100 + 2;
  return ids.includes(pop) && ids.includes(nour) ? {pop, nour} : null;
}
/* La nourriture d'abord : l'ordre de pose arbitre la précédence, et une
   population qu'on loge sans la nourrir ne tient pas. La population part donc
   en second, avec son palier — elle ne repartira vers le niveau haut qu'une
   fois le premier atteint. */
export function lfPosePaliers(p){
  const r = lfPopNourriture(p); if(!r) return false;
  prioPalier('lf', p.id, r.nour, LF_PALIER.nourriture, null);
  prioPalier('lf', p.id, r.pop, LF_PALIER.population[0], LF_PALIER.population[1]);
  return true;
}
