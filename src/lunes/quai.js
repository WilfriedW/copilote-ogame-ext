/* ---------- le quai de jour sur la lune (ENH-636) ----------
   En option depuis ENH-680 (`luneAbrite`), coupé par défaut.
   Une planète vue par une phalange ennemie expose chaque départ et chaque
   retour de sa flotte : un attaquant cale sa frappe sur l'arrivée. Posée sur
   la lune, la flotte ne se voit plus. Le plan validé par Wilfried
   (docs/superpowers/plans/2026-12-20-lune-port-d-attache.md) garde sur la
   planète ce qui doit en partir : le kit d'expédition et les grands
   transporteurs en réserve (convois, mise à l'abri du soir). Un transport
   chargé part forcément de la planète : le jeu charge là où la flotte décolle. */
import { aQuai, SHIPS, shipStats, flight } from '../flotte/vaisseaux.js';
import { SHIP_COST } from '../flotte/coques.js';
import { convoiSeuils, regleParam } from '../regles/moteur.js';
import { luneAbrite, LUNE_TRANSPORTEURS } from './vider.js';
import { kitsReserves, expoRes } from '../flotte/expeditions.js';
import { planeteVue } from '../securite/phalanges.js';

/**
 * Ce que la planète peut garer sur sa lune, ou null quand rien ne change :
 * pas de lune, aucune phalange ennemie ne la voit, ou rien à garer.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @param {object} [garde] vaisseaux qui doivent rester en plus (transports prévus)
 * @returns {{ships:object, vue:object}|null}
 */
export function quaiAGarer(p, now, garde){
  if(!p || !p.lune || !luneAbrite()) return null;
  const vue = planeteVue(p);
  if(!vue.vue) return null;
  const reste = Object.assign({}, kitsReserves(now).get(p.id) || {});
  reste.lc = (reste.lc || 0) + expoRes(p);
  for(const [k, n] of Object.entries(garde || {})) reste[k] = (reste[k] || 0) + n;
  const quai = aQuai(p, now);
  /* Un vaisseau bien plus lent que les transporteurs est le ralentisseur de
     la planète : c'est lui qui cale la mise à l'abri du soir sur le réveil
     (ENH-617). Wilfried y garde un recycleur exprès ; la carte du 21/12 le
     montait sur la lune. Un exemplaire suffit, comme pour un prêteur. */
  const vit = k => shipStats(k).speedEff;
  const transp = Object.keys(quai).filter(k => quai[k] > 0 && SHIPS[k] && SHIPS[k].transporter);
  if(transp.length){
    const borne = Math.min(...transp.map(vit)) * regleParam('LUNE_QUAI', 'ralentisseurRatio', .5);
    const lent = Object.keys(quai).filter(k => quai[k] > 0 && SHIPS[k] && k !== 'pr' && vit(k) <= borne)
      .sort((a, b) => vit(a) - vit(b))[0];
    if(lent) reste[lent] = (reste[lent] || 0) + 1;
  }
  const ships = {};
  for(const [k, n] of Object.entries(quai)){
    const g = n - (reste[k] || 0);
    if(g > 0) ships[k] = g;
  }
  /* ISS-441 : un vol ne part que pour ce qui vaut un convoi. Un garage de
     deux vaisseaux prenait une carte « Important » et un emplacement pour
     rien qu'un attaquant viendrait chercher. */
  const valeur = Object.entries(ships).reduce((a, [k, n]) => a + n*(SHIP_COST[k] || []).reduce((x, y) => x + y, 0), 0);
  if(valeur < convoiSeuils().min) return null;
  return {ships, vue};
}

/**
 * Le prochain retour de ma flotte qui se pose sur la planète (pas sur sa
 * lune), quand une phalange la voit : c'est l'heure qu'un attaquant guette.
 * @returns {{at:number, ships:object, mission:number}|null}
 */
export function retourVu(p, now, moves){
  if(!p || !p.coords || !planeteVue(p).vue) return null;
  const r = (moves || []).filter(m => m && m.ret && !m.hostile && (m.camp || 'own') === 'own'
      && m.origin === p.coords && !m.originLune && +m.arrival * 1000 > now)
    .sort((a, b) => a.arrival - b.arrival)[0];
  return r ? {at: +r.arrival * 1000, ships: r.ships || {}, mission: +r.mission} : null;
}

/**
 * Ce que la lune peut rendre à sa planète (demande de Wilfried, 2026-12-21) :
 * 20 M de métal dormaient sur une lune, butin d'expéditions revenues sur
 * elle, sans qu'aucune carte ne les déplace. Une lune ne produit rien et ne
 * bâtit que ses installations : son stock ne travaille qu'une fois sur la
 * planète, où les convois du plan le prennent ensuite.
 * Le métal et le cristal seulement : le deutérium de la lune est le
 * carburant de ses expéditions (ENH-660), qu'on vient d'y monter.
 * Les transporteurs de la lune portent le stock, les grands d'abord, sans un
 * de trop. Sans transporteur sur la lune, ceux de la planète y montent.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {{depuisLune:boolean, ships:object, res:number[]|null, soute:number, reste:number, fuel:number, secs:number}|null}
 */
export function stockARapatrier(p, now){
  const L = p && p.lune, st = L && L.stock;
  if(!st || !p.coords) return null;
  const res = [Math.max(0, Math.floor(+st.m || 0)), Math.max(0, Math.floor(+st.c || 0)), 0];
  const total = res[0] + res[1];
  /* Le plancher des convois (ISS-137) : en dessous, le vol coûte un clic et
     un emplacement pour presque rien. */
  if(total < convoiSeuils().min) return null;
  const choisir = dispo => {
    const ships = {}; let soute = 0;
    for(const k of LUNE_TRANSPORTEURS){
      const cap = shipStats(k).cargoEff, n = Math.min(Math.max(0, +dispo[k] || 0), Math.ceil(Math.max(0, total - soute) / cap));
      if(n > 0 && cap > 0){ ships[k] = n; soute += n*cap; }
    }
    return {ships, soute};
  };
  const surLune = choisir(L.ships || {});
  const depuisLune = surLune.soute > 0;
  const x = depuisLune ? surLune : choisir(aQuai(p, now));
  if(!x.soute) return null;
  const fl = flight(p.coords, p.coords, x.ships, 100);
  if(!fl) return null;
  if(!depuisLune) return {depuisLune, ships:x.ships, res:null, soute:x.soute, reste:total, fuel:fl.fuel, secs:fl.secs};
  /* Ce qui ne tient pas dans la soute attend le vol suivant : le métal
     d'abord, il est presque tout le butin. */
  const charge = [Math.min(res[0], x.soute), 0, 0];
  charge[1] = Math.min(res[1], x.soute - charge[0]);
  return {depuisLune, ships:x.ships, res:charge, soute:x.soute, reste:total - charge[0] - charge[1], fuel:fl.fuel, secs:fl.secs};
}
