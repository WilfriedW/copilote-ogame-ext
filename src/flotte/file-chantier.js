/* ---------- la file du chantier, comptée sans relire la page ----------
   Le minuteur du chantier dit ce qui se construit, jamais combien. L'encadré
   « Chantier spatial » de la Vue d'ensemble, du Chantier et de la Défense le
   dit, lui : la pièce en cours, ce qu'il en reste, les lots suivants et le
   temps total (ISS-246). Lu une fois, il suffit pour savoir ce qui sort du
   chantier ensuite : le copilote compte au lieu de demander une relecture.

   Deux comptes par planète, `p.chantierCompte.ships` et `.defs` : ce qui est
   sorti depuis la dernière lecture du sol (`g`, heure de la page Flotte,
   Chantier ou Défense), arrêté à l'heure `a`. Une lecture de l'encadré
   prolonge le compte ; une lecture du sol le remet à zéro. `ok` tombe dès
   qu'un trou empêche de compter : un lot au nom inconnu, des satellites (ils
   vivent dans `p.sats`), ou un sol lu avant un encadré qu'aucune lecture
   précédente ne reliait. Le chantier redevient alors « à recompter », comme
   avant. */
import { shipTime } from './coques.js';

/* L'encadré écrit au mieux à la seconde : une lecture du sol et une lecture
   de l'encadré dans la même page tombent à la même heure, à cette marge près. */
const MEME_PAGE_MS = 60e3;

/**
 * Ce que désigne un identifiant du jeu dans la file.
 * @param {number|null} id
 * @returns {{cat:'ships'|'defs'|'missiles', k:string}|null} null : le copilote ne sait pas le compter
 */
function piece(id){
  if(id == null) return null;
  if(typeof OG_SHIPS !== 'undefined' && OG_SHIPS[id]) return {cat:'ships', k:OG_SHIPS[id]};
  if(typeof OG_DEF !== 'undefined' && OG_DEF[id]) return {cat:'defs', k:OG_DEF[id]};
  if(typeof OG_MISSILES !== 'undefined' && OG_MISSILES[id]) return {cat:'missiles', k:OG_MISSILES[id]};
  return null;
}

/**
 * Le calendrier de la file : pour chaque lot, sa pièce, son nombre, l'heure
 * de sa première unité et la durée de chacune.
 * La durée vient de la formule du chantier, recalée sur le temps total que le
 * jeu affiche : les bonus (classe, formes de vie, objets) sont dedans sans
 * qu'on ait à les connaître.
 * @param {object} p planète (niveaux du chantier et des nanites)
 * @param {object} fc lecture de l'encadré : {at, lots, uniteFin, fileFin}
 * @returns {{lots:object[], compte:boolean}} `compte` faux si un lot ne se compte pas
 */
export function calendrier(p, fc){
  const lots = (fc && fc.lots) || [];
  if(!lots.length || !fc.uniteFin) return {lots:[], compte:true};
  const pieces = lots.map(l => piece(l.id));
  const compte = pieces.every(Boolean);
  const brut = lots.map((l, i) => pieces[i] ? shipTime(pieces[i].k, 1, p) : 0);
  const reste = brut[0] * Math.max(0, lots[0].n - 1) + brut.slice(1).reduce((a, b, i) => a + b * lots[i + 1].n, 0);
  let f = 1;
  if(compte && fc.fileFin && reste > 0){
    const lu = (fc.fileFin - fc.uniteFin) / 1000;
    if(lu > 0) f = Math.min(20, Math.max(0.05, lu / reste));
  }
  let t = fc.uniteFin;
  const out = lots.map((l, i) => {
    const u = brut[i] * f * 1000;
    /* La première unité du lot en cours sort à `uniteFin` ; celle d'un lot
       suivant, une durée après la fin du précédent. */
    const premiere = i === 0 ? t : t + u;
    const lot = {id:l.id, piece:pieces[i], n:l.n, premiere, u, fin: premiere + u * Math.max(0, l.n - 1)};
    t = lot.fin;
    return lot;
  });
  return {lots:out, compte};
}

/**
 * Les unités sorties de la file entre deux instants, par pièce.
 * @param {object} p planète
 * @param {object} fc lecture de l'encadré
 * @param {number} t1 ms
 * @param {number} t2 ms
 * @param {'ships'|'defs'|'missiles'} cat
 * @returns {Object<string,number>}
 */
