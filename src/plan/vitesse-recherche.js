/* ---------- la vitesse de recherche (ENH-614) ----------
   Ce qui raccourcit les recherches : un niveau de Réseau de recherche
   intergalactique et le labo neuf qu'il relie, ou un niveau de plus sur un labo
   déjà relié. Choix de Wilfried (2026-12-17) : la phase conseillée suit le coût
   par point de labo. Un niveau de labo ne passe devant l'IRN que s'il coûte
   moins cher par point que « IRN + labo neuf ». C'est un conseil : rien ici
   n'écrit l'état, les priorités ni le plan. */
import { S } from '../core/etat.js';
import { B, T, levelCost } from '../core/formules.js';
import { labPlanet, researchTime } from '../economie/centre.js';
import { nextResearch, casesLibres } from './journee.js';
import { prios } from './priorites.js';

/**
 * La somme effective des labos, sans lire l'état : le labo du centre plus les
 * N meilleurs des autres planètes (N = niveau du Réseau), parmi ceux qui ont
 * au moins le labo requis. Même règle que `labEffectif`, rejouée sur des
 * niveaux supposés.
 * @param {Array<[string, number]>} labs [id de planète, niveau de labo]
 * @param {string} centreId planète d'où part la recherche
 * @param {number} irn niveau du Réseau
 * @param {number} requis labo requis par la recherche visée
 * @returns {number}
 */
export function sommeLabos(labs, centreId, irn, requis){
  const mien = (labs.find(([id]) => id === centreId) || [0, 0])[1] || 0;
  const n = Math.max(0, Math.trunc(+irn) || 0);
  if(!n) return mien;
  const min = Math.max(0, +requis || 0);
  const autres = labs.filter(([id, l]) => id !== centreId && l >= min).map(([, l]) => l).sort((a, b) => b - a);
  return mien + autres.slice(0, n).reduce((a, b) => a + b, 0);
}

/**
 * La recherche dont on chiffre la durée : la priorité du joueur, sinon la
 * feuille de route. Jamais celle qui tourne (ISS-674) : aucun labo ne monte
 * pendant une recherche, le gain annoncé dessus serait impossible.
 */
export function rechercheVisee(){
  const tourne = x => (S.timers || []).some(t => t && t.kind === 't' && !t.done && t.end > Date.now() && t.k === x.k && x.lvl <= (S.tech[x.k] || 0) + 1);
  const p = prios().find(x => x.kind === 't' && T[x.k] && !tourne(x));
  if(p) return {k:p.k, lvl:p.lvl};
  const r = nextResearch().list.find(x => !tourne(x));
  return r && T[r.k] ? {k:r.k, lvl:r.lvl} : null;
}

/* Le coût en métal, au ratio d'échange du joueur : c'est ce qui permet de
   comparer un labo (surtout du cristal) et l'IRN (cristal et deutérium). */
const vitEnMetal = c => {
  const r = S.settings.ratio || [3, 2, 1];
  return c[0] + c[1] * r[0] / r[1] + c[2] * r[0] / r[2];
};
const vitAjoute = (a, b) => a.map((x, j) => x + b[j]);
function vitCoutLabo(de, a){
  let c = [0, 0, 0];
  for(let l = de + 1; l <= a; l++) c = vitAjoute(c, levelCost(B.lab, l));
  return c;
}
const vitAvec = (labs, id, l) => labs.map(([x, v]) => [x, x === id ? l : v]);

/* Les options depuis des niveaux supposés : +1 sur chaque labo, et l'IRN
   suivante vitAvec le labo qu'elle relie. Une option qui ne fait rien gagner
   n'existe pas : un labo hors du Réseau ne sert qu'à débloquer. */
