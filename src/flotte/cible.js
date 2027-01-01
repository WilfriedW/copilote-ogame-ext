/* ---------- la flotte cible ----------
   Chaque planète devrait pouvoir lancer une expédition et lever son stock le
   soir, seule, sans calcul de répartition. Ce module dit, planète par planète,
   la flotte qui le permet — la « flotte cible » — et ce qu'il faut déplacer
   pour s'en rapprocher.

   L'ordre de calcul est celui de la demande, et il arbitre tous les manques :
   1. le kit noyau (Éclaireur, gros vaisseau) sur toutes les planètes,
      les plus productives servies d'abord ;
   2. autant de kits complets que d'emplacements d'expédition, composés par
      `expoFleet` — jamais par une copie de ses règles ;
   3. la soute du soir, avec tous les transporteurs posés à cette heure-là,
      ceux des kits compris ; au prorata des besoins quand elle manque ;
   4. le combat restant, à parts égales ; en mode mineur (ENH-239), il reste
      où il est et devient du surplus, partagé entre le remplissage des
      prochaines expéditions et le ferrailleur.

   Module ES : il importe d'app.js (S, expoFleet,
   shipStats, mouvements…), qui l'importe en retour, et n'y touche qu'à l'appel.
   Lecture seule : rien ici n'envoie ni ne clique. Les cartes passent par les
   liens « Préparer » du panneau, et l'envoi reste le clic du joueur. */

import { S } from '../core/etat.js';
import { fmtLigne, fmt, esc, num, planetRef, fmtCourt, coutTexte } from '../core/format.js';
import { dur, formatTime } from '../core/temps.js';
import { production, mse, stockNow, NOM_RES } from '../economie/production.js';
import { EXPO_GROS, EXPO_XP, expoRes, expoFleet, expoCap } from './expeditions.js';
import { modeMineur, mineurReglages, exposPrevues, partageSurplus, valeurFerrailleur, ferrailleMin, tientAuFerrailleur } from './surplus.js';
import {
  SHIPS, souteUtile, shipStats, flight, shipList, SHIP_COURT, shipCourt,
  mcd, planeteEn, mouvements, aQuai, SHIP_PLURAL, flotteLune
} from './vaisseaux.js';
import { goUrl } from '../jeu/liens.js';
import { projectResources } from '../plan/journee.js';
import { convoiSeuils } from '../regles/moteur.js';
import { REGLES } from '../regles/fichier.js';
import { secu, prochaineHeure, attaquesEntrantes, transportSuggere } from '../securite/securite.js';
import { tab, fold } from '../vues/navigation.js';
import { infoBulle } from '../vues/commun.js';
import { planetesEnOrdre } from '../vues/ordre-planetes.js';

/** Les transporteurs : ce qui compte dans la soute du soir. */
const FC_SOUTE = ['lc', 'sc'];
/** Ce qui ne se répartit pas : un recycleur ou un vaisseau de colonisation sert là où il est.
 *  Une sonde aussi (ISS-441) : sans espionnage (ENH-393), elle ne sert qu'à une
 *  expédition, que `expoFleet` compose avec les sondes de sa planète de départ,
 *  et un vol pour une sonde coûte un clic et un emplacement pour 1 000 de cristal. */
const FC_GARDE = ['rec', 'col', 'pr'];
/** Seuil par défaut d'une carte Rééquilibrer : soute sous 80 % de sa cible. */
const FC_SEUIL = 80;

/** Combien d'heures avant la mise à l'abri les cartes Rééquilibrer sortent (rules.json). */
export function reeqAvantAbriH(){
  const f = REGLES.reequilibre && typeof REGLES.reequilibre === 'object' ? +REGLES.reequilibre.avantAbriH : NaN;
  return Number.isFinite(f) && f >= 0 && f <= 24 ? f : 3;
}

/**
 * Avant les heures qui précèdent la mise à l'abri : aucun déplacement de
 * transporteurs n'est conseillé, Rééquilibrer comme « Ramener la soute »
 * (ENH-530, ISS-543).
 * @param {number} now horodatage courant
 * @param {object} r la flotte cible du moment (flotteCible)
 * @returns {boolean}
 */
export function avantFenetreReeq(now, r){ return now < r.fen.rappel - reeqAvantAbriH() * 3600e3; }

/** Le seuil réglé, en pourcent, borné à 1–100. */
function fcSeuil(){ return Math.min(100, Math.max(1, Math.round(num(S.settings.reeqSeuil, FC_SEUIL)))); }

/** a + b, type par type, sans les zéros. */
function fcPlus(a, b){ const o = Object.assign({}, a); for(const [k, n] of Object.entries(b || {})) if(n) o[k] = (o[k] || 0) + n; return fcNet(o); }
/** a − b, type par type, jamais sous zéro. */
function fcMoins(a, b){ const o = Object.assign({}, a); for(const [k, n] of Object.entries(b || {})) o[k] = Math.max(0, (o[k] || 0) - n); return fcNet(o); }
/** Sans les types à zéro. */
function fcNet(o){ return Object.fromEntries(Object.entries(o || {}).filter(([, n]) => n > 0)); }
/** La soute d'une flotte, transporteurs seulement, à leur capacité réelle. */
function fcSouteDe(ships){ return FC_SOUTE.reduce((a, k) => a + ((ships || {})[k] || 0) * shipStats(k).cargoEff, 0); }

/** Seulement les types nommés. */
function fcSeuls(o, types){ return fcNet(Object.fromEntries(types.map(k => [k, (o || {})[k] || 0]))); }
/** Sans les types nommés. */
function fcSans(o, types){ return fcNet(Object.fromEntries(Object.entries(o || {}).filter(([k]) => !types.includes(k)))); }
/**
 * De quoi lever `montant` avec ces transporteurs, dans cet ordre de types.
 * @param {number} [max] la soute à ne pas dépasser : ce que le donneur peut céder
 */
function fcCharge(ships, montant, ordre, max = Infinity){
  const o = {};
  for(const k of ordre){
    const c = shipStats(k).cargoEff; if(!(c > 0) || !(montant > 0)) continue;
    const n = Math.min((ships || {})[k] || 0, Math.ceil(montant / c), Math.floor(max / c + 1e-9));
    if(n > 0){ o[k] = n; montant -= n * c; max -= n * c; }
  }
  return o;
}
/**
 * Le donneur d'une planète : la plus grosse soute en trop. Elle suffit souvent
 * seule, et chaque donneur de plus est un vol de plus à lancer le soir.
 * @returns {number} son rang dans `libres`, -1 si personne n'a rien
 */
function fcDonneur(libres, sauf){
  let best = -1;
  libres.forEach((x, j) => { if(j !== sauf && x >= 1 && (best < 0 || x > libres[best])) best = j; });
  return best;
}

/**
 * Répartit `n` unités selon des poids, à l'unité près (plus forts restes).
 * À reste égal, l'ordre de `rang` passe devant : la planète la plus productive.
 * Sans poids, à parts égales.
 */
function fcRepartit(n, poids, rang){
  const out = poids.map(() => 0); n = Math.max(0, Math.floor(n));
  if(!n || !poids.length) return out;
  const tot = poids.reduce((a, w) => a + Math.max(0, w), 0);
  const w = tot > 0 ? poids.map(x => Math.max(0, x) / tot) : poids.map(() => 1 / poids.length);
  const ex = w.map(x => x * n);
  ex.forEach((x, i) => out[i] = Math.floor(x + 1e-9));
  let reste = n - out.reduce((a, x) => a + x, 0);
  const ordre = ex.map((x, i) => i).sort((a, b) => (ex[b] - out[b]) - (ex[a] - out[a]) || rang[a] - rang[b]);
  for(let j = 0; reste > 0; j = (j + 1) % ordre.length, reste--) out[ordre[j]]++;
  return out;
}

