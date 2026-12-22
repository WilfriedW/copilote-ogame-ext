/* ---------- vider une lune ----------
   ENH-680 : la lune ne sert plus d'abri par défaut. Ce module dit si le
   joueur l'a rallumée, et ce qu'il faut redescendre sinon. Il n'emprunte rien
   aux expéditions ni à la mise à l'abri, qui le lisent toutes les deux. */
import { aQuai, flotteLune, SHIPS, shipStats, flight } from '../flotte/vaisseaux.js';
import { SHIP_COST } from '../flotte/coques.js';
import { levelCost } from '../core/formules.js';
import { convoiSeuils, regle, regleParam } from '../regles/moteur.js';
import { LUNE_B, luneProchain } from './lunes.js';

// Grands transporteurs d'abord : moins de vaisseaux pour la même soute.
export const LUNE_TRANSPORTEURS = ['lc', 'sc'];
/* Le deutérium d'abord, il vaut trois métaux ; le carburant du vol reste. */
function chargeLune(st, soute, fuel){
  const dispo = [st[0], st[1], Math.max(0, st[2] - fuel)], out = [0, 0, 0];
  for(const j of [2, 1, 0]){ out[j] = Math.floor(Math.min(dispo[j], soute)); soute -= out[j]; }
  return out;
}
/**
 * Le joueur fait-il vivre sa flotte sur ses lunes (garage, expéditions, nuit,
 * convois depuis la lune) ? Coupé par défaut depuis ENH-680 : le 21/12, la
 * lune de D 92 11 a été pillée quatre fois. Elle échappe à la phalange, pas à
 * une sonde, et n'a aucune défense quand sa planète en a. Une règle illisible
 * vaut « coupé » : dans le doute, on n'expose rien.
 * @returns {boolean}
 */
export function luneAbrite(){
  const r = regle('LUNE_QUAI');
  return !!(r && r.on);
}
/**
 * Ce qui dort sur une lune sans défense et doit en redescendre (ENH-680), ou
 * null. Stationner, toute la flotte et tout le stock, deutérium compris : la
 * planète a la défense, et la mise à l'abri du soir part d'elle. Ce que coûte
 * le prochain chantier de la lune y reste, sinon la carte renverrait ce que
 * le joueur vient d'y livrer.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {{monter:boolean, ships:object, res:number[], stock:number[], reste:number, fuel:number, secs:number, manqueDeut:boolean}|null}
 */
export function luneAVider(p, now){
  const L = p && p.lune;
  if(!L || !p.coords) return null;
  const st = L.stock || {}, stock = ['m', 'c', 'd'].map(k => Math.max(0, Math.floor(+st[k] || 0)));
  const ch = luneProchain(p, regleParam('LUNE_PROCHAIN', 'casesLibres', 1), now);
  const cout = ch ? levelCost(LUNE_B[ch.k], ch.lvl) : null;
  if(cout && (ch.source === 'prio' || stock.every((x, j) => x >= (cout[j] || 0))))
    stock.forEach((x, j) => { stock[j] = Math.max(0, x - (cout[j] || 0)); });
  const total = stock[0] + stock[1] + stock[2], min = convoiSeuils().min;
  const ships = Object.fromEntries(Object.entries(flotteLune(p, now)).filter(([k, n]) => n > 0 && SHIPS[k]));
  const valeur = Object.entries(ships).reduce((a, [k, n]) => a + n*(SHIP_COST[k] || []).reduce((x, y) => x + y, 0), 0);
  if(total + valeur < min) return null;
  const soute = s => Object.entries(s).reduce((a, [k, n]) => a + n*shipStats(k).cargoEff, 0);
  const vol = s => flight(p.coords, p.coords, s, 100);
  /* Rien sur la lune pour porter un stock qui vaut un convoi : les
     transporteurs de la planète montent le chercher. */
  if(total >= min && !LUNE_TRANSPORTEURS.some(k => ships[k] > 0)){
    const quai = aQuai(p, now), t = {};
    let porte = 0;
    for(const k of LUNE_TRANSPORTEURS){
      const cap = shipStats(k).cargoEff, n = cap > 0 ? Math.min(quai[k] || 0, Math.ceil(Math.max(0, total - porte)/cap)) : 0;
      if(n > 0){ t[k] = n; porte += n*cap; }
    }
    const fl = porte ? vol(t) : null;
    if(fl) return {monter:true, ships:t, res:[0, 0, 0], stock, reste:total, fuel:fl.fuel, secs:fl.secs, manqueDeut:false};
  }
  const fl = Object.keys(ships).length ? vol(ships) : null;
  if(!fl) return null;
  const res = chargeLune(stock, Math.max(0, Math.floor(soute(ships) - fl.fuel)), fl.fuel);
  return {monter:false, ships, res, stock, reste:Math.max(0, total - res[0] - res[1] - res[2] - fl.fuel), fuel:fl.fuel, secs:fl.secs, manqueDeut:(+st.d || 0) < fl.fuel};
}
