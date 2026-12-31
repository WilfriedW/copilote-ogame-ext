/* ---------- le surplus de flotte du mode mineur (ENH-239) ----------
   Un mineur ne garde que la flotte qui lui sert : ses kits d'expédition, sa
   soute, ses sondes et ses outils. Le reste dort au sol, attire les raids et
   ne rapporte rien. Ce module dit quelle part de ce reste les expéditions des
   prochains jours peuvent emporter en remplissage, et ce que vaudrait le
   reste au ferrailleur.

   Le mode se pose par une question du profil (`S.profil.flotteExpo`), distincte
   du style « Mineur » : un mineur peut garder une flotte de combat, et un autre
   style peut n'en vouloir aucune.

   Lecture seule : la vente reste un clic du joueur dans le jeu, et le copilote
   ne propose jamais de dépenser de l'antimatière pour la négocier. */

import { S } from '../core/etat.js';
import { mse } from '../economie/production.js';
import { SHIP_COST } from './coques.js';
import { EXPO_COMBAT, EXPO_XP } from './expeditions.js';
import { REGLES } from '../regles/fichier.js';

const JOUR = 864e5;
/* L'historique ne compte que sur une semaine : au-delà, le rythme du joueur a
   pu changer (Astrophysique, absence, classe). */
const SEMAINE = 7;

/**
 * Les réglages du mode, lus dans `modeMineur` de rules.json. Une valeur
 * illisible ou hors bornes reprend celle par défaut, validée par Wilfried le
 * 2026-11-30 (3 expéditions par jour et par emplacement, pas 6).
 */
export function mineurReglages(){
  const r = REGLES.modeMineur && typeof REGLES.modeMineur === 'object' ? REGLES.modeMineur : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {
    jours: lit(r.jours, 2, 0.25, 30),
    exposParJour: lit(r.exposParJour, 3, 0, 24),
    tauxFerrailleur: lit(r.tauxFerrailleur, 0.35, 0, 1),
    margeEclaireurs: Math.floor(lit(r.margeEclaireurs, 1, 0, 100))
  };
}

/**
 * ENH-598 : ce que la vente d'une planète doit rendre pour faire une carte, en
 * équivalent métal (`modeMineur.ferrailleMin` de rules.json, 500 000 sinon).
 */
export function ferrailleMin(){
  const r = REGLES.modeMineur && typeof REGLES.modeMineur === 'object' ? REGLES.modeMineur : {}, v = r.ferrailleMin;
  return v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 1e12 ? +v : 500000;
}

/** Le joueur a dit que sa flotte de combat ne sert qu'à ses expéditions. */
export function modeMineur(){ return !!(S.profil && S.profil.flotteExpo); }

/**
 * Expéditions attendues sur les `jours` du réglage. L'historique d'une semaine
 * fait foi quand il existe ; un historique plus jeune compte sur sa propre
 * durée, sans quoi trois jours de relevés passeraient pour un joueur lent.
 * Sans historique : emplacements × expéditions par jour et par emplacement.
 * @param {number} nKits emplacements d'expédition
 * @param {number} [now]
 */
export function exposPrevues(nKits, now){
  now = now || Date.now();
  const c = mineurReglages();
  const parties = (S.expoLog || []).map(e => e && e.aller).filter(a => a && a <= now && now - a < SEMAINE * JOUR);
  if(parties.length){
    const jours = Math.min(SEMAINE, Math.max(1, (now - Math.min(...parties)) / JOUR));
    return Math.round(parties.length / jours * c.jours);
  }
  return Math.round(Math.max(0, nKits) * c.exposParJour * c.jours);
}

/**
 * Partage un surplus entre le remplissage des prochaines expéditions et le
 * ferrailleur. Le remplissage prend d'abord les types qui brûlent le moins de
 * carburant par point, dans l'ordre même où `expoFleet` complète le plafond ;
 * un type qui ne sert pas de remplissage (Éclaireur) va tout entier au
 * ferrailleur.
 * @param {Object<string, number>} surplus vaisseaux en trop, par type
 * @param {number} places points de remplissage d'une expédition
 * @param {number} nExpos expéditions attendues
 * @returns {{remplissage:object, ferrailleur:object, capacite:number}}
 */