/**
 * La flotte cible de l'empire. Fonction pure sur son entrée, à ceci près
 * qu'elle compose les expéditions avec `expoFleet` et lit la soute réelle des
 * transporteurs avec `shipStats` : la même composition que le bloc Expéditions.
 *
 * @param {object} empire
 * @param {Array<{id:string, ships:object, prod:number, besoin:number, reserve:number}>} empire.planets
 *   `ships` la flotte actuelle (au sol et en vol vers la planète), `prod` la
 *   production horaire en équivalent métal, `besoin` le stock prévu à l'heure
 *   de la mise à l'abri (M + C + D), `reserve` la réserve de grands transporteurs.
 *   `sol` (facultatif) la part au sol de `ships` : seul le surplus posé se partage.
 *   `expos` (facultatif) ses expéditions en vol, `exposVues` celles qui viennent
 *   de rentrer : les kits vont d'abord là d'où le joueur lance.
 *   `absents` (facultatif) la part de `ships` encore en l'air à l'heure de la
 *   mise à l'abri : elle ne lèvera rien ce soir.
 * @param {number} empire.nKits emplacements d'expédition
 * @param {string} [empire.cls] la classe du joueur
 * @param {{nExpos:number, margeEclaireurs:number}} [empire.mineur] le mode
 *   mineur : expéditions attendues sur l'horizon réglé, éclaireurs gardés en
 *   plus des kits par planète de départ. Absent, rien ne change.
 * @returns {{par:Object<string, object>, manqueGT:number, gros:string|null, nKits:number, surplus:object|null}}
 */
function fleetTarget(empire){
  const P = empire.planets || [], nKits = Math.max(0, Math.floor(empire.nKits || 0)), M = empire.mineur || null;
  const par = {};
  /* Le rang de production : il départage tous les manques. */
  const rangs = P.map((p, i) => i).sort((a, b) => (P[b].prod || 0) - (P[a].prod || 0) || a - b);
  const rang = P.map(() => 0); rangs.forEach((i, r) => rang[i] = r);
  let pool = {};
  for(const p of P) pool = fcPlus(pool, p.ships);
  const total = Object.assign({}, pool);
  for(const p of P) par[p.id] = {noyau:{ships:{}, manque:[]}, kits:[], kitComplet:false, soute:{}, combat:{}, cible:{}, autres:{}, surplus:{}};

  /* 1. Kit noyau. Le gros vaisseau est le plus avancé que l'empire possède,
     dans l'ordre de expoFleet : un seul type pour toutes les planètes. Plus de
     sonde (ISS-441) : elle se construit sur place, et ne vaut pas un vol. */
  const gros = EXPO_GROS.find(k => (total[k] || 0) > 0) || null;
  const pfImpossible = empire.cls !== 'explorer';
  for(const i of rangs){
    const t = par[P[i].id];
    for(const k of ['pf', gros || 'gros']){
      if(k !== 'gros' && (pool[k] || 0) > 0){ t.noyau.ships[k] = 1; pool[k]--; continue; }
      if(k === 'pf'){ t.noyau.manque.push('1 Éclaireur'); t.noyau.pfImpossible = pfImpossible; }
      else t.noyau.manque.push(gros ? `1 ${SHIPS[gros].n}` : '1 gros vaisseau');
    }
  }
  pool = fcNet(pool);

  /* 2. Kits complets : où ils demandent le moins de mouvements. La composition
     type sert au classement ; chaque kit est ensuite recomposé par expoFleet
     sur ce qui reste vraiment, plus le noyau de sa planète. La réserve n'est
     pas déduite ici (expoRes 0) : elle est comptée dans la soute, en plus. */
  /* Sans le paquet du boosteur (ENH-526) : il dure quelques jours et grossit
     l'expédition qui part, pas la flotte que chaque planète garde. Avec lui,
     trois kits avalaient tous les transporteurs de l'empire et la soute du
     soir tombait à zéro partout ailleurs. */
  const sansRes = M ? {expoRes: 0, sansRemplissage: true, sansPaquet: true} : {expoRes: 0, sansPaquet: true};
  const unNoyau = fcNet({pr: total.pr ? 1 : 0, pf: total.pf ? 1 : 0, [gros || 'x']: gros ? 1 : 0});
  const type = expoFleet(fcPlus(pool, unNoyau), sansRes);
  const manqueKit = p => type ? Object.entries(type.ships).reduce((a, [k, n]) => a + Math.max(0, n - ((p.ships || {})[k] || 0)), 0) : 0;
  const ordreKits = P.map((p, i) => i).sort((a, b) => manqueKit(P[a]) - manqueKit(P[b]) || rang[a] - rang[b]);
  /* ISS-688 : une expédition en vol EST un kit, et il revient d'où il est
     parti. Placés à la seule flotte présente, les kits suivaient les vaisseaux :
     une planète qui venait de recevoir sa soute devenait la mieux garnie,
     gagnait un kit, et sa soute repassait sous le seuil. */
  const lances = cle => ordreKits.flatMap(i => Array(Math.max(0, Math.floor(P[i][cle] || 0))).fill(i));
  const departs = [...lances('expos'), ...lances('exposVues')].slice(0, nKits);
  for(let j = 0; j < nKits && ordreKits.length; j++){
    const i = j < departs.length ? departs[j] : ordreKits[(j - departs.length) % ordreKits.length], t = par[P[i].id];
    /* Le noyau de la planète entre dans son premier kit : ce sont les mêmes vaisseaux. */
    const avail = t.kits.length ? pool : fcPlus(pool, t.noyau.ships);
    const kit = expoFleet(avail, sansRes);
    if(!kit){ t.kits.push(null); continue; }
    pool = fcMoins(avail, kit.ships);
    t.kits.push(kit);
  }
  for(const p of P){
    const t = par[p.id];
    /* En mode mineur, un kit part sans remplissage : il n'est pas « plein ». */
    /* ISS-728 : jugé au fret visé, un kit ne pouvait jamais être complet : il
       est borné par le plafond de points, et le fret visé le dépasse. Il l'est
       quand il porte autant que le meilleur kit que l'empire sait composer. */
    t.kitComplet = t.kits.length > 0 && t.kits.every(k => k && k.cargo >= Math.min(k.fret, type ? type.cargo : 0));
    t.kitShips = t.kits.reduce((a, k) => k ? fcPlus(a, k.ships) : a, {});
    /* Ses transporteurs se comptent avec la soute : ce sont les mêmes le soir. */
    t.kitEscorte = fcSans(t.kitShips, FC_SOUTE);
    t.noyauHorsKit = t.kits.length ? {} : t.noyau.ships;
  }

  /* 3. Soutes. ISS-728 : les kits gardaient leurs transporteurs de côté, même
     posés à l'heure de la mise à l'abri, alors qu'elle fait décoller toute la
     flotte. Les planètes d'expédition passaient pour vides et vidaient leurs
     voisines. Seul ce qui sera encore en l'air ce soir-là ne lève rien. */
  const lcC = shipStats('lc').cargoEff, scC = shipStats('sc').cargoEff;
  const la = P.map(p => fcSeuls(fcMoins(p.ships, p.absents), FC_SOUTE));
  const stock = P.map(p => Math.max(0, p.besoin || 0)), besoin = P.map((p, i) => Math.max(stock[i], (p.reserve || 0) * lcC));
  const somme = l => l.reduce((a, x) => a + x, 0), sB = somme(besoin), sS = somme(stock), C = somme(la.map(fcSouteDe));
  /* Le stock de chacune d'abord, la réserve de grands transporteurs ensuite :
     une réserve ne doit pas laisser au sol ce qu'une voisine a à lever. */
  const part = besoin.map((b, i) => C >= sB ? b : C >= sS ? stock[i] + (b - stock[i]) * (C - sS) / (sB - sS) : stock[i] * C / sS);
  /* Ce que la flotte a de plus revient aux planètes selon leur production : une
     marge pour ce qui rentre dans la soirée. Elle ne vaut jamais un vol seule. */
  const sProd = somme(P.map(p => Math.max(0, p.prod || 0)));
  const marge = part.map((x, i) => x + Math.max(0, C - sB) * (sProd > 0 ? Math.max(0, P[i].prod || 0) / sProd : 1 / P.length));
  const manqueGT = sS > C && lcC > 0 ? Math.ceil((sS - C) / lcC) : 0;
  /* Chacune garde d'abord les siens, les petits avant les grands : ce qui part
     ailleurs tient alors en moins de vaisseaux. Le surplus reste où il est. */
  const garde = la.map((a, i) => fcCharge(a, part[i], ['sc', 'lc'])), trop = la.map((a, i) => fcMoins(a, garde[i]));
  const vide = P.map((p, i) => i).sort((a, b) => fcSouteDe(la[a]) / (part[a] || 1) - fcSouteDe(la[b]) / (part[b] || 1) || rang[a] - rang[b]);
  for(const i of vide){
    for(let reste = part[i] - fcSouteDe(garde[i]); reste >= 1;){
      const j = fcDonneur(trop.map(fcSouteDe), i); if(j < 0) break;
      const don = fcCharge(trop[j], reste, ['lc', 'sc']);
      trop[j] = fcMoins(trop[j], don); garde[i] = fcPlus(garde[i], don); reste -= fcSouteDe(don);
    }
  }
  P.forEach((p, i) => {
    const t = par[p.id], ships = fcPlus(garde[i], trop[i]);
    t.absents = fcNet(p.absents || {});
    t.soute = {ships, cible: Math.round(besoin[i]), besoin: Math.round(stock[i]), part: part[i], marge: marge[i],
      couverte: Math.round(Math.min(besoin[i], fcSouteDe(ships)))};
  });
  pool = fcSans(pool, FC_SOUTE);

  let surplus = null;
  if(M){ surplus = fcMineur(P, par, pool, rang, M); pool = {}; }

  /* 4. Le reste, type par type, à parts égales ; le reste de la division aux
     plus productives. Recycleurs et vaisseaux de colonisation ne bougent pas. */
  for(const [k, n] of Object.entries(pool)){
    if(FC_GARDE.includes(k)){
      for(const p of P){ const g = Math.min(n, (p.ships || {})[k] || 0); if(g) par[p.id].autres[k] = g; }
      continue;
    }
    const parts = fcRepartit(n, P.map(() => 1), rang);
    P.forEach((p, i) => { if(parts[i]) par[p.id].combat[k] = parts[i]; });
  }
  for(const p of P){
    const t = par[p.id];
    /* Le surplus reste dans la cible : il ne doit pas partir d'une planète
       vers une autre, et il se met à l'abri le soir comme le reste. */
    t.soir = [t.noyauHorsKit, t.kitEscorte, t.soute.ships, t.combat, t.autres, t.surplus].reduce(fcPlus, {});
    t.cible = fcPlus(t.soir, fcSeuls(t.absents, FC_SOUTE));
    /* Ce qui part le soir : tout, sauf ce qui vole encore. */
    t.soir = fcMoins(t.soir, fcSans(t.absents, FC_SOUTE));
  }
  return {par, manqueGT, gros, nKits, surplus};
}

