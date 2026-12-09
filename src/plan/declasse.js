/* ---------- une carte qui retarde une cible (ENH-447) ----------
   Une carte qui prend sur ce qu'une planète réserve pour sa cible passe
   derrière les autres, avec le retard chiffré, et un bouton pour la faire
   quand même (choix de Wilfried, 2026-12-09 : déclassée, jamais cachée).

   Le retard s'approche sans resimuler : ce que la carte prend sur la réserve,
   divisé par la production de la planète, ressource par ressource ; la plus
   lente donne le retard. */
import { S } from '../core/etat.js';
import { stockNow, production } from '../economie/production.js';
import { jamaisDeclasses, quandMemeHeures } from '../regles/moteur.js';

/**
 * Le retard qu'une dépense sur une planète causerait à sa cible.
 * @param {object} plan le plan du jour (ses objectifs de première connexion)
 * @param {string} pid la planète qui paie
 * @param {number[]} cost
 * @returns {{cible:string, heures:number}|null} null quand rien n'est pris sur la réserve
 */
export function retardDe(plan, pid, cost){
  const i = (S.planets || []).findIndex(p => p.id === pid), p = S.planets[i];
  const s0 = plan && plan.sessions && plan.sessions[0];
  if(!p || !s0 || !Array.isArray(cost)) return null;
  // Les objectifs d'une priorité du joueur portent un rang ; les autres non.
  const siens = (s0.goals || []).filter(g => g.p === i && isFinite(g.rang)).sort((a, b) => a.rang - b.rang);
  if(!siens.length) return null;
  const st = stockNow(p), pr = production(p), prod = [pr.m, pr.c, pr.d];
  let heures = 0;
  for(let j = 0; j < 3; j++){
    const reserve = Math.min(st[j], siens.reduce((t, g) => t + (g.cost[j] || 0), 0));
    const pris = Math.min(reserve, Math.max(0, (cost[j] || 0) - Math.max(0, st[j] - reserve)));
    if(pris > 0) heures = Math.max(heures, prod[j] > 0 ? pris / prod[j] : Infinity);
  }
  return heures > 0 ? {cible:siens[0].label, heures} : null;
}

/** La clé du « quand même » d'une carte, pour la journée. */
export const cleQuandMeme = l => `${l.regle || ''}|${l.pid || ''}|${l.valeur == null ? '' : l.valeur}`;

/**
 * Marque une ligne de Conseils qui retarderait une cible (`l.retarde`), sauf
 * les règles qui ne se déclassent jamais et ce que le joueur a voulu faire
 * quand même aujourd'hui.
 * @returns {object} la ligne
 */
export function declasse(l, plan){
  if(!l || !l.cost || !l.pid || jamaisDeclasses().has(l.regle)) return l;
  const t = ((S.daily || {}).quand || {})[cleQuandMeme(l)];
  if(t && Date.now() - t < quandMemeHeures() * 3600e3) return l;
  const r = retardDe(plan, l.pid, l.cost);
  if(r) l.retarde = r;
  return l;
}

/** « retarde Nanites 2 d'environ 5 h » */
export function retardTexte(r){
  if(!r) return '';
  const h = r.heures;
  const q = !isFinite(h) ? '' : h < 1 ? ` d'environ ${Math.max(1, Math.round(h * 60))} min`
    : h < 48 ? ` d'environ ${Math.round(h)} h` : ` d'environ ${Math.round(h / 24)} j`;
  return `retarde ${r.cible}${q}`;
}
