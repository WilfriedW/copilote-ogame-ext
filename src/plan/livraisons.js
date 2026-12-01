/* ---------- les livraisons en route, et ce qu'elles viennent payer (ENH-311) ----------
   Un transport envoyé disparaissait de Maintenant au départ : vingt minutes de
   vol plus tard, le joueur avait oublié pour quoi il l'avait fait venir. Le
   plan, lui, le sait : la cargaison se pose dans la journée simulée à son
   heure d'arrivée, et le chantier qu'elle finance y apparaît. On relie donc
   chaque vol à moi qui porte une charge vers une de mes planètes au chantier
   que le plan y prévoit. Rien n'est envoyé ni cliqué : on lit, on rappelle. */
import { S } from '../core/etat.js';
import { mouvements } from '../flotte/vaisseaux.js';
import { prios } from './priorites.js';

/* Ce qui se lance sur une planète : la case que le rappel ouvrira. */
const CHANTIERS = new Set(['b', 'lf', 't', 'def', 'shipbuild', 'sats', 'ship']);
/* Le jeu donne l'arrivée à la seconde, le plan la recalcule : on tolère la
   minute que `whenAffordable` tolère déjà entre un convoi et la production. */
const MEME_HEURE = 60e3;

const indicePlanete = c => S.planets.findIndex(p => p && p.coords === c);
const memeHeure = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= MEME_HEURE;

/**
 * Le chantier que la cargaison `v` vient payer sur la planète d'indice `d`.
 * D'abord l'attente que ce convoi finance, nommément ; sinon le premier
 * chantier que le plan y lance après l'arrivée ; sinon la première attente de
 * la planète. Rien quand le plan n'y prévoit rien.
 * @returns {{a:object, at:number|null}|null} `at` : l'heure où le plan le lance
 */
function chantierPour(plan, v, d){
  const s0 = plan.sessions[0] || {acts:[], waits:[]};
  const attentes = (s0.waits || []).filter(w => w.p === d && CHANTIERS.has(w.kind));
  /* Un convoi peut rendre plusieurs attentes finançables : celle que le
     joueur a posée en priorité est la raison du voyage, puis un bâtiment,
     une case ou une recherche avant un vaisseau. */
  const pid = (S.planets[d] || {}).id, pr = prios();
  const rang = w => pr.some(e => e.kind === w.kind && e.k === w.k && (e.kind === 't' || e.pid === pid)) ? 0 : ['b', 'lf', 't'].includes(w.kind) ? 1 : 2;
  const financee = attentes.filter(w => w.fin && w.fin.statut === 'convoi' && w.fin.convoi && w.fin.convoi.mv
    && (w.fin.convoi.mv.origine || {}).coords === v.origine.coords && memeHeure(w.fin.convoi.at, v.arrivee))
    .sort((x, y) => rang(x) - rang(y))[0];
  if(financee) return {a: financee, at: financee.fin.at};
  for(const x of plan.sessions){
    if(x.T < v.arrivee - MEME_HEURE) continue;
    const a = (x.acts || []).find(y => y.p === d && CHANTIERS.has(y.kind));
    if(a) return {a, at: x.T};
  }
  const w = attentes.slice().sort((x, y) => (isFinite(x.eta) ? x.eta : Infinity) - (isFinite(y.eta) ? y.eta : Infinity))[0];
  return w ? {a: w, at: w.fin && isFinite(w.fin.at) ? w.fin.at : null} : null;
}

/**
 * Les livraisons à moi encore en vol : Transporter ou Stationner, d'une de mes
 * planètes vers une autre, avec une charge. Les envois préparés puis vus
 * partir en font partie (ISS-161) : `mouvements` les porte.
 * @param {object} plan simulateDay()
 * @param {number} [now]
 * @returns {Array<{v:object, p:number, de:object, cargo:number[], arrivee:number, chantier:object|null, at:number|null}>}
 *   triées par heure d'arrivée ; `p` est l'indice de la planète qui reçoit
 */
export function livraisonsEnRoute(plan, now){
  now = now || Date.now();
  const out = [];
  for(const v of mouvements()){
    if(v.sens !== 'aller' || v.hostile || v.camp !== 'own' || ![3, 4].includes(v.mission)) continue;
    if(!(v.arrivee > now) || !v.cargaison || !v.cargaison.some(x => x > 0)) continue;
    const d = indicePlanete(v.cible.coords), o = indicePlanete(v.origine.coords);
    if(d < 0 || o < 0) continue;
    const c = plan && plan.sessions ? chantierPour(plan, v, d) : null;
    out.push({v, p: d, de: S.planets[o], cargo: v.cargaison.slice(0, 3), arrivee: v.arrivee, chantier: c ? c.a : null, at: c ? c.at : null});
  }
  return out;
}