/** Ce qu'une planète vise déjà, étapes 1 à 3 et ce qui lui est laissé depuis. */
function fcDeja(t){ return [t.noyauHorsKit, t.kitEscorte, t.soute.ships || {}, t.combat, t.autres, t.surplus].reduce(fcPlus, {}); }

/**
 * Laisse `n` vaisseaux de type `k` aux planètes qui en ont plus que ce
 * qu'elles visent déjà, la plus chargée d'abord : ils ne bougent pas. Ce qui
 * reste (vaisseaux en vol vers ailleurs) va aux plus productives.
 * @returns {number[]} la part de chaque planète, dans l'ordre de P
 */
function fcLaisse(P, par, k, n, rang){
  const exces = P.map(p => Math.max(0, ((p.ships || {})[k] || 0) - (fcDeja(par[p.id])[k] || 0)));
  const out = P.map(() => 0);
  const ordre = P.map((p, i) => i).sort((a, b) => exces[b] - exces[a] || rang[a] - rang[b]);
  for(const i of ordre){ const g = Math.min(n, exces[i]); out[i] += g; n -= g; }
  if(n > 0) fcRepartit(n, P.map(() => 1), rang).forEach((x, i) => out[i] += x);
  return out;
}

/**
 * Étape 4 du mode mineur (ENH-239). Sondes, recycleurs et vaisseaux de
 * colonisation restent où ils sont ; chaque planète de départ garde la marge
 * d'éclaireurs du réglage ; tout le reste est du surplus, laissé où il est.
 * Le surplus se partage ensuite entre le remplissage des expéditions
 * attendues et le ferrailleur, les planètes de départ remplissant d'abord.
 */
function fcMineur(P, par, pool, rang, M){
  pool = Object.assign({}, pool);
  for(const k of FC_GARDE){
    if(!pool[k]) continue;
    fcLaisse(P, par, k, pool[k], rang).forEach((x, i) => { if(x) par[P[i].id].autres[k] = (par[P[i].id].autres[k] || 0) + x; });
    delete pool[k];
  }
  const depart = P.map((p, i) => i).filter(i => par[P[i].id].kits.some(Boolean));
  for(const i of depart){
    const g = Math.min(Math.max(0, M.margeEclaireurs || 0), pool.pf || 0);
    if(g){ par[P[i].id].autres.pf = (par[P[i].id].autres.pf || 0) + g; pool.pf -= g; }
  }
  pool = fcNet(pool);
  for(const [k, n] of Object.entries(pool))
    fcLaisse(P, par, k, n, rang).forEach((x, i) => { if(x) par[P[i].id].surplus[k] = x; });
  /* Un vaisseau en vol n'est pas encore du surplus : il le devient posé. Seul
     ce qui est au sol se partage ; le reste attend dans la cible. */
  let compte = {};
  for(const p of P){
    const t = par[p.id], sol = p.sol || p.ships || {}, vise = fcMoins(fcDeja(t), t.surplus), c = {};
    for(const [k, n] of Object.entries(t.surplus)) c[k] = Math.min(n, Math.max(0, (sol[k] || 0) - (vise[k] || 0)));
    t.surplusSol = fcNet(c);
    compte = fcPlus(compte, t.surplusSol);
  }

  /* La place d'une expédition sous le plafond, une fois le kit composé. */
  const kit = P.map(p => par[p.id].kits.find(Boolean)).find(Boolean);
  const places = kit ? Math.max(0, kit.ptsCap - kit.pts) : 0;
  const nExpos = Math.max(0, Math.floor(M.nExpos || 0));
  const r = partageSurplus(compte, places, nExpos);
  const ordre = P.map((p, i) => i).sort((a, b) => (depart.includes(b) - depart.includes(a)) || rang[a] - rang[b]);
  for(const p of P) Object.assign(par[p.id], {remplissage: {}, ferrailleur: {}});
  for(const [k, n0] of Object.entries(r.remplissage)){
    let n = n0;
    for(const i of ordre){ const t = par[P[i].id], g = Math.min(n, t.surplusSol[k] || 0); if(g){ t.remplissage[k] = g; n -= g; } }
  }
  for(const p of P){ const t = par[p.id]; t.ferrailleur = fcMoins(t.surplusSol, t.remplissage); }
  return Object.assign({ships: compte, enVol: fcMoins(pool, compte), places, nExpos}, r);
}

/**
 * L'écart d'une planète à sa cible, type par type.
 * @returns {{plus:object, moins:object}} `plus` ce qui lui manque, `moins` ce qu'elle a en trop
 */
function fleetGap(cible, actuel){
  const plus = {}, moins = {};
  for(const k of new Set(Object.keys(cible || {}).concat(Object.keys(actuel || {})))){
    const d = ((cible || {})[k] || 0) - ((actuel || {})[k] || 0);
    if(d > 0) plus[k] = d; else if(d < 0) moins[k] = -d;
  }
  return {plus, moins};
}