export function partageSurplus(surplus, places, nExpos){
  const capacite = Math.max(0, Math.floor(places || 0)) * Math.max(0, Math.floor(nExpos || 0));
  let reste = capacite;
  const remplissage = {}, ferrailleur = {};
  for(const k of EXPO_COMBAT){
    const n = (surplus || {})[k] || 0; if(!n) continue;
    const r = Math.min(n, Math.floor(reste / EXPO_XP[k]));
    if(r > 0){ remplissage[k] = r; reste -= r * EXPO_XP[k]; }
  }
  for(const [k, n] of Object.entries(surplus || {})){
    const f = n - (remplissage[k] || 0);
    if(f > 0) ferrailleur[k] = f;
  }
  return {remplissage, ferrailleur, capacite};
}

/**
 * La part d'une vente au ferrailleur que les entrepôts peuvent recevoir
 * (ISS-759). Le jeu ne rend jamais plus que la place libre, et refuse le lot
 * qui la dépasse. Les vaisseaux qui ne touchent pas une ressource trop pleine
 * passent d'abord (les GT ne rendent pas de deutérium), puis les autres
 * jusqu'à la place qui reste. Même borne que l'encart de la page (ENH-358) :
 * par type, au plus `place / rendu d'un vaisseau`, arrondi vers le bas.
 * @param {object} ships vaisseaux à vendre, par clé
 * @param {number[]|null} libre place libre en métal, cristal, deutérium ; null = inconnue
 * @param {number} [taux] taux du ferrailleur, celui des réglages sinon
 * @returns {{ships:object, reste:object, bloque:number}} le lot qui tient,
 *   ce qui attend de la place, et la ressource qui bloque (-1 si aucune)
 */
export function tientAuFerrailleur(ships, libre, taux = mineurReglages().tauxFerrailleur){
  const lot = {}, reste = {};
  if(!libre) return {ships: Object.assign({}, ships), reste, bloque: -1};
  const place = libre.map(x => Math.max(0, +x || 0)), un = k => (SHIP_COST[k] || [0, 0, 0]).slice(0, 3).map(x => x * taux);
  const deborde = ([k, n]) => un(k).filter((x, j) => x > 0 && x * n > place[j]).length;
  // tri stable : l'ordre du surplus se garde à égalité
  const types = Object.entries(ships || {}).filter(([k, n]) => n > 0 && SHIP_COST[k]).map((e, i) => [e, deborde(e), i])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  let bloque = -1;
  for(const [k, n] of types){
    const u = un(k);
    let max = n, par = -1;
    for(let j = 0; j < 3; j++){
      if(!(u[j] > 0)) continue;
      const q = Math.floor(place[j] / u[j]);
      if(q < max){ max = q; par = j; }
    }
    max = Math.max(0, max);
    if(max > 0){ lot[k] = max; for(let j = 0; j < 3; j++) place[j] -= u[j] * max; }
    if(max < n){ reste[k] = n - max; if(bloque < 0) bloque = par; }
  }
  return {ships: lot, reste, bloque};
}

/**
 * Ce que le ferrailleur rendrait au taux réglé, sans négociation.
 * @returns {{m:number, c:number, d:number, mse:number}}
 */
export function valeurFerrailleur(ships){
  const t = mineurReglages().tauxFerrailleur, v = [0, 0, 0];
  for(const [k, n] of Object.entries(ships || {})){
    const c = SHIP_COST[k]; if(!c || !n) continue;
    for(let i = 0; i < 3; i++) v[i] += c[i] * t * n;
  }
  const [m, c, d] = v.map(Math.floor);
  return {m, c, d, mse: Math.round(mse(m, c, d))};
}
