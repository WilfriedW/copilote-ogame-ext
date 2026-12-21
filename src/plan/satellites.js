/* ---------- les satellites solaires, outil ponctuel (ENH-245) ----------
   Un satellite part en débris au premier raid : un mineur ne doit pas en
   dépendre. Ils servent à franchir un seuil (journee.js, `seuilPonctuel`) ou
   de pont le temps qu'une centrale se construise. Ce module dit quelle
   centrale rend ceux qui sont au sol superflus. */

import { REGLES } from '../regles/fichier.js';
import { B, rangeCost, SAT_COST } from '../core/formules.js';
import { production, mse, planeteDurable } from '../economie/production.js';
import { reqOk } from '../economie/centre.js';
import { mineurReglages } from '../flotte/surplus.js';

/**
 * Les réglages, lus dans `satellites` de rules.json. Une valeur illisible ou
 * hors bornes reprend celle de l'issue : 5 % de marge sur la consommation, et
 * une vente au ferrailleur qui doit faire gagner au moins 2 h à un besoin.
 * `soirH` (ENH-352) : les heures avant le coucher où le remplacement se
 * propose, parce que c'est la nuit qu'un raid les emporte.
 */
export function satsReglages(){
  const r = REGLES.satellites && typeof REGLES.satellites === 'object' ? REGLES.satellites : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {margeEnergie: lit(r.margeEnergie, 0.05, 0, 1), gainMinH: lit(r.gainMinH, 2, 0, 168), soirH: lit(r.soirH, 3, 0, 24)};
}

/**
 * ENH-352 : l'énergie tient-elle avec les satellites au sol ? Tant qu'oui, les
 * remplacer n'a rien d'urgent (choix de Wilfried) : la centrale se propose
 * le soir ou sur des ressources en trop, elle ne prend plus la file.
 */
export function satsTiennent(p){
  const pr = production(p);
  return pr.eProd >= pr.eCons;
}

/**
 * La centrale qui couvre la consommation de la planète sans ses satellites,
 * marge comprise : solaire ou fusion, la moins chère par point d'énergie, comme
 * `energyOptions`. Le palier va jusqu'à quinze niveaux, la même borne que
 * `rankUpgrades` ; au-delà, il réduit l'écart sans le combler (`couvre` faux).
 * Null quand la planète n'a pas de satellite ou s'en passe déjà.
 * @returns {{k:string, lvl:number, vise:number, n:number, manque:number,
 *   gain:number, cost:number[], perPoint:number, couvre:boolean}|null}
 */
export function remplacementSats(p){
  if(!(p && p.sats > 0)) return null;
  // ISS-672 : la centrale restera après le boosteur, elle se mesure sans lui.
  const sans = Object.assign({}, planeteDurable(p), {sats:0}), base = production(sans);
  const manque = Math.ceil(base.eCons * (1 + satsReglages().margeEnergie) - base.eProd);
  if(manque <= 0) return null;
  let best = null;
  for(const k of ['solar', 'fusion']){
    if(k === 'fusion' && reqOk(B.fusion.req, p).length) continue;
    const de = p.b[k] || 0;
    for(let n = 1; n <= 15; n++){
      const gain = production(sans, {[k]: de + n}).eProd - base.eProd;
      if(gain < manque && n < 15) continue;
      const cost = rangeCost(B[k], de, de + n), perPoint = gain > 0 ? mse(...cost) / gain : Infinity;
      if(gain > 0 && (!best || perPoint < best.perPoint))
        best = {k, lvl:de + 1, vise:de + n, n, manque, gain, cost, perPoint, couvre:gain >= manque};
      break;
    }
  }
  return best;
}

/**
 * ENH-356 : des satellites posés le temps qu'une centrale se construise, puis
 * revendus au ferrailleur. Leur prix, ce que la revente rend au taux réglé
 * (le même que le mode mineur), la production qu'ils rendent aux mines
 * bridées, et en combien d'heures cette production rembourse la perte.
 * La comparaison se fait en équivalent métal, au ratio du joueur : le gain
 * vient surtout en métal, la perte en cristal.
 * @param {object} p planète de S.planets
 * @param {number} n satellites du lot
 * @returns {{n:number, energie:number, cost:number[], rendu:number[],
 *   perte:number[], gain:number[], gainMse:number, perteMse:number,
 *   rembourseH:number, taux:number}}
 */
export function satsTemporaires(p, n){
  const taux = mineurReglages().tauxFerrailleur;
  const base = production(p), avec = production(Object.assign({}, p, {sats:(p.sats || 0) + n}));
  const cost = SAT_COST.map(x => x * n), rendu = cost.map(x => Math.floor(x * taux));
  const perte = cost.map((x, j) => x - rendu[j]);
  const gain = [avec.m - base.m, avec.c - base.c, avec.d - base.d];
  const gainMse = mse(...gain), perteMse = mse(...perte);
  return {n, energie:avec.eProd - base.eProd, cost, rendu, perte, gain, gainMse, perteMse,
    rembourseH:gainMse > 0 ? perteMse / gainMse : Infinity, taux};
}