/**
 * Les déplacements qui comblent les écarts : chaque manque se prend sur la
 * planète qui a le plus de ce type en trop, et les mouvements se regroupent
 * par paire source → cible, un vol par paire.
 * @param {Array<{id:string, plus:object, moins:object}>} gaps
 * @returns {Array<{de:string, vers:string, ships:object}>}
 */
function suggestMoves(gaps){
  const trop = gaps.map(g => ({id: g.id, m: Object.assign({}, g.moins)}));
  const paires = new Map();
  for(const g of gaps) for(const [k, n0] of Object.entries(g.plus)){
    let n = n0;
    while(n > 0){
      const src = trop.filter(x => x.id !== g.id && (x.m[k] || 0) > 0).sort((a, b) => b.m[k] - a.m[k])[0];
      if(!src) break;
      const q = Math.min(n, src.m[k]); src.m[k] -= q; n -= q;
      const cle = src.id + '>' + g.id;
      if(!paires.has(cle)) paires.set(cle, {de: src.id, vers: g.id, ships: {}});
      const e = paires.get(cle); e.ships[k] = (e.ships[k] || 0) + q;
    }
  }
  return [...paires.values()];
}

/* ---------- l'adaptateur : de l'état du panneau à l'entrée pure ---------- */

/**
 * La flotte de chaque planète, au sol et en vol : une flotte qui vole se
 * compte là où elle se posera. Un aller dont le retour est affiché se compte
 * au retour ; un Stationner se pose à destination ; le reste revient d'où il
 * est parti. Le sol, c'est le relevé plus ce qui s'est posé depuis (`aQuai`) :
 * une flotte arrivée ne quitte pas les comptes en attendant qu'une page relise
 * sa planète (ISS-203).
 * @param {number} [avant] ne compter que les vols posés à cette heure-là
 */
function fcActuels(now, avant = Infinity){
  /* ENH-636 : la flotte garée sur la lune reste celle de sa planète. Sans
     elle, chaque garage ferait proposer de ramener des vaisseaux. Elle ne
     compte pas « au sol » : rien ne part de la planète avec elle. */
  const out = new Map(S.planets.map(p => [p.id, fcPlus(aQuai(p, now), fcNet(flotteLune(p, now)))]));
  for(const v of mouvements()){
    if(v.hostile || v.camp !== 'own' || v.arrivee <= now || v.arrivee > avant) continue;
    let q;
    if(v.sens === 'retour') q = planeteEn(v.pose);
    else if(v.mission === 4) q = planeteEn(v.cible.coords);
    else if(v.retour) continue;
    else q = planeteEn(v.origine.coords);
    if(!q || !out.has(q.id)) continue;
    const ships = fcNet(Object.fromEntries(Object.entries(v.vaisseaux || {}).filter(([k]) => SHIPS[k]).map(([k, n]) => [k, +n || 0])));
    out.set(q.id, fcPlus(out.get(q.id), ships));
  }
  return out;
}

/**
 * Les expéditions de chaque planète, en vol puis rentrées et encore connues du
 * relevé. Le jeu montre un vol en plusieurs lignes (aller, fin d'exploration,
 * retour) : seule celle du retour compte, une par flotte.
 */
function fcExpos(now){
  const vol = new Map(), vues = new Map();
  for(const m of (S.moves || []).concat(Array.isArray(S.arrived) ? S.arrived : [])){
    if(!m || +m.mission !== 15 || !m.ret || m.hostile || (m.camp && m.camp !== 'own') || m.originLune) continue;
    const q = planeteEn(m.origin); if(!q) continue;
    const ou = +m.arrival * 1000 > now ? vol : vues;
    ou.set(q.id, (ou.get(q.id) || 0) + 1);
  }
  return {vol, vues};
}

/** L'heure de la mise à l'abri qui vient, le réveil qui la suit, et si on est dedans. */
function fcFenetre(now){
  const c = secu(), wake = prochaineHeure(c.reveil, now), rappel = prochaineHeure(c.rappel, wake - 864e5);
  return {rappel, wake, dedans: now >= rappel || !!S.day.night, heure: Math.max(now, rappel)};
}

/**
 * La flotte cible de l'empire tel que le panneau le connaît, carburant compris.
 * @returns {{par:object, manqueGT:number, gros:string|null, nKits:number, actuels:Map, fen:object}}
 */
export function flotteCible(now){
  now = now || Date.now();
  const actuels = fcActuels(now), fen = fcFenetre(now), expos = fcExpos(now);
  /* La nuit commencée, ce qui vole est à l'abri : ce n'est plus un manque. */
  const poses = fen.dedans ? actuels : fcActuels(now, fen.rappel);
  const planets = S.planets.map(p => {
    const pr = production(p), st = projectResources(p, fen.heure);
    return {id: p.id, ships: actuels.get(p.id) || {}, sol: aQuai(p, now), absents: fcMoins(actuels.get(p.id), poses.get(p.id)), prod: mse(Math.max(0, pr.m), Math.max(0, pr.c), Math.max(0, pr.d)),
      besoin: st[0] + st[1] + st[2], reserve: expoRes(p),
      expos: expos.vol.get(p.id) || 0, exposVues: expos.vues.get(p.id) || 0};
  });
  const nKits = S.tech.astro ? expoCap() : 0;
  const mineur = modeMineur() ? {nExpos: exposPrevues(nKits, now), margeEclaireurs: mineurReglages().margeEclaireurs} : null;
  const r = fleetTarget({planets, nKits, cls: S.settings.cls, mineur});
  /* Carburant : la flotte du soir de chaque planète vers son coffre-fort, au
     cran que le plan de la nuit choisirait. Un coffre-fort ne part pas. */
  const coffres = new Set(secu().vaults);
  for(const p of S.planets){
    const t = r.par[p.id], dispo = Math.floor(projectResources(p, fen.heure)[2]);
    /* Une planète sans un vaisseau, et trop peu garnie pour qu'on lui en envoie,
       n'a rien à faire décoller : la soute qu'elle vise n'est qu'un repère. */
    const deserte = !Object.keys(poses.get(p.id) || {}).length && t.soute.part < convoiSeuils().min;
    if(coffres.has(p.id) || deserte || !Object.keys(t.soir).length){ t.carburant = {ok: true, fuel: 0, dispo, coffre: coffres.has(p.id)}; continue; }
    const vol = transportSuggere(Object.assign({}, p, {ships: t.soir}), {mode: 'routine', now: fen.heure, wake: fen.wake, visees: new Set()});
    t.carburant = vol ? {ok: dispo >= vol.fuel, fuel: vol.fuel, dispo, vers: vol.dest, pct: vol.pct} : {ok: true, fuel: 0, dispo, sansDest: true};
  }
  for(const p of S.planets){
    const t = r.par[p.id], a = actuels.get(p.id) || {};
    t.actuel = a;
    t.gap = fleetGap(t.cible, a);
    /* La soute actuelle : les transporteurs qui seront posés à la mise à l'abri. */
    t.soute.actuelle = fcSouteDe(poses.get(p.id));
  }
  return Object.assign(r, {actuels, fen});
}

/* ---------- la vue Outils › Flotte ---------- */

/** « Faucheur : 1 cible, 0 actuel » : le détail d'une case, pour l'infobulle. */
function fcDetail(cible, actuel, types){
  const ks = types || [...new Set(Object.keys(cible || {}).concat(Object.keys(actuel || {})))];
  return ks.filter(k => ((cible || {})[k] || 0) || ((actuel || {})[k] || 0))
    .map(k => `${SHIPS[k] ? SHIPS[k].n : k} : ${fmtLigne((cible || {})[k] || 0)} visés, ${fmtLigne((actuel || {})[k] || 0)} actuels`).join('\n') || 'Rien';
}