function vitOptionsDe(labs, cid, irn, requis, neuf){
  const base = sommeLabos(labs, cid, irn, requis), out = [];
  for(const [id, l] of labs){
    const apres = vitAvec(labs, id, l + 1), points = sommeLabos(apres, cid, irn, requis) - base;
    if(!(points > 0)) continue;
    const cout = levelCost(B.lab, l + 1), eq = vitEnMetal(cout);
    out.push({kind:'lab', pid:id, de:l, a:l + 1, cout, eq, points, parPoint:eq / points});
  }
  const req = T.irn.req || {}, centre = (labs.find(([id]) => id === cid) || [0, 0])[1];
  const techOk = Object.entries(req.t || {}).every(([k, v]) => (S.tech[k] || 0) >= v);
  if(centre >= (req.lab || 0) && techOk){
    const n1 = irn + 1, cIrn = levelCost(T.irn, n1), vise = Math.max(neuf, requis);
    let best = null;
    for(const [id, l] of labs){
      if(id === cid) continue;
      const q = (S.planets || []).find(x => x.id === id), libres = q ? casesLibres(q) : null;
      if(l === 0 && libres != null && libres < 1) continue;
      const a = Math.max(l, vise), apres = vitAvec(labs, id, a);
      const points = sommeLabos(apres, cid, n1, requis) - base;
      if(!(points > 0)) continue;
      const cout = vitAjoute(cIrn, vitCoutLabo(l, a)), eq = vitEnMetal(cout);
      const o = {kind:'irn', lvl:n1, labo:a > l ? {pid:id, de:l, a} : null, cout, eq, points, parPoint:eq / points, libres:libres == null ? -1 : libres};
      if(!best || o.parPoint < best.parPoint || o.parPoint === best.parPoint && o.libres > best.libres) best = o;
    }
    if(!best){
      const points = sommeLabos(labs, cid, n1, requis) - base;
      if(points > 0) best = {kind:'irn', lvl:n1, labo:null, cout:cIrn, eq:vitEnMetal(cIrn), points, parPoint:vitEnMetal(cIrn) / points};
    }
    if(best) out.push(best);
  }
  return {base, out};
}

function vitEtatLabos(){
  const c = labPlanet(), v = rechercheVisee();
  return {cid:c ? c.id : null, labs:(S.planets || []).map(p => [p.id, p.b.lab || 0]), irn:Math.max(0, Math.trunc(+S.tech.irn) || 0),
    requis:v ? ((T[v.k].req || {}).lab || 0) : 0, v};
}

/**
 * Les options sur l'empire tel qu'il est, vitAvec leur coût par point de labo.
 * @param {number} [neuf] niveau du labo neuf que l'IRN relie
 * @returns {object[]}
 */
export function optionsVitesse(neuf = 10){
  const e = vitEtatLabos();
  return e.cid ? vitOptionsDe(e.labs, e.cid, e.irn, e.requis, neuf).out : [];
}

/**
 * La phase conseillée : les niveaux de labo moins chers par point que l'IRN,
 * du moins cher au plus cher, chacun recalculé après sa montée, puis l'IRN et
 * le labo neuf qu'elle relie. null sans IRN possible.
 * @param {number} [neuf] niveau du labo neuf que l'IRN relie
 * @returns {{pas:object[], avant:number, apres:number, gain:number, cout:number[], v:object|null, dureeAvant:number, dureeApres:number}|null}
 */
export function phaseVitesse(neuf = 10){
  const e = vitEtatLabos(); if(!e.cid) return null;
  let labs = e.labs;
  const pas = [], avant = sommeLabos(labs, e.cid, e.irn, e.requis);
  for(let garde = 0; garde < 500; garde++){
    const {out} = vitOptionsDe(labs, e.cid, e.irn, e.requis, neuf);
    const irn = out.find(o => o.kind === 'irn');
    if(!irn) return null;
    const lab = out.filter(o => o.kind === 'lab').sort((a, b) => a.parPoint - b.parPoint)[0];
    if(lab && lab.parPoint < irn.parPoint){ pas.push(lab); labs = vitAvec(labs, lab.pid, lab.a); continue; }
    if(irn.labo){
      pas.push(Object.assign({kind:'lab', cout:vitCoutLabo(irn.labo.de, irn.labo.a)}, irn.labo));
      labs = vitAvec(labs, irn.labo.pid, irn.labo.a);
    }
    pas.push({kind:'irn', lvl:irn.lvl, cout:levelCost(T.irn, irn.lvl)});
    break;
  }
  if(!pas.length || pas[pas.length - 1].kind !== 'irn') return null;
  const apres = sommeLabos(labs, e.cid, e.irn + 1, e.requis);
  const cout = pas.reduce((c, x) => vitAjoute(c, x.cout), [0, 0, 0]);
  const dureeAvant = e.v ? researchTime(e.v.k, e.v.lvl) : 0;
  return {pas, avant, apres, gain:1 - (1 + avant) / (1 + apres), cout, v:e.v,
    dureeAvant, dureeApres:dureeAvant * (1 + avant) / (1 + apres)};
}
