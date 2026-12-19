/* ---------- le silo de missiles (ENH-621) ----------
   Des missiles interplanétaires visent la défense au sol, et rien d'autre ne
   les arrête qu'un missile d'interception : un par missile reçu. Le joueur
   s'est fait raser sa défense le 2026-12-18 sans en avoir un seul, parce que
   le copilote ne lisait ni le silo ni les missiles, et ne les proposait pas.

   Les missiles vivent dans le silo, pas au sol : ils ne protègent pas d'un
   pillage et ne tirent sur aucune flotte. Ils restent donc hors de `p.defs`
   (et du total `p.def`), dans `p.missiles`. Ils passent par le même chantier,
   la même file lue et les mêmes liens que la défense.

   Coûts et place relevés sur le wiki : un niveau de silo range 10 missiles
   d'interception, un interplanétaire en prend la place de deux. */
import { B, levelCost } from '../core/formules.js';
import { num } from '../core/format.js';
import { mse, production } from '../economie/production.js';
import { SHIP_COST, SHIP_REQ } from '../flotte/coques.js';
import { SHIP_PLURAL, SHIP_ONE } from '../flotte/vaisseaux.js';
import { sortisDepuisSol, enFileLue } from '../flotte/file-chantier.js';
import { siloReglages } from '../regles/moteur.js';

export const MISSILES = {
  abm: {n:"Missile d'interception", o:"missile d'interception", p:"missiles d'interception", c:[8000,0,2000], place:1, r:{b:{silo:2}, t:{}}},
  ipm: {n:'Missile interplanétaire', o:'missile interplanétaire', p:'missiles interplanétaires', c:[12500,2500,10000], place:2, r:{b:{silo:4}, t:{impulse:1}}},
};
/* Places d'un niveau de silo, comptées en missiles d'interception. */
export const SILO_PLACES = 10;

/**
 * Les missiles dans le silo à cet instant : la dernière lecture, plus ce que
 * la file du chantier a sorti depuis.
 * @param {object} p planète
 * @param {number} [now]
 * @returns {{abm:number, ipm:number}|null} null quand ils n'ont jamais été lus
 */
export function missilesAuSol(p, now = Date.now()){
  if(!p || !p.missiles) return null;
  const o = {abm:num(p.missiles.abm, 0), ipm:num(p.missiles.ipm, 0)};
  for(const [k, n] of Object.entries(sortisDepuisSol(p, 'missiles', now) || {})) if(o[k] != null) o[k] += n;
  return o;
}

/**
 * Le niveau du silo que le plan vise sur cette planète : assez pour des
 * missiles d'interception, plus sur une grande planète qui produit de quoi
 * le payer. Une petite planète ne gâche pas ses cases pour un silo.
 *   min(plafond, ⌊cases max / casesParNiveau⌋, plus haut niveau payé par
 *   heuresProd heures de production), jamais sous niveauMin.
 * Sans relevé des cases, la taille ne monte pas au-delà du minimum.
 * @param {object} p planète
 * @returns {number}
 */
export function siloVise(p){
  const r = siloReglages();
  const max = p && p.cases && p.cases.max > 0 ? p.cases.max : 0;
  const parTaille = Math.floor(max / r.casesParNiveau);
  const pr = production(p), budget = mse(pr.m, pr.c, pr.d) * r.heuresProd;
  let parProd = 0;
  while(parProd < r.plafond && mse(...levelCost(B.silo, parProd + 1)) <= budget) parProd++;
  return Math.max(r.niveauMin, Math.min(r.plafond, parTaille, parProd));
}

/**
 * Les missiles d'interception qui manquent pour remplir le silo tel qu'il
 * est : 10 par niveau, moins deux places par interplanétaire, moins ce qui
 * est déjà dedans ou en file.
 * @param {object} p planète
 * @param {number} [now]
 * @param {object} [enFile] missiles en file, sinon la file lue
 * @returns {{manque:number, places:number, abm:number, ipm:number, file:number}|null}
 *   null quand les missiles n'ont jamais été lus ou qu'aucun ne peut entrer
 */
export function interceptionsManquantes(p, now = Date.now(), enFile){
  const m = missilesAuSol(p, now);
  if(!m || num(p.b && p.b.silo, 0) < MISSILES.abm.r.b.silo) return null;
  const f = enFile || enFileLue(p, 'missiles', now) || {};
  const file = num(f.abm, 0), places = num(p.b.silo, 0) * SILO_PLACES - (m.ipm + num(f.ipm, 0)) * MISSILES.ipm.place;
  return {manque:Math.max(0, places - m.abm - file), places, abm:m.abm, ipm:m.ipm, file};
}

/* Même chantier que la défense : un seul endroit les nomme et les tarife. */
for(const [k, d] of Object.entries(MISSILES)){ SHIP_COST[k] = d.c; SHIP_REQ[k] = d.r; SHIP_PLURAL[k] = d.p; SHIP_ONE[k] = d.o; }