/** Le tableau « Flotte cible », une ligne par planète. */
export function flotteCibleHtml(now){
  if(!S.planets.length) return '';
  const r = flotteCible(now);
  const recu = new Map(mouvementsDuSoir(now || Date.now(), r).map(m => [m.de + '>' + m.vers, m.ships]));
  // dans l'ordre d'affichage choisi (ENH-353), comme les autres listes
  const lignes = planetesEnOrdre().map(p => {
    const t = r.par[p.id], a = t.actuel;
    const envois = [...recu.entries()].filter(([cle]) => cle.endsWith('>' + p.id)), prete = [...recu.entries()].filter(([cle]) => cle.startsWith(p.id + '>'));
    const total = l => l.reduce((o, [, s]) => fcPlus(o, s), {}), nom = id => (S.planets.find(q => q.id === id) || {}).name || '';
    const manque = t.soute.besoin - t.soute.actuelle, sBas = t.soute.actuelle < t.soute.besoin * fcSeuil() / 100;
    const seule = sBas && !r.fen.dedans && manque >= convoiSeuils().min;
    /* ISS-728 : le tableau montrait des écarts sans dire quoi en faire. */
    const faire = envois.length ? `<span class="pill warn">Reçoit ${esc(shipCourt(total(envois)))}</span>`
      : prete.length ? `<span class="pill">Envoie ${esc(shipCourt(total(prete)))}</span>`
      : seule ? `<span class="pill bad">Manque ${fmtLigne(Math.ceil(manque / shipStats('lc').cargoEff))} GT</span>`
      : '<span class="pill good">Rien</span>';
    const faireTitre = envois.map(([cle, s]) => `${shipCourt(s)} depuis ${nom(cle.split('>')[0])}`)
      .concat(prete.map(([cle, s]) => `${shipCourt(s)} vers ${nom(cle.split('>')[1])}`)).join('\n') || (seule ? 'Aucune planète n\'a assez de transporteurs à prêter' : 'Rien à déplacer');
    const nk = t.kits.length;
    /* Le kit noyau ne sert qu'à lancer une expédition : ailleurs, il n'est pas dû. */
    const absent = ['pf', r.gros].filter(k => k && nk && t.noyau.ships[k] && !(a[k] > 0));
    const noyau = !nk ? '—' : t.noyau.manque.length ? `<span class="pill warn">Il manque ${esc(t.noyau.manque.join(', '))}</span>`
      : absent.length ? `<span class="pill warn">Absent : ${esc(absent.map(k => SHIPS[k].n).join(', '))}</span>` : '<span class="pill good">Sur place</span>';
    const kit = !nk ? 'Aucune' : `<span class="pill ${t.kitComplet ? 'good' : 'warn'}">${nk} départ${nk > 1 ? 's' : ''}${t.kitComplet ? '' : ', soute réduite'}</span>`;
    const kitTitre = t.kits.map((k, i) => k ? `Expédition ${i + 1} : ${shipCourt(k.ships)} · ${fmtLigne(k.pts)}/${fmtLigne(k.ptsCap)} points · soute ${fmtLigne(k.cargo)}` : `Expédition ${i + 1} : aucun transporteur pour la composer`).join('\n') || 'Aucune expédition prévue depuis cette planète : c\'est normal';
    const soute = `<span class="${sBas ? 'c-bad' : ''}">${fmtCourt(t.soute.cible)} / ${fmtCourt(t.soute.actuelle)}</span>`;
    const souteTitre = `Stock prévu à ${formatTime(r.fen.heure)} : ${fmtLigne(t.soute.besoin)}${t.soute.cible > t.soute.besoin ? `\nRéserve de ${expoRes(p)} GT : ${fmtLigne(t.soute.cible)}` : ''}\n` + fcDetail(t.soute.ships, fcMoins(a, t.absents), FC_SOUTE);
    const combatTypes = Object.keys(SHIPS).filter(k => !FC_SOUTE.includes(k) && !FC_GARDE.includes(k));
    const ecart = combatTypes.map(k => [k, ((t.cible[k] || 0) - (a[k] || 0))]).filter(([, d]) => d)
      .map(([k, d]) => `${d > 0 ? '+' : ''}${fmtLigne(d)} ${SHIP_COURT[k] || k}`).join(', ') || '—';
    const c = t.carburant;
    const carb = c.coffre ? '<span class="note">coffre-fort</span>' : c.sansDest ? '<span class="note">—</span>' : c.ok ? '<span class="pill good">ok</span>'
      : `<span class="pill bad">manque ${fmtCourt(c.fuel - c.dispo)}</span>`;
    /* Une planète sans flotte du soir n'a pas de vol : sans ce cas, son
       infobulle lisait la destination d'un vol qui n'existe pas et le
       tableau entier ne s'affichait plus. */
    const carbTitre = c.coffre ? 'Coffre-fort : la flotte y reste.' : c.sansDest ? 'Aucune destination : il faut une autre planète.'
      : !c.vers ? 'Rien à mettre à l\'abri ce soir.'
      : `Vers ${c.vers.name} à ${c.pct} % : ${fmtLigne(c.fuel)} deutérium, ${fmtLigne(c.dispo)} prévus à ${formatTime(r.fen.heure)}`;
    return `<tr><td>${esc(p.name)}</td><td title="${esc(faireTitre)}">${faire}</td><td class="n" title="${esc(souteTitre)}">${soute}</td><td title="${esc(kitTitre)}">${kit}</td><td title="${esc(fcDetail(t.cible, a, ['pf', r.gros].filter(Boolean)))}">${noyau}</td><td title="${esc(fcDetail(t.cible, a, combatTypes))}">${esc(ecart)}</td><td title="${esc(carbTitre)}">${carb}</td></tr>`;
  }).join('');
  const notes = [];
  if(r.manqueGT) notes.push(`<p class="note"><span class="pill bad">Soute</span> Il manque <b>${fmtLigne(r.manqueGT)} GT</b> pour couvrir le stock du soir, une fois comptées les flottes rentrées à ${formatTime(r.fen.heure)}. Les transporteurs sont répartis au prorata des besoins.</p>`);
  if(S.planets.some(p => r.par[p.id].noyau.pfImpossible)) notes.push('<p class="note">Ta classe ne construit pas d\'Éclaireur (réservé à l\'Explorateur) : les planètes sans Éclaireur ont un kit avec le gros vaisseau seul.</p>');
  if(!r.gros) notes.push('<p class="note">Aucun gros vaisseau dans l\'empire : les kits partent sans Faucheur, Destructeur, Traqueur ni Vaisseau de bataille.</p>');
  const carbBas = S.planets.filter(p => !r.par[p.id].carburant.ok);
  if(carbBas.length) notes.push(`<p class="note"><span class="pill bad">Carburant</span> ${carbBas.map(p => esc(p.name)).join(', ')} : pas assez de deutérium pour envoyer la flotte cible au coffre-fort ce soir.</p>`);
  return `<details class="card"${fold('fl:cible', true)}><summary data-fold="fl:cible">Flotte cible</summary>
    <p class="note">Ce que chaque planète devrait avoir pour lancer une expédition et lever son stock seule le soir. ${infoBulle(`${r.nKits} expédition${r.nKits > 1 ? 's' : ''} (une par emplacement), soute calée sur le stock prévu à ${formatTime(r.fen.heure)} avec toutes les flottes posées à cette heure-là, ${r.surplus ? 'le reste en surplus (mode mineur)' : 'combat restant à parts égales'}. Survole une case pour le détail.`, 'Comment la flotte cible se calcule')}</p>
    <p class="note">Suis la colonne <b>À faire</b>. Les cartes correspondantes sortent dans Aujourd'hui dès ${formatTime(r.fen.rappel - reeqAvantAbriH() * 3600e3)}.</p>
    <div class="tbl-wrap"><table class="fc-tab"><thead><tr><th>Planète</th><th>À faire</th><th class="n">Soute (cible / actuelle)</th><th>Expéditions</th><th>Kit noyau</th><th>Combat (écart)</th><th>Carburant</th></tr></thead><tbody>${lignes}</tbody></table></div>
    ${notes.join('')}
    <div class="grid"><label class="f">Seuil de rééquilibrage (%)<input type="number" min="1" max="100" data-set="reeqSeuil" value="${fcSeuil()}"></label></div>
    <p class="note">Dans les ${fmtLigne(reeqAvantAbriH())} h qui précèdent la mise à l'abri, une carte Rééquilibrer sort quand la soute d'une planète tombe sous ce pourcentage de son stock du soir, ou qu'il manque son kit noyau à une planète d'où partent tes expéditions. En journée, les convois déplacent déjà les transporteurs. Le plancher de soute de chaque planète est la <b>Réserve de grands transporteurs</b>, dans Plan › Expéditions › Taille d'expédition.</p>
  </details>${surplusFlotteHtml(r)}`;
}