export function sortisEntre(p, fc, t1, t2, cat){
  const out = {};
  if(!fc || t2 <= t1) return out;
  const sortis = (lot, t) => t < lot.premiere ? 0 : Math.min(lot.n, 1 + Math.floor((t - lot.premiere) / Math.max(1, lot.u)));
  for(const lot of calendrier(p, fc).lots){
    if(!lot.piece || lot.piece.cat !== cat) continue;
    const n = sortis(lot, t2) - sortis(lot, Math.max(t1, fc.at || 0));
    if(n > 0) out[lot.piece.k] = (out[lot.piece.k] || 0) + n;
  }
  return out;
}

/**
 * Ce qui reste à sortir de la file à cet instant, par pièce.
 * @param {object} p planète
 * @param {'ships'|'defs'|'missiles'} cat
 * @param {number} [now]
 * @returns {Object<string,number>|null} null si la file n'a jamais été lue
 */
export function enFileLue(p, cat, now = Date.now()){
  const fc = p && p.fileChantier;
  if(!fc) return null;
  const out = {};
  for(const lot of calendrier(p, fc).lots){
    if(!lot.piece || lot.piece.cat !== cat) continue;
    const fait = now < lot.premiere ? 0 : Math.min(lot.n, 1 + Math.floor((now - lot.premiere) / Math.max(1, lot.u)));
    if(lot.n - fait > 0) out[lot.piece.k] = (out[lot.piece.k] || 0) + lot.n - fait;
  }
  return out;
}

const ajoute = (a, b) => { for(const [k, n] of Object.entries(b)) a[k] = (a[k] || 0) + n; return a; };

/**
 * Tient les deux comptes à jour après un relevé du jeu. Appelée par
 * `applyGame` pour chaque planète, après le sol, avec la lecture d'encadré
 * que le service a gardée. Ne fait rien si rien n'a changé : `applyGame`
 * repasse tout l'état à chaque page.
 * @param {object} p planète du panneau
 * @param {object|null} fc dernière lecture de l'encadré, `{at, lots, uniteFin, fileFin}`
 */
export function suisLaFile(p, fc){
  const cc = p.chantierCompte = p.chantierCompte || {};
  /* Le sol relu remet le compte à zéro : ce qu'il montre contient tout ce
     qui est sorti avant lui. */
  for(const [cat, g] of [['ships', p.shipsAt || 0], ['defs', p.defsAt || 0], ['missiles', p.missilesAt || 0]]){
    if(!cc[cat] || cc[cat].g !== g) cc[cat] = {g, a:g, n:{}, ok:true};
  }
  if(!fc || !fc.at) return;
  const prev = p.fileChantier;
  if(prev && prev.at === fc.at) return;
  const compte = calendrier(p, fc).compte;
  for(const cat of ['ships', 'defs', 'missiles']){
    const c = cc[cat];
    if(c.a < fc.at - MEME_PAGE_MS){
      /* Le sol date d'avant cette lecture : ce qui est sorti entre les deux
         ne se sait que par la lecture précédente. */
      if(prev && c.ok && calendrier(p, prev).compte) ajoute(c.n, sortisEntre(p, prev, c.a, fc.at, cat));
      else c.ok = false;
      c.a = fc.at;
    }
    if(!compte) c.ok = false;
  }
  p.fileChantier = {at:fc.at, lots:(fc.lots || []).map(l => ({id:l.id, nom:l.nom, n:l.n})), uniteFin:fc.uniteFin || 0, fileFin:fc.fileFin || 0};
}

/**
 * Ce qui est sorti du chantier depuis la dernière lecture du sol, à cet instant.
 * @param {object} p planète
 * @param {'ships'|'defs'|'missiles'} cat
 * @param {number} [now]
 * @returns {Object<string,number>|null} null : on ne sait pas compter (le chantier est à relire)
 */
export function sortisDepuisSol(p, cat, now = Date.now()){
  const c = p && p.chantierCompte && p.chantierCompte[cat];
  const fc = p && p.fileChantier;
  if(!c || !fc || !c.ok) return null;
  return ajoute(Object.assign({}, c.n), sortisEntre(p, fc, Math.max(c.a, fc.at), now, cat));
}
/**
 * Un lot lancé depuis une carte (« Lancé ») est-il déjà dans la file lue ?
 * L'encadré lu après son lancement le contient : le compter aussi le doublerait.
 * @param {object} p planète
 * @param {object} t minuteur manuel
 * @returns {boolean}
 */
export function dansFileLue(p, t){
  const fc = p && p.fileChantier;
  return !!(fc && fc.at && (t.at || 0) <= fc.at);
}
