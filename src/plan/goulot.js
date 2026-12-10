/* ---------- le goulot de l'empire (ENH-352) ----------
   `besoinEmpire` juge une ressource sur le mélange de production : un empire
   qui produit sa part de deutérium n'en manque pas, selon lui. Il ne voit ni
   le stock ni ce que les priorités du joueur demandent. Le 2 décembre, chez
   Wilfried, le deutérium pesait 1,12 (le cristal 1,22) alors qu'il bloquait
   Nanites 3 et la recherche intergalactique, et que 13 M de cristal
   dormaient. Ce module dit quelle ressource retient les priorités, en
   heures de production de l'empire : c'est elle que le plan protège. */
import { S } from '../core/etat.js';
import { B, T, levelCost } from '../core/formules.js';
import { planetById } from '../core/planetes.js';
import { production } from '../economie/production.js';
import { REGLES } from '../regles/fichier.js';
import { priosSansCentre } from './priorites.js';

/**
 * Les réglages, lus dans `goulot` de rules.json : `heuresMin`, l'attente sous
 * laquelle une ressource ne bloque rien (le temps d'une session, une livraison
 * la comble). Une valeur illisible ou hors bornes reprend 6 h.
 */
export function goulotReglages(){
  const r = REGLES.goulot && typeof REGLES.goulot === 'object' ? REGLES.goulot : {};
  const v = r.heuresMin;
  return {heuresMin: v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 168 ? +v : 6};
}

/**
 * Ce que les priorités du joueur demandent, au prochain pas de chacune : un
 * niveau de bâtiment, une recherche. Les cases de forme de vie et les lunes
 * n'entrent pas : leurs coûts suivent d'autres formules, et elles pèsent peu
 * face à une recherche à plusieurs millions.
 * @returns {number[]} métal, cristal, deutérium
 */
export function besoinPriorites(){
  const tot = [0, 0, 0];
  for(const e of priosSansCentre()){
    let c = null;
    if(e.kind === 'b'){ const p = planetById(e.pid); if(p) c = levelCost(B[e.k], (p.b[e.k] || 0) + 1); }
    else if(e.kind === 't') c = levelCost(T[e.k], (S.tech[e.k] || 0) + 1);
    if(c) for(let j = 0; j < 3; j++) tot[j] += c[j] || 0;
  }
  return tot;
}

/**
 * La ressource qui retient les priorités : celle dont le manque, au stock de
 * l'empire, prend le plus d'heures de production à combler, au-delà de
 * `heuresMin`. Le stock et la production comptent pour tout l'empire : les
 * transports rassemblent ce qui manque là où la priorité se paie.
 * @param {number[]} [prodEmpire] la production horaire de l'empire, quand
 *   l'appelant l'a déjà sommée : `besoinEmpire` tourne à chaque classement.
 * @returns {{k:number, heures:number, manque:number}|null} null sans goulot
 */
/* Le classement d'une planète (`pickBuildings`) relisait le goulot et le
   besoin de l'empire jusqu'à huit fois, sur un empire qui ne bouge pas
   pendant ce temps : 18 productions à chaque fois, 40 000 par journée
   simulée chez Wilfried (ENH-479). `sousTenue` garde ces deux lectures le
   temps d'un appel ; hors d'elle, rien n'est gardé. */
let tenueClassement = null;
export function sousTenue(fn){
  const avant = tenueClassement;
  tenueClassement = {};
  try{ return fn(); } finally { tenueClassement = avant; }
}
/** Ce que `sousTenue` garde, ou null hors d'elle. */
export function tenueEnCours(){ return tenueClassement; }
export function goulot(prodEmpire){
  if(!prodEmpire && tenueClassement){
    if(!('g' in tenueClassement)) tenueClassement.g = goulotCalcule();
    return tenueClassement.g && Object.assign({}, tenueClassement.g);
  }
  return goulotCalcule(prodEmpire);
}
function goulotCalcule(prodEmpire){
  const besoin = besoinPriorites();
  if(!besoin.some(x => x > 0)) return null;
  const st = [0, 0, 0], prod = prodEmpire ? prodEmpire.slice() : [0, 0, 0];
  for(const p of S.planets || []){
    /* Pendant la journée simulée, `S.planets` porte des copies dont le stock
       projeté est `st` : le goulot suit alors ce que la journée dépense. */
    const s = Array.isArray(p && p.st) ? p.st : p && p.stock ? [p.stock.m, p.stock.c, p.stock.d] : null;
    if(!s) continue;
    for(let j = 0; j < 3; j++) st[j] += +s[j] || 0;
    if(!prodEmpire){ const pr = production(p); prod[0] += pr.m; prod[1] += pr.c; prod[2] += pr.d; }
  }
  let best = null;
  for(let j = 0; j < 3; j++){
    const manque = besoin[j] - st[j];
    if(!(manque > 0)) continue;
    const heures = prod[j] > 0 ? manque / prod[j] : Infinity;
    if(!best || heures > best.heures) best = {k:j, heures, manque};
  }
  return best && best.heures >= goulotReglages().heuresMin ? best : null;
}
/** Vrai quand le deutérium retient les priorités du joueur. */
export function goulotDeut(){ const g = goulot(); return !!g && g.k === 2; }
