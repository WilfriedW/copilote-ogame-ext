/* ---------- la dérive d'un chemin engagé (ENH-446) ----------
   Une cible a une date de fin. La première fois que le prévisionnel la voit
   atteinte, cette date est « engagée » (`S.chemin`, partagé entre les postes).
   À chaque calcul, l'écart entre la fin recalculée et la fin engagée dit si la
   cible tient. Une bande morte et une hystérésis évitent qu'elle clignote, et
   l'écart doit tenir plusieurs calculs de suite (`S.derive`, propre à ce
   poste : deux panneaux ne comptent pas les mêmes calculs).

   Les expéditions n'entrent pas dans le prévisionnel : un retour chargé ne
   peut que mettre la cible en avance. */
import { S } from '../core/etat.js';
import { deriveReglages } from '../regles/moteur.js';

/** La clé d'une cible : genre, planète, case, niveau. */
export const cleCible = c => `${c.kind}|${c.pid || ''}|${c.k}|${c.lvl}`;

/** Les étapes qu'on retient d'un chemin : ce qui sert à nommer une cause. */
const retenues = c => c.etapes.filter(e => e.type === 'convoi' || e.type === 'hors')
  .map(e => ({type:e.type, at:e.at, de:e.de == null ? null : e.de, quoi:e.quoi}));

/**
 * Engage le chemin d'une cible : sa date de fin devient la référence.
 * @param {object} c un chemin de `cheminDe`, atteint dans l'horizon
 * @param {number} now
 */
export function engage(c, now){
  const k = cleCible(c);
  S.chemin[k] = {fin:c.fin, at:now, etapes:retenues(c)};
  S.derive[k] = {n:0, retard:false};
}

/* Ce qui explique un retard, quand on le sait : un convoi engagé dont l'heure
   est passée et que le plan replace plus tard n'est pas parti ; un chantier
   hors chemin qui n'y était pas est passé devant. */
function causeDe(e, c, now){
  for(const x of e.etapes || []){
    if(x.type !== 'convoi' || x.at > now) continue;
    const plusTard = c.etapes.find(y => y.type === 'convoi' && y.de === x.de && y.at > x.at);
    if(plusTard) return {convoi:x, plusTard};
  }
  const avant = new Set((e.etapes || []).filter(x => x.type === 'hors').map(x => x.quoi));
  const hors = c.etapes.find(y => y.type === 'hors' && !avant.has(y.quoi));
  return hors ? {hors} : null;
}

/**
 * Suit chaque chemin contre son chemin engagé. N'avance les compteurs qu'à un
 * nouveau calcul (`stamp`) : un même prévisionnel relu dix fois ne fait pas
 * dix relevés.
 * @param {object[]} chemins ceux de `cheminDe`
 * @param {number} now
 * @param {number} stamp l'heure du calcul du prévisionnel
 * @param {number} horizon la fin du prévisionnel : une cible sortie de
 *   l'horizon compte comme finissant là, au plus tôt
 * @returns {{suivi:Object<string, {etat:'heure'|'retard'|'avance'|'libre', ecart:number, engagee:number|null, cause:object|null}>, change:boolean}}
 */
export function suisChemins(chemins, now, stamp, horizon){
  const r = deriveReglages(), suivi = {}, vues = new Set();
  let change = false;
  for(const c of chemins){
    const k = cleCible(c);
    vues.add(k);
    let e = S.chemin[k];
    if(!e){
      if(c.fin == null){ suivi[k] = {etat:'libre', ecart:0, engagee:null, cause:null}; continue; }
      engage(c, now); e = S.chemin[k]; change = true;
    }
    const d = S.derive[k] = S.derive[k] || {n:0, retard:false};
    const fin = c.fin == null ? Math.max(horizon, e.fin) : c.fin, ecart = fin - e.fin;
    const reste = Math.max(0, e.fin - now);
    const seuil = Math.max(r.retardH * 3600e3, r.part * reste), retour = Math.max(r.retourH * 3600e3, r.part / 2 * reste);
    if(d.vu !== stamp){
      d.vu = stamp;
      const tourne = d.retard ? ecart < retour : ecart > seuil;
      d.n = tourne ? d.n + 1 : 0;
      if(d.n >= r.releves){ d.retard = !d.retard; d.n = 0; change = true; }
    }
    d.ecart = ecart;
    suivi[k] = {etat:d.retard ? 'retard' : ecart < -seuil ? 'avance' : 'heure', ecart, engagee:e.fin,
      cause:d.retard ? causeDe(e, c, now) : null};
  }
  // Une cible atteinte ou retirée n'a plus de chemin à suivre.
  for(const k of Object.keys(S.chemin)) if(!vues.has(k)){ delete S.chemin[k]; delete S.derive[k]; change = true; }
  for(const k of Object.keys(S.derive)) if(!S.chemin[k]) delete S.derive[k];
  return {suivi, change};
}

/** Combien de cibles sont en retard : le compteur de l'onglet Prévu. */
export function ciblesEnRetard(){
  return Object.keys(S.chemin || {}).filter(k => (S.derive[k] || {}).retard).length;
}
