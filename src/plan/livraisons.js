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
import { DEF } from '../defense/defense.js';
import { planetRef } from '../core/format.js';
import { B } from '../core/formules.js';

/* Ce qui se lance sur une planète : la case que le rappel ouvrira. */
const CHANTIERS = new Set(['b', 'lf', 't', 'def', 'shipbuild', 'sats', 'ship']);
/* Le jeu donne l'arrivée à la seconde, le plan la recalcule : on tolère la
   minute que `whenAffordable` tolère déjà entre un convoi et la production. */
const MEME_HEURE = 60e3;

const indicePlanete = c => S.planets.findIndex(p => p && p.coords === c);
const memeHeure = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= MEME_HEURE;

/**
 * Le chantier que la cargaison `v` vient payer sur la planète d'indice `d`.
 * D'abord le bâtiment que le joueur s'y est posé en priorité ; puis
 * l'attente que ce convoi finance, nommément ; sinon le premier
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
  /* Un vol envoyé à la main ne dit pas ce qu'il vient payer. Le bâtiment
     que le joueur s'est posé en priorité sur cette planète en est la raison,
     plus sûrement que le premier chantier du plan : Wilfried faisait venir
     le métal d'une Usine de nanites 2, la carte annonçait autre chose
     (2026-12-08). */
  const voulu = pr.find(e => e.kind === 'b' && e.pid === pid && B[e.k]);
  if(voulu){
    const p = S.planets[d], lvl = (p.b[voulu.k] || 0) + 1;
    const a = {kind:'b', k:voulu.k, lvl, p:d, what:`${B[voulu.k].n} ${lvl}`, q:`Bâtiment · ${planetRef(p)}`};
    const x = plan.sessions.find(y => y.T >= v.arrivee - MEME_HEURE && (y.acts || []).some(z => z.p === d && z.kind === 'b' && z.k === voulu.k));
    return {a, at: x ? x.T : null};
  }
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

/* ---------- ce que la page Flotte dit d'une livraison (ENH-311) ----------
   Un lot de défense livré depuis la page Défense n'est pas dans le plan du
   jour : sans le savoir, la carte nommait le premier bâtiment venu de la
   planète (constaté par Wilfried le 2026-12-01 : « Centrale solaire » pour
   20 canons plasma). Le lien de livraison porte donc le lot (`cplot`), et la
   page Flotte le dépose ici. Gardé un jour : au-delà, aucun vol ne vole encore. */
const LIV_POUR_MS = 24 * 3600e3, LIV_POUR_MAX = 20;
/**
 * Accueille les lots que la page Flotte annonce.
 * @param {Array<{gid:string, tech:number, n:number, at:number}>} l
 */
export function livPourRecoit(l, now){
  now = now || Date.now();
  const bons = (Array.isArray(l) ? l : []).filter(e => e && /^\d+$/.test(String(e.gid)) && OG_DEF[e.tech] && +e.n > 0 && Number.isFinite(+e.at))
    .map(e => ({gid:String(e.gid), tech:+e.tech, n:Math.floor(+e.n), at:+e.at}));
  S.livPour = (Array.isArray(S.livPour) ? S.livPour : []).concat(bons)
    .filter(e => now - e.at < LIV_POUR_MS).slice(-LIV_POUR_MAX);
}
/* Le dernier lot demandé pour cette planète (ou sa lune) avant l'arrivée du vol. */
function lotPour(d, v){
  const p = S.planets[d], gids = [p.gid, p.lune && p.lune.gid].filter(Boolean).map(String);
  const e = (Array.isArray(S.livPour) ? S.livPour : []).filter(x => gids.includes(x.gid) && x.at <= v.arrivee && v.arrivee - x.at < LIV_POUR_MS)
    .sort((a, b) => b.at - a.at)[0];
  const k = e && OG_DEF[e.tech];
  if(!k || !DEF[k]) return null;
  return {kind:'def', k, n:e.n, ships:{[k]:e.n}, p:d, what:`${e.n} ${e.n > 1 ? DEF[k].p : DEF[k].o}`, q:`Défense · ${planetRef(p)}`};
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
    // ce que la livraison a dit payer l'emporte sur ce que le plan devine
    const lot = lotPour(d, v);
    const c = lot ? {a: lot, at: null} : plan && plan.sessions ? chantierPour(plan, v, d) : null;
    out.push({v, p: d, de: S.planets[o], cargo: v.cargaison.slice(0, 3), arrivee: v.arrivee, chantier: c ? c.a : null, at: c ? c.at : null});
  }
  return out;
}

/**
 * ENH-686 : les flottes à moi qui changent de planète sans rien porter. Un soir
 * de rééquilibrage, neuf vols passaient d'une planète à l'autre et la liste
 * du jeu n'en montrait aucun : Wilfried a cru l'affichage cassé. Elles ne
 * paient aucun chantier, d'où cette liste à part de `livraisonsEnRoute`. Un
 * vol entre une planète et sa lune ne relie rien dans la liste du jeu.
 * @param {number} [now]
 * @returns {Array<{p:number, de:object, ships:object, arrivee:number}>} triées par heure d'arrivée
 */
export function flottesEnRoute(now){
  now = now || Date.now();
  const out = [];
  for(const v of mouvements()){
    if(v.sens !== 'aller' || v.hostile || v.camp !== 'own' || ![3, 4].includes(v.mission)) continue;
    if(!(v.arrivee > now) || (v.cargaison && v.cargaison.some(x => x > 0))) continue;
    const d = indicePlanete(v.cible.coords), o = indicePlanete(v.origine.coords);
    if(d < 0 || o < 0 || d === o) continue;
    out.push({p: d, de: S.planets[o], ships: v.vaisseaux, arrivee: v.arrivee});
  }
  return out;
}
