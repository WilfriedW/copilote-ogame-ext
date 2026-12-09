/* ---------- le chemin d'une cible (ENH-444) ----------
   Le plan simulé sait déjà, connexion après connexion, ce qui part pour une
   cible : le hangar qui logera son coût, le convoi qui l'approvisionne, son
   lancement, sa fin. Aucune vue ne le montrait au-delà de la connexion en
   cours. Ce module le relit dans un plan (celui de `simulePrevision`, poussé
   sur plusieurs jours) et rend, pour chaque cible, ses étapes datées.
   Fonctions pures : le plan, les cibles et les planètes arrivent en
   arguments, rien ici ne lit l'état. */

import { B, T } from '../core/formules.js';

/** Les étapes d'un chemin, dans l'ordre où elles se lisent. */
export const ETAPES = {prealable:'Préalable', convoi:'Convoi', lancer:'Lancer', cible:'Cible', hors:'Hors chemin'};

/** Les bâtiments et recherches qu'un bâtiment ou une recherche demande, prérequis des prérequis compris. */
function prerequis(kind, k, vus = new Set()){
  const d = kind === 't' ? T[k] : B[k];
  if(!d || !d.req) return vus;
  const r = d.req;
  if(r.lab && !vus.has('b:lab')){ vus.add('b:lab'); }
  for(const [rk] of Object.entries(r.b || {})) if(!vus.has('b:'+rk)){ vus.add('b:'+rk); prerequis('b', rk, vus); }
  for(const [rk] of Object.entries(r.t || {})) if(!vus.has('t:'+rk)){ vus.add('t:'+rk); prerequis('t', rk, vus); }
  return vus;
}

/** La clé des objectifs que le plan ouvre pour cette cible : celle que portent ses cartes (`pour`). */
function clePrefixe(c){
  if(c.kind === 't') return `t:${c.k}`;
  if(c.kind === 'lf') return `prio:lf:${c.pid}:${c.k}:`;
  return `prio:${c.pid}:`;
}
const sert = (a, pre) => Array.isArray(a.pour) && a.pour.some(x => String(x).startsWith(pre));

/**
 * Le chemin de chaque cible dans un plan simulé.
 * @param {{now:number, sessions:object[], busy:object[]}} plan
 * @param {{kind:'b'|'t'|'lf', pid:string, k:string|number, lvl:number}[]} cibles
 *   les priorités du joueur (`prios()` puis `priosLf()`) ; une recherche porte
 *   le pid de la planète du labo
 * @param {{id:string, coords:string}[]} planetes dans l'ordre des index du plan
 * @returns {{kind:string, pid:string, k:string|number, lvl:number, p:number,
 *   etapes:{type:string, at:number, fin:number|null, p:number, quoi:string, res?:number[], de?:number, etat:string}[],
 *   fin:number|null}[]} `fin` null : la cible n'est pas atteinte dans l'horizon
 */