/**
 * ENH-239 : le bloc « Surplus de flotte » du mode mineur, planète par planète.
 * Le surcoût en deutérium d'un remplissage lourd se dit sans rien bloquer :
 * Wilfried l'a choisi ainsi le 2026-11-30.
 */
function surplusFlotteHtml(r){
  const s = r.surplus; if(!s) return '';
  const c = mineurReglages();
  const avec = planetesEnOrdre().filter(p => Object.keys(r.par[p.id].surplusSol || {}).length);
  const lignes = avec.map(p => {
    const t = r.par[p.id], f = Object.keys(t.ferrailleur).length ? valeurFerrailleur(t.ferrailleur) : null;
    return `<tr><td>${esc(p.name)}</td><td>${esc(shipCourt(t.remplissage))}</td><td>${esc(shipCourt(t.ferrailleur))}</td>`
      + `<td class="n"${f ? ` title="${esc(`${fmtLigne(f.m)} métal, ${fmtLigne(f.c)} cristal, ${fmtLigne(f.d)} deutérium`)}"` : ''}>${f ? fmtCourt(f.mse) : '—'}</td></tr>`;
  }).join('');
  const total = valeurFerrailleur(s.ferrailleur);
  const notes = [`<p class="note">${fmtLigne(s.nExpos)} expédition${s.nExpos > 1 ? 's' : ''} attendue${s.nExpos > 1 ? 's' : ''} sur ${fmtLigne(c.jours)} jour${c.jours > 1 ? 's' : ''}, ${fmtLigne(s.places)} points de place chacune : de quoi emporter ${fmtLigne(s.capacite)} points de surplus en remplissage. Le reste est à vendre au ferrailleur, au taux de base de ${Math.round(c.tauxFerrailleur * 100)} %${Object.keys(s.ferrailleur).length ? ` : environ <b>${fmtCourt(total.mse)}</b> en équivalent métal` : ''}.</p>`];
  /* Le carburant de base par point, rapporté à celui d'un Chasseur léger :
     c'est l'ordre même du remplissage, et le surcoût que le joueur accepte. */
  const parPt = k => shipStats(k).fuel / EXPO_XP[k], ref = parPt('lf');
  const lourds = Object.keys(s.remplissage).filter(k => parPt(k) > ref * 1.05);
  if(lourds.length) notes.push(`<p class="note"><span class="pill warn">Deutérium</span> ${lourds.map(k => `${esc(SHIPS[k].n)} : ${fmtLigne(Math.round(parPt(k) / ref * 10) / 10)} fois la consommation d'un Chasseur léger par point`).join(' · ')}. Le remplissage coûte plus de carburant, sans rien bloquer.</p>`);
  if(Object.keys(s.enVol || {}).length) notes.push(`<p class="note">En vol : ${esc(shipCourt(s.enVol))}. Ces vaisseaux compteront une fois posés.</p>`);
  notes.push('<p class="note">La vente se fait dans le jeu, page Ferrailleur, et reste ton clic. Le copilote ne propose jamais d\'antimatière pour négocier.</p>');
  return `<details class="card"${fold('fl:surplus', true)}><summary data-fold="fl:surplus">Surplus de flotte <span class="note">mode mineur</span></summary>
    ${lignes ? `<div class="tbl-wrap"><table class="fc-tab"><thead><tr><th>Planète</th><th>Remplissage d'expédition</th><th>Ferrailleur</th><th class="n">Valeur</th></tr></thead><tbody>${lignes}</tbody></table></div>`
      : '<p class="note">Aucun surplus : toute ta flotte sert à tes expéditions et à ta soute.</p>'}
    ${lignes ? notes.join('') : ''}
  </details>`;
}

/* ---------- mode mineur : ce que rapporte une expédition ---------- */

/** « 34 éclaireurs, 1 croiseur » : dans l'ordre des coques du jeu, quel que
    soit l'ordre du rapport d'expédition. */
function nomsVaisseaux(ships){
  const ordre = Object.keys(SHIPS).concat(Object.keys(ships).filter(k => !SHIPS[k]));
  return ordre.filter(k => (ships[k] || 0) > 0)
    .map(k => `${fmtLigne(ships[k])} ${ships[k] > 1 ? SHIP_PLURAL[k] || k : SHIPS[k] ? SHIPS[k].n.toLowerCase() : SHIP_PLURAL[k] || k}`).join(', ');
}

/** Les retours d'expédition plus vieux ne font plus de carte : le surplus les a déjà comptés. */
const RETOUR_CARTE_MS = 24 * 3600e3;

/**
 * ENH-239 : une carte par expédition rentrée depuis moins d'un jour avec des
 * vaisseaux trouvés, en mode mineur seulement. Les vaisseaux trouvés sont les
 * derniers arrivés : ils passent les premiers au ferrailleur, puis au
 * remplissage ; ce qui reste sert la flotte utile (un éclaireur manquant…).
 * @returns {Array<object>} des missions du jour, au format de dailyMissions
 */
export function retourTrouvesCartes(now, r){
  now = now || Date.now();
  if(!r || !r.surplus) return [];
  const out = [];
  for(const e of S.expoLog || []){
    if(!e || e.evenement !== 'vaisseaux' || !e.trouves || !e.retour || !e.retour.at) continue;
    if(e.retour.at > now || now - e.retour.at > RETOUR_CARTE_MS) continue;
    const p = planeteEn(e.de), t = p && r.par[p.id]; if(!t) continue;
    const ferr = {}, rempl = {}, garde = {};
    for(const [k, n] of Object.entries(e.trouves)){
      const f = Math.min(n, (t.ferrailleur || {})[k] || 0), rr = Math.min(n - f, (t.remplissage || {})[k] || 0);
      if(f) ferr[k] = f; if(rr) rempl[k] = rr; if(n - f - rr) garde[k] = n - f - rr;
    }
    const nb = o => Object.values(o).reduce((a, n) => a + n, 0);
    const N = nb(e.trouves), R = nb(rempl), F = nb(ferr), G = nb(garde);
    if(!N) continue;
    const parts = [];
    if(R) parts.push(`${fmtLigne(R)} ${R > 1 ? 'serviront' : 'servira'} de remplissage aux prochaines expéditions`);
    if(F) parts.push(`${fmtLigne(F)} ${F > 1 ? 'sont' : 'est'} à vendre au ferrailleur (environ ${fmtCourt(valeurFerrailleur(ferr).mse)} en équivalent métal)`);
    if(G) parts.push(`${fmtLigne(G)} ${G > 1 ? 'rejoignent' : 'rejoint'} ta flotte utile`);
    /* « 81 sont à vendre » ne disait pas lesquels : le joueur devait refaire
       le partage de tête avant d'ouvrir le Ferrailleur. */
    const vente = F ? nomsVaisseaux(ferr) : '';
    /* Le Ferrailleur est la page Marchand ouverte sur `action=scrap`, l'adresse
       que le menu du jeu lui donne (relevée le 2026-12-03). Rien n'y est rempli. */
    const g = F ? goUrl('trader', S.planets.indexOf(p)) : null, url = g ? g + '&action=scrap' : null;
    out.push(Object.assign({id: 'expo-trouves:' + e.cle, info: true, q: 'Exploration', every: 24 * 7, sev: 'info', tags: [planetRef(p)],
      what: `Expédition depuis ${p.name} : ${fmtLigne(N)} vaisseau${N > 1 ? 'x' : ''} trouvé${N > 1 ? 's' : ''} (${shipCourt(e.trouves)})`,
      why: `Mode mineur : dont ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' et ' + parts[parts.length - 1] : parts[0]}.`,
      how: [R ? 'Le remplissage se fait seul : les prochaines expéditions préparées les emportent.' : null,
        F ? `Marchand › Ferrailleur, depuis ${p.name} : vends ${vente}. La vente reste ton clic. Jamais d'antimatière pour négocier.` : null,
        'Le détail, planète par planète : Outils › Flotte › Surplus de flotte.'].filter(Boolean)},
      F ? {faits: [`À vendre : ${vente}`]} : {}, url ? {url} : {}));
  }
  return out;
}

