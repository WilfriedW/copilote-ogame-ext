/* ---------- les missions de découverte (ENH-394) ----------
   Où envoyer les prochaines découvertes. Le bouton Découverte de la Galaxie
   explore d'un coup toutes les positions libres du système affiché ; ce qui
   reste à choisir, c'est le système. Le plus proche d'une planète d'abord :
   le vol est plus court, l'emplacement de flotte revient plus vite.

   Deux sources disent ce qui est exploré :
   - la Galaxie elle-même, lue par la page quand le joueur l'ouvre : positions
     libres et fin d'attente de chacune (`S.decouvertes`), qui font foi ;
   - les missions de découverte (mission 18) vues dans les mouvements de
     flotte (`S.explored`), faute de mieux pour un système jamais ouvert. */
import { S } from '../core/etat.js';
import { parseC } from '../flotte/vaisseaux.js';
import { REGLES } from '../regles/fichier.js';
import { wrapSys } from '../univers/univers.js';

/** Ce que la planète avait au dernier relevé, toutes ressources confondues. */
const stockTotal = p => { const st = (p && p.stock) || {}; return (+st.m || 0) + (+st.c || 0) + (+st.d || 0); };

/** Systèmes gardés au plus : de quoi couvrir le voisinage de toutes les planètes. */
const DECOUVERTES_MAX = 300;

/**
 * Réglages des découvertes, lus dans rules.json (`decouverte`).
 * @returns {{rayon:number, joursSansLecture:number, heuresNon:number}} rayon :
 *   systèmes de part et d'autre d'une planète ; joursSansLecture : attente
 *   supposée d'une position vue explorée dans les mouvements, quand la Galaxie
 *   n'a pas été relue ; heuresNon : durée d'un « Non » sur un système.
 */
export function decouverteReglages(){
  const f = REGLES.decouverte && typeof REGLES.decouverte === 'object' ? REGLES.decouverte : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {rayon:Math.round(lit(f.rayon, 6, 0, 50)), joursSansLecture:lit(f.joursSansLecture, 7, 1, 30), heuresNon:lit(f.heuresNon, 24, 1, 24 * 30)};
}

/**
 * Fond dans l'état la lecture d'un système de la Galaxie. La plus récente
 * remplace l'ancienne : la Galaxie dit tout l'état du système à chaque fois.
 * @param {Object<string,{at:number, libres:number[], retours:Object}>} lus par système « g:s »
 */
export function decouvertesRecoit(lus){
  if(!lus || typeof lus !== 'object') return;
  const d = S.decouvertes && typeof S.decouvertes === 'object' ? S.decouvertes : {};
  for(const [sys, v] of Object.entries(lus)){
    if(!/^\d+:\d+$/.test(sys) || !v || !Array.isArray(v.libres)) continue;
    if(d[sys] && d[sys].at >= v.at) continue;
    d[sys] = {at:+v.at || 0, libres:v.libres.filter(p=>p>=1 && p<=15), retours:Object.assign({}, v.retours)};
  }
  /* Le voisinage de toutes les planètes tient largement en dessous : au-delà,
     ce sont des systèmes visités en passant, les plus vieux partent d'abord. */
  const k = Object.keys(d);
  if(k.length > DECOUVERTES_MAX) k.sort((a, b) => d[a].at - d[b].at).slice(0, k.length - DECOUVERTES_MAX).forEach(x => delete d[x]);
  S.decouvertes = d;
}

/**
 * Les positions d'un système qu'une découverte peut viser maintenant.
 * @param {string} sys « g:s »
 * @param {number} now instant, en ms
 * @returns {{n:number, lu:boolean, muet?:boolean, retour:number|null}} retour : la première fin
 *   d'attente à venir ; muet : Galaxie relue sans aucune case de découverte
 */
export function positionsLibres(sys, now){
  let lu = S.decouvertes && S.decouvertes[sys];
  const ex = S.explored || {};
  /* Un relevé sans aucune position libre ni attente vient d'une page qui ne
     montrait pas ses cases (ISS-557) : il ne dit rien. Le tenir pour « tout
     pris » bloquait le système jusqu'à la prochaine visite de sa Galaxie,
     que seule la carte fait faire : sur le voisinage entier, plus de carte. */
  const muet = !!lu && !(lu.libres || []).length && !Object.keys(lu.retours || {}).length;
  if(muet) lu = null;
  /* Une mission vue partir après la lecture compte aussi : le joueur a pu
     cliquer Découverte, puis quitter la Galaxie avant qu'elle se relise. */
  const partie = (q, depuis) => { const t = ex[`${sys}:${q}`]; return !!t && t > depuis; };
  let n = 0, retour = null;
  if(lu){
    for(let q=1; q<=15; q++){
      const fin = lu.retours && lu.retours[q];
      const libre = lu.libres.includes(q) || (fin && fin <= now);
      if(libre && !partie(q, lu.at)) n++;
      else if(fin && fin > now && (retour == null || fin < retour)) retour = fin;
    }
    return {n, lu:true, retour};
  }
  const attente = decouverteReglages().joursSansLecture * 864e5;
  for(let q=1; q<=15; q++) if(!partie(q, now - attente)) n++;
  return {n, lu:false, muet, retour:null};
}

/**
 * Les systèmes où envoyer des découvertes, du plus proche d'une planète au plus
 * loin ; à distance égale, celui qui a le plus de positions libres.
 * @param {number} [now] instant, en ms
 * @returns {{sys:string, left:number, dist:number, lu:boolean, muet:boolean, de:object}[]} de : la planète la plus proche
 */
export function decouverteSystemes(now = Date.now()){
  const {rayon} = decouverteReglages(), vus = new Map();
  for(const p of S.planets || []){
    const c = parseC(p && p.coords); if(!c) continue;
    for(let d=0; d<=rayon; d++) for(const sgn of d ? [-1, 1] : [1]){
      const sys = `${c[0]}:${wrapSys(c[1] + sgn*d)}`, deja = vus.get(sys);
      /* À distance égale, la planète la mieux pourvue : c'est elle qui paie
         les découvertes, et la plus démunie faisait échouer l'envoi. */
      if(!deja || deja.dist > d || (deja.dist === d && stockTotal(p) > stockTotal(deja.de))) vus.set(sys, {sys, dist:d, de:p});
    }
  }
  return [...vus.values()].map(x => { const l = positionsLibres(x.sys, now); return Object.assign(x, {left:l.n, lu:l.lu, muet:!!l.muet}); })
    .filter(x => x.left > 0)
    .sort((a, b) => a.dist - b.dist || b.left - a.left);
}