export function cheminDe(plan, cibles, planetes){
  const now = plan.now;
  return (cibles || []).map(c => {
    const p = planetes.findIndex(x => x.id === c.pid);
    const coords = p >= 0 ? planetes[p].coords : null;
    const pre = clePrefixe(c), req = prerequis(c.kind === 'lf' ? 'x' : c.kind, c.k);
    const etapes = [];
    let fin = null;
    const estCible = a => c.kind === 'lf' ? a.kind === 'lf' && a.p === p && String(a.id) === String(c.k)
      : a.kind === c.kind && a.k === c.k && (c.kind === 't' || a.p === p);
    /* Ce qui tourne déjà : la cible elle-même, ou ce qui tient sa file. */
    for(const b of plan.busy || []){
      if(!(b.end > now)) continue;
      const lvl = c.kind !== 'lf' ? +(String(b.nom || b.what || '').match(/(\d+)\s*$/) || [])[1] : NaN;
      if(c.kind === 'b' && b.kind === 'b' && b.p === p && b.k === c.k){
        etapes.push({type:'lancer', at:now, fin:b.end, p, quoi:b.nom || b.what, etat:'en cours'});
        if(!(lvl < c.lvl)){ fin = b.end; etapes.push({type:'cible', at:b.end, fin:b.end, p, quoi:b.nom || b.what, etat:'prévue'}); }
      }else if(c.kind === 't' && b.kind === 't' && b.k === c.k){
        etapes.push({type:'lancer', at:now, fin:b.end, p, quoi:b.what, etat:'en cours'});
        if(!(lvl < c.lvl)){ fin = b.end; etapes.push({type:'cible', at:b.end, fin:b.end, p, quoi:b.what, etat:'prévue'}); }
      }else if(c.kind === 't' && b.kind === 't'){
        etapes.push({type:'prealable', at:now, fin:b.end, p, quoi:`${b.what} (labo occupé)`, etat:'en cours'});
      }else if(c.kind === 'b' && b.kind === 'b' && b.p === p){
        etapes.push({type:req.has('b:'+b.k) ? 'prealable' : 'hors', at:now, fin:b.end, p, quoi:b.nom || b.what, etat:'en cours'});
      }
    }
    if(fin === null) for(const s of plan.sessions || []){
      for(const a of s.acts || []){
        if(estCible(a)){
          etapes.push({type:'lancer', at:s.T, fin:a.end, p, quoi:a.what, etat:'prévue'});
          if(!(a.lvl < c.lvl)){ fin = a.end; etapes.push({type:'cible', at:a.end, fin:a.end, p, quoi:a.what, etat:'prévue'}); break; }
          continue;
        }
        if(a.kind === 'transfer' && sert(a, pre) && a.dest === coords){
          etapes.push({type:'convoi', at:s.T, fin:a.end, p, de:a.p, quoi:a.what, res:a.res, etat:'prévue'});
        }else if(a.kind === 'b' && a.p === p && (sert(a, pre) || req.has('b:'+a.k))){
          etapes.push({type:'prealable', at:s.T, fin:a.end, p, quoi:a.what, etat:'prévue'});
        }else if(a.kind === 't' && c.kind === 't' && req.has('t:'+a.k)){
          etapes.push({type:'prealable', at:s.T, fin:a.end, p, quoi:a.what, etat:'prévue'});
        }else if(c.kind === 'b' && a.kind === 'b' && a.p === p){
          /* Un chantier de la même planète qui passe avant : la file est la
             même, il décale la cible, ou la planète l'a jugé sans effet. Le
             joueur le voit en gris, hors du chemin. */
          etapes.push({type:'hors', at:s.T, fin:a.end, p, k:a.k, quoi:a.what, etat:'prévue'});
        }
      }
      if(fin !== null) break;
    }
    /* La prochaine étape, celle que le joueur a à faire : la première prévue. */
    const prochaine = etapes.find(e => e.etat === 'prévue' && e.type !== 'hors' && e.type !== 'cible');
    if(prochaine) prochaine.etat = 'prochaine';
    return {kind:c.kind, pid:c.pid, k:c.k, lvl:c.lvl, p, etapes, fin};
  });
}

/**
 * Ce que le plan monte en dehors de tout chemin, jour par jour : la suite du
 * prévisionnel, d'où le joueur peut tirer sa prochaine cible.
 * @param {{sessions:object[]}} plan
 * @param {ReturnType<typeof cheminDe>} chemins
 * @param {(t:number)=>string} jourDe le jour d'une heure, tel que le joueur le lit
 * @returns {{jour:string, items:{kind:string, k:string|number, lvl:number, p:number, quoi:string, at:number}[]}[]}
 */
export function ensuiteDe(plan, chemins, jourDe){
  const pris = new Set();
  for(const c of chemins || []) for(const e of c.etapes) if(e.type !== 'hors') pris.add(`${e.p}|${e.quoi}`);
  const jours = [];
  for(const s of plan.sessions || []) for(const a of s.acts || []){
    if(a.kind !== 'b' && a.kind !== 't' && a.kind !== 'lf') continue;
    if(pris.has(`${a.p}|${a.what}`)) continue;
    const jour = jourDe(s.T);
    let j = jours.find(x => x.jour === jour);
    if(!j){ j = {jour, items:[]}; jours.push(j); }
    j.items.push({kind:a.kind, k:a.kind === 'lf' ? a.id : a.k, lvl:a.lvl, p:a.p, quoi:a.what, at:s.T});
  }
  return jours;
}