/**
 * ENH-598 : une carte par planète dont les vaisseaux en trop valent la vente.
 * Le mode mineur savait déjà, planète par planète, ce qui part au ferrailleur
 * (Outils › Flotte › Surplus de flotte), mais seul un retour d'expédition de
 * moins d'un jour le disait dans les cartes du jour. Le seuil, en équivalent
 * métal, est `modeMineur.ferrailleMin` de rules.json.
 * @returns {Array<object>} des missions du jour, au format de dailyMissions
 */
export function ferrailleCartes(now, r){
  if(!r || !r.surplus) return [];
  const M = mineurReglages(), out = [];
  for(const p of S.planets){
    const lot = venteQuiTient(p, r), ships = lot.ships, n = Object.values(ships).reduce((a, x) => a + x, 0);
    if(!n) continue;
    const v = valeurFerrailleur(ships);
    if(v.mse < ferrailleMin()) continue;
    const vente = nomsVaisseaux(ships), i = S.planets.indexOf(p), g = goUrl('trader', i);
    const nReste = Object.values(lot.reste).reduce((a, x) => a + x, 0);
    const attend = nReste ? [`${nomsVaisseaux(lot.reste)} ${nReste > 1 ? 'attendent' : 'attend'} de la place en ${NOM_RES[lot.bloque] || 'entrepôt'} : le jeu refuse une vente qui dépasse les entrepôts.`] : [];
    out.push(Object.assign({id: 'ferraille:' + p.id, q: 'Flotte · ' + planetRef(p), every: 24, sev: 'info', p: i, vend: ships,
      what: `Vendre ${fmtLigne(n)} vaisseau${n > 1 ? 'x' : ''} en trop au ferrailleur`,
      why: `Mode mineur : ta flotte de combat ne sert qu'à tes expéditions, et leur remplissage n'en prendra pas autant d'ici ${fmt(M.jours)} jours. Le ferrailleur rend environ ${coutTexte([v.m, v.c, v.d])} (${Math.round(M.tauxFerrailleur * 100)} %).`,
      how: [`Marchand › Ferrailleur, depuis ${p.name} : vends ${vente}. La vente reste ton clic. Jamais d'antimatière pour négocier.`,
        'Le détail, planète par planète : Outils › Flotte › Surplus de flotte.'],
      faits: [`À vendre : ${vente}`].concat(attend)}, g ? {url: g + '&action=scrap'} : {}));
  }
  return out;
}

/**
 * La vente au ferrailleur qu'une planète peut faire maintenant : son surplus,
 * borné par la place libre de ses entrepôts (ISS-759). La carte et le conseil
 * publié à la page Ferrailleur (« Remplir le conseil ») partent de là.
 * @param {object} p planète
 * @param {object} r la flotte cible du moment (flotteCible)
 * @returns {{ships:object, reste:object, bloque:number}}
 */
export function venteQuiTient(p, r){
  const ships = ((r && r.par[p.id]) || {}).ferrailleur || {};
  if(!Object.keys(ships).length) return {ships: {}, reste: {}, bloque: -1};
  const cap = production(p).cap, st = stockNow(p);
  return tientAuFerrailleur(ships, cap.map((x, j) => x - st[j]));
}

/* ---------- faire tendre vers la cible ---------- */

/** Les transporteurs posés sur une planète : un départ ne prend que ce qui est à quai (ISS-148). */
function fcQuai(p, now){ return fcSeuls(aQuai(p, now), FC_SOUTE); }
/**
 * La soute qu'une planète peut céder au-delà de ce qu'elle garde (ISS-182).
 * Ce qui dort sur sa lune ne lève pas le stock de la planète : prêter tout
 * le sol en comptant dessus la laisserait sans rien ce soir.
 */
function souteEnTrop(p, r, now, garde = r.par[p.id].soute.part){
  return Math.max(0, r.par[p.id].soute.actuelle - fcSouteDe(flotteLune(p, now)) - garde);
}

/**
 * Ce que « Ramener la soute » doit savoir de la flotte cible (ISS-688). Elle
 * ne regardait que le sol : trois expéditions en vol faisaient passer leur
 * planète pour vide, la carte y envoyait la soute des voisines, puis
 * Rééquilibrer la leur renvoyait.
 * @param {number} now horodatage courant
 * @param {object} r la flotte cible du moment (flotteCible)
 * @param {Array<object>} reeq les cartes Rééquilibrer du moment : ce qu'elles emportent n'est plus à prêter
 * @returns {{attendue:Map<string, number>, cedable:Map<string, number>}} par planète,
 *   la soute qui se posera avant la mise à l'abri, et celle qu'elle a en trop
 */
export function soutesDuSoir(now, r, reeq){
  const la = fcActuels(now, r.fen.rappel), attendue = new Map(), cedable = new Map();
  for(const p of S.planets){
    const promis = (reeq || []).filter(m => S.planets[m.p] === p).reduce((a, m) => a + fcSouteDe(m.ships), 0);
    attendue.set(p.id, Math.max(0, fcSouteDe(la.get(p.id)) - fcSouteDe(fcPlus(aQuai(p, now), fcNet(flotteLune(p, now))))));
    cedable.set(p.id, Math.max(0, Math.min(souteEnTrop(p, r, now, r.par[p.id].soute.marge), fcSouteDe(fcQuai(p, now))) - promis));
  }
  return {attendue, cedable};
}

/**
 * Ce qui doit bouger pour que chaque planète lève son stock ce soir : la soute
 * qui manque, et le kit noyau d'une planète d'expédition. Un seul calcul pour
 * les cartes et pour le tableau, qui se contredisaient sinon.
 * @returns {Array<{de:string, vers:string, ships:object, enVol:object}>} un vol
 *   par paire ; `enVol` ce que la source y ajoutera à son prochain retour
 */
