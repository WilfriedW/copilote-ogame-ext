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
import { tenueEnCours } from '../core/tenue.js';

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
export function goulot(prodEmpire){
  /* Sous `sousTenue` (src/core/tenue.js), le goulot sans argument se lit une
     fois par classement de planète. */
  const tenue = tenueEnCours();
  if(!prodEmpire && tenue){
    if(!('g' in tenue)) tenue.g = goulotCalcule();
    return tenue.g && Object.assign({}, tenue.g);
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

/**
 * Les réglages de la carte Marchand, lus dans `marchand` de rules.json :
 * `gainMinH`, les heures qu'un échange doit faire gagner aux priorités pour
 * valoir le détour ; `minimum`, ce qu'il doit céder au moins, en équivalent
 * métal. Une valeur illisible ou hors bornes reprend 6 h et 500 000.
 */
export function marchandReglages(){
  const r = REGLES.marchand && typeof REGLES.marchand === 'object' ? REGLES.marchand : {};
  const lit = (v, d, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= max ? +v : d;
  return {gainMinH: lit(r.gainMinH, 6, 24 * 30), minimum: lit(r.minimum, 500000, 1e12)};
}

/**
 * ENH-597 — l'échange au Marchand qui rapproche le plus les priorités du
 * joueur. Chaque ressource met un temps à se réunir à l'échelle de l'empire
 * (stock et production) ; les priorités attendent la plus lente. Au taux
 * réglé, l'échange égalise ces temps : il cède ce qui serait encore en trop
 * le jour où tout serait réuni, contre ce qui manquerait. On ne cède que le
 * stock présent au-delà de ce que les priorités en demandent.
 * @param {number[]} ratio le taux réglé, métal:cristal:deutérium
 * @returns {{cede:number[], recoit:number[], avant:number, apres:number, manque:number[], valeur:number}|null}
 *   `avant` et `apres` en heures ; null sans échange utile
 */
export function echangeMarchand(ratio){
  const besoin = besoinPriorites();
  if(!besoin.some(x => x > 0)) return null;
  const st = [0, 0, 0], prod = [0, 0, 0];
  for(const p of S.planets || []){
    if(!p || !p.stock) continue;
    const s = Array.isArray(p.st) ? p.st : [p.stock.m, p.stock.c, p.stock.d], pr = production(p);
    for(let j = 0; j < 3; j++) st[j] += Math.max(0, +s[j] || 0);
    prod[0] += Math.max(0, pr.m || 0); prod[1] += Math.max(0, pr.c || 0); prod[2] += Math.max(0, pr.d || 0);
  }
  // Ce que vaut une unité de chaque ressource, en métal, au taux réglé.
  const r = Array.isArray(ratio) && ratio.length === 3 && ratio.every(x => +x > 0) ? ratio.map(Number) : [3, 2, 1];
  const w = r.map(x => r[0] / x);
  const heures = d => Math.max(0, ...d.map((x, j) => x > 0 ? (prod[j] > 0 ? x / prod[j] : Infinity) : 0));
  const manque = besoin.map((b, j) => b - st[j]);
  const avant = heures(manque);
  if(!(avant > 0)) return null;
  // L'heure où tout serait réuni si l'on pouvait tout échanger.
  const pv = w.reduce((t, x, j) => t + x * prod[j], 0);
  const T = pv > 0 ? Math.max(0, manque.reduce((t, x, j) => t + w[j] * x, 0) / pv) : 0;
  const reste = manque.map((x, j) => x - prod[j] * T);
  /* Le stock que les priorités demandent elles-mêmes ne se vend pas, même
     si la production le rendrait à temps : il sert aussi aux chantiers qui
     tournent d'ici là (hangars, mines de métal), et le plan simulé ne sait
     rien de l'échange. */
  const enTrop = reste.map((x, j) => x < 0 ? Math.min(-x, Math.max(0, st[j] - besoin[j])) : 0);
  const aRecevoir = reste.map(x => Math.max(0, x));
  const offre = enTrop.reduce((t, x, j) => t + x * w[j], 0), demande = aRecevoir.reduce((t, x, j) => t + x * w[j], 0);
  const valeur = Math.min(offre, demande);
  if(!(valeur > 0)) return null;
  // On ne cède que ce qu'il faut, les ressources les plus en trop d'abord.
  const cede = [0, 0, 0];
  let v = valeur;
  for(const j of [0, 1, 2].sort((a, b) => enTrop[b] * w[b] - enTrop[a] * w[a])){
    const x = Math.min(enTrop[j], v / w[j]);
    if(x > 0){ cede[j] = Math.floor(x); v -= x * w[j]; }
  }
  const recoit = aRecevoir.map(x => Math.floor(x * valeur / demande));
  const apres = heures(manque.map((x, j) => x + cede[j] - recoit[j]));
  return {cede, recoit, avant, apres, manque, valeur:Math.round(valeur)};
}

/**
 * ISS-624 — l'échange qui rend une cible payable tout de suite sur sa
 * planète. `echangeMarchand` raisonne sur l'empire et toutes les priorités
 * ensemble : le métal de M 79 8 y restait réservé aux autres cibles, et la
 * carte ne sortait pas, alors qu'Astrophysique 16 n'attendait que 3 M de
 * cristal et 1,7 M de deutérium à côté de 14 M de métal en trop sur place.
 * Ici, seule la planète qui paie compte : ce qui dépasse le coût de la cible
 * s'échange contre ce qui lui manque, au taux réglé.
 * @param {number[]} cout le coût de la cible
 * @param {number[]} stock le stock de sa planète
 * @param {number[]} ratio le taux réglé, métal:cristal:deutérium
 * @returns {{cede:number[], recoit:number[]}|null} null si rien ne manque ou
 *   si le surplus de la planète ne couvre pas tout le manque
 */
export function echangePourCible(cout, stock, ratio){
  const r = Array.isArray(ratio) && ratio.length === 3 && ratio.every(x => +x > 0) ? ratio.map(Number) : [3, 2, 1];
  const w = r.map(x => r[0] / x);
  const manque = [0, 1, 2].map(j => Math.max(0, (+cout[j] || 0) - (+stock[j] || 0)));
  if(!manque.some(x => x > 0)) return null;
  const enTrop = [0, 1, 2].map(j => Math.max(0, (+stock[j] || 0) - (+cout[j] || 0)));
  let v = manque.reduce((t, x, j) => t + x * w[j], 0);
  if(enTrop.reduce((t, x, j) => t + x * w[j], 0) < v) return null;
  // On cède d'abord ce dont la planète a le plus en trop, en valeur.
  const cede = [0, 0, 0];
  for(const j of [0, 1, 2].sort((a, b) => enTrop[b] * w[b] - enTrop[a] * w[a])){
    if(!(v > 0)) break;
    const x = Math.min(enTrop[j], v / w[j]);
    if(x > 0){ cede[j] = Math.ceil(x); v -= x * w[j]; }
  }
  return {cede, recoit:manque.map(x => Math.ceil(x))};
}