function mouvementsDuSoir(now, r){
  if(r.fen.dedans || attaquesEntrantes(now).length) return [];
  const seuil = fcSeuil() / 100, NOYAU = ['pf', r.gros].filter(Boolean), plancher = convoiSeuils().min;
  /* ISS-728 : le seuil se juge au stock à lever, pas à la réserve de grands
     transporteurs. Une colonie presque vide n'a rien à mettre à l'abri. */
  const bas = p => { const s = r.par[p.id].soute; return s.besoin > 0 && s.actuelle < s.besoin * seuil; };
  /* ISS-688 : la plus démunie d'abord, sinon la dernière de la liste n'a rien. */
  const remplie = p => { const s = r.par[p.id].soute; return s.cible > 0 ? s.actuelle / s.cible : 1; };
  const servies = S.planets.slice().sort((a, b) => remplie(a) - remplie(b));
  const soutes = quai => {
    const sol = S.planets.map(p => quai ? fcQuai(p, now) : fcSeuls(actuelsSoir(r, p), FC_SOUTE));
    const trop = S.planets.map(p => souteEnTrop(p, r, now)), out = [];
    const prend = (j, montant, max) => {
      const ships = fcCharge(sol[j], montant, ['lc', 'sc'], max), c = fcSouteDe(ships);
      sol[j] = fcMoins(sol[j], ships); trop[j] -= c;
      return {ships, c};
    };
    for(const p of servies.filter(bas)){
      const t = r.par[p.id];
      for(let reste = t.soute.part - t.soute.actuelle; reste >= 1;){
        const j = fcDonneur(trop.map((x, n) => Math.min(x, fcSouteDe(sol[n]))), S.planets.indexOf(p)); if(j < 0) break;
        const {ships, c} = prend(j, reste, trop[j]);
        if(!(c > 0)) break;
        out.push({j, p, ships}); reste -= c;
      }
    }
    /* La marge ensuite, quand chacune a son dû : elle voyage avec un vol déjà
       décidé, et le donneur garde la sienne. */
    const servie = new Map();
    for(const v of out){
      const t = r.par[v.p.id], td = r.par[S.planets[v.j].id];
      const reste = t.soute.marge - t.soute.part - (servie.get(v.p) || 0);
      // à un vaisseau près : les deux marges ne tombent jamais juste
      const libre = Math.min(trop[v.j], Math.max(0, trop[v.j] - (td.soute.marge - td.soute.part)) + shipStats('lc').cargoEff);
      const {ships, c} = prend(v.j, reste, libre);
      v.ships = fcPlus(v.ships, ships); servie.set(v.p, (servie.get(v.p) || 0) + c);
    }
    /* ISS-441 : une soute sous le minimum de convoi ne vaut ni le clic ni
       l'emplacement. */
    return out.filter(v => fcSouteDe(v.ships) >= plancher).map(v => ({de: S.planets[v.j].id, vers: v.p.id, ships: v.ships}));
  };
  /* Le combat de la cible ne vaut pas un vol (ISS-169), et le kit noyau ne sert
     qu'à lancer une expédition : une planète qui n'en lance pas s'en passe. */
  const noyaux = suggestMoves(servies.map(p => {
    const t = r.par[p.id], a = t.actuel || {}, aq = aQuai(p, now), plus = {}, moins = {};
    for(const k of NOYAU){
      if(t.kits.length && t.noyau.ships[k]) plus[k] = Math.min(t.gap.plus[k] || 0, Math.max(0, t.noyau.ships[k] - (a[k] || 0)));
      moins[k] = Math.min(t.gap.moins[k] || 0, aq[k] || 0);
    }
    return {id: p.id, plus: fcNet(plus), moins: fcNet(moins)};
  }));
  const plusTard = new Map(soutes(false).map(m => [m.de + '>' + m.vers, m.ships])), paires = new Map();
  for(const m of soutes(true).concat(noyaux)){
    const cle = m.de + '>' + m.vers, e = paires.get(cle);
    if(e) e.ships = fcPlus(e.ships, m.ships); else paires.set(cle, Object.assign({}, m));
  }
  return [...paires.entries()].map(([cle, m]) => Object.assign(m, {enVol: fcSeuls(fcMoins(plusTard.get(cle), m.ships), FC_SOUTE)}));
}

/** Ce qu'une planète aura de posé à la mise à l'abri. */
function actuelsSoir(r, p){ const t = r.par[p.id]; return fcMoins(t.actuel, t.absents); }

/**
 * Les cartes « Rééquilibrer » : une par planète loin de sa cible — kit noyau
 * manquant là d'où partent les expéditions, ou soute sous le seuil — avec les
 * vaisseaux à y faire stationner. Jamais pendant la fenêtre de mise à l'abri
 * ni sous une attaque : ce ne sont pas des moments pour déplacer la flotte.
 * @returns {Array<object>} des missions du jour, au format de dailyMissions
 */
export function reequilibreCartes(now, r){
  now = now || Date.now();
  r = r || flotteCible(now);
  /* Wilfried, 2026-12-11 : en journée, les convois vers les cibles déplacent
     déjà les transporteurs d'une planète à l'autre ; une soute « basse » à
     midi ne dit rien du soir. Le rééquilibrage ne sert qu'à partir à l'abri
     avec la bonne soute : il ne sort que dans les heures qui précèdent. */
  if(avantFenetreReeq(now, r)) return [];
  const parId = id => S.planets.find(p => p.id === id), NOYAU = ['pf', r.gros].filter(Boolean), out = [];
  for(const mv of mouvementsDuSoir(now, r)){
    const enVol = mv.enVol;
    const src = parId(mv.de), dst = parId(mv.vers); if(!src || !dst) continue;
    const fl = flight(src.coords, dst.coords, mv.ships, 100); if(!fl) continue;
    /* Les ressources utiles à l'arrivée : le deutérium qui manquerait à la
       planète cible pour partir ce soir, pris sur ce que la source n'a pas à
       garder pour sa propre mise à l'abri. */
    const tD = r.par[dst.id].carburant, tS = r.par[src.id].carburant;
    const manqueD = tD && !tD.ok ? tD.fuel - tD.dispo : 0;
    const libreD = Math.max(0, Math.floor(stockNow(src)[2]) - fl.fuel - (tS ? tS.fuel : 0));
    const charge = [0, 0, Math.min(manqueD, libreD, souteUtile(fcSouteDe(mv.ships), 0))];
    const t = r.par[dst.id];
    const raison = [];
    if(FC_SOUTE.some(k => mv.ships[k])) raison.push(`soute ${fmtCourt(t.soute.actuelle)} pour ${fmtCourt(t.soute.cible)} visés`);
    if(NOYAU.some(k => mv.ships[k])) raison.push('kit noyau incomplet');
    /* Un kit noyau à compléter n'a pas d'heure : seule une soute qui manque
       pour ce soir est Important (ISS-441). */
    const pourSoute = FC_SOUTE.some(k => mv.ships[k]);
    out.push({id: 'reequilibre:' + src.id + '>' + dst.id, q: 'Flotte', every: 12, sev: pourSoute ? 'warn' : 'info', tags: [planetRef(dst)],
      what: `Rééquilibrer : ${shipList(mv.ships)} de ${planetRef(src)} vers ${planetRef(dst)}`,
      geste: 'Rééquilibrer', vol: {dur: fl.secs, end: now + fl.secs*1000},
      ships: mv.ships, dest: dst.coords, mission: 4, p: S.planets.indexOf(src), res: charge, dstId: dst.id,
      why: `${planetRef(dst)} est loin de sa flotte cible (${raison.join(', ') || 'écart'}). ${planetRef(src)} a ces vaisseaux en trop.`,
      how: ['<b>Stationner</b> : les vaisseaux restent sur la planète cible. En Transport, ils reviendraient à leur départ et l\'écart resterait.',
        `${dur(fl.secs)} de vol à 100 %, ${fmt(fl.fuel)} deutérium.`,
        charge[2] > 0 ? `Emporte ${fmt(charge[2])} deutérium : il manque à ${esc(planetRef(dst))} pour partir ce soir.` : 'Rien d\'utile à emporter : la planète cible a ce qu\'il lui faut pour partir ce soir.',
        ...(Object.keys(enVol).length ? [`${shipList(enVol)} de plus sont en vol : ils partiront à leur retour sur ${esc(planetRef(src))}.`] : []),
        'Le détail de la cible est dans Outils › Flotte.']});
  }
  return out;
}

/**
 * Sur un vol déjà proposé (rapatriement, convoi), les vaisseaux en trop sur la
 * source qui manquent à l'arrivée. Le vol lui-même reste en Transport : ce qui
 * doit rester là-bas part dans un second envoi, en Stationner, sur le même
 * trajet.
 * @returns {string} une phrase, vide s'il n'y a rien à ajouter
 */
export function flotteAjout(r, src, dst){
  if(!r || !src || !dst || src === dst || r.fen.dedans) return '';
  const a = r.par[src.id], b = r.par[dst.id]; if(!a || !b) return '';
  const add = {};
  for(const [k, n] of Object.entries(b.gap.plus)){ const q = Math.min(n, a.gap.moins[k] || 0); if(q > 0) add[k] = q; }
  if(!Object.keys(add).length) return '';
  return `Flotte cible : profite du trajet pour envoyer aussi ${shipList(add)} en Stationner vers ${planetRef(dst)} (un second envoi), ils y restent et rapprochent les deux planètes de leur cible.`;
}
