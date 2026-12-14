/* ---------- l'ordre des cibles (ENH-589) ----------
   Avec « Une cible à la fois », l'ordre des cibles décide de tout : la tête
   prend les stocks de l'empire, les suivantes attendent. Wilfried veut que le
   copilote le propose dès qu'il pose une cible : « ça, c'est la première
   planète qui peut passer à la construction, etc. ».

   Le tri : celle à qui il manque le moins d'abord. Ranger les tâches les plus
   courtes en premier réduit l'attente moyenne de toutes ; la dernière, elle,
   n'arrive pas plus tôt. Les dates viennent du plan simulé, dans les deux
   ordres, pour que le joueur voie ce qu'il gagne avant de choisir. */
import { S } from '../core/etat.js';
import { B, B_SHORT, T, levelCost, rangeCost } from '../core/formules.js';
import { LF_NAMES } from '../formes-de-vie/cases.js';
import { planetById } from '../core/planetes.js';
import { mse } from '../economie/production.js';
import { labPlanet } from '../economie/centre.js';
import { lfCost } from '../formes-de-vie/formes-de-vie.js';
import { projectResources, livraisons, cheminsDansLOrdre } from './journee.js';
import { prios, priosLf, prioCle } from './priorites.js';

/**
 * Ce qui manque à une cible pour atteindre le niveau visé, en équivalent
 * métal : le coût de tous les niveaux qui restent, moins le stock de sa
 * planète, moins ce qui est en route. Tous les niveaux, pas le seul suivant :
 * Robots 6 → 10 coûte surtout ses deux derniers niveaux, et le seul suivant
 * rangeait devant une cible qui finissait plus tard.
 * @param {{kind:string, pid:string, k:string|number, lvl:number}} c une cible active
 * @param {number} now
 * @returns {number} Infinity quand le coût ne se chiffre pas
 */
export function manqueCible(c, now){
  let p = null, cost = null;
  if(c.kind === 'b'){ p = planetById(c.pid); if(p && B[c.k]) cost = rangeCost(B[c.k], p.b[c.k] || 0, c.lvl); }
  else if(c.kind === 't'){ p = labPlanet(); if(T[c.k]) cost = rangeCost(T[c.k], S.tech[c.k] || 0, c.lvl); }
  else if(c.kind === 'lf'){
    p = planetById(c.pid);
    const v = p && (p.lf || {})[c.k];
    cost = v ? [0, 0, 0] : null;
    for(let n = ((v && v.lvl) || 0) + 1; cost && n <= c.lvl; n++){ const x = lfCost(v, n); cost = x ? cost.map((y, j) => y + x.cost[j]) : null; }
  }
  if(!p || !cost) return Infinity;
  const st = projectResources(p, now), route = [0, 0, 0];
  for(const l of livraisons(p)) if(l.at > now) (l.cargo || []).forEach((x, j) => { route[j] += +x || 0; });
  return mse(...cost.map((x, j) => Math.max(0, x - (st[j] || 0) - route[j])));
}

/** Le nom court d'une cible : « Nanites 2 », « Technologie Ordinateur 14 ». */
export function nomCible(c){
  if(c.kind === 't') return `${(T[c.k] || {}).n || c.k} ${c.lvl}`;
  if(c.kind === 'lf'){
    const p = S.planets.find(x => x.id === c.pid), v = ((p && p.lf) || {})[c.k] || {};
    return `${v.nom || v.name || LF_NAMES[c.k] || 'Forme de vie ' + c.k} ${c.lvl}`;
  }
  return `${B_SHORT[c.k] || c.k} ${c.lvl}`;
}

/** Les cibles actives, dans l'ordre du joueur. */
export const ciblesActives = () => [...prios(), ...priosLf().map(x => Object.assign({kind:'lf'}, x))]
  .map(c => ({c, i:(S.prio || []).findIndex(e => e && prioCle(e) === prioCle(c))}))
  .sort((a, b) => a.i - b.i).map(x => x.c);

/**
 * L'ordre conseillé : la cible à qui il manque le moins d'abord ; à égalité,
 * l'ordre du joueur. Sans calcul de plan : il se montre tout de suite.
 * @param {number} [now]
 * @returns {string[]} les clés (`prioCle`)
 */
export function ordreConseille(now = Date.now()){
  return ciblesActives().map((c, i) => ({cle:prioCle(c), m:manqueCible(c, now), i}))
    .sort((a, b) => (a.m === b.m ? 0 : a.m < b.m ? -1 : 1) || a.i - b.i).map(x => x.cle);
}

/* L'écart moyen des fins, en ms : positif quand `a` finit plus tôt que `b`. */
function gainMoyen(a, b){
  const e = [...a.entries()].filter(([k, c]) => c.fin != null && b.get(k) && b.get(k).fin != null).map(([k, c]) => b.get(k).fin - c.fin);
  return e.length ? e.reduce((x, y) => x + y, 0) / e.length : 0;
}
/**
 * La proposition entière : l'ordre conseillé, et pour chaque cible son
 * lancement et sa fin dans cet ordre et dans celui du joueur. Le tri n'est
 * qu'une estimation : le plan simulé tranche. S'il ne fait pas finir les
 * cibles plus tôt en moyenne, c'est l'ordre du joueur qui est proposé, tel
 * quel — conseiller un ordre qui fait perdre du temps serait pire que rien.
 * @returns {{ordre:string[], actuel:string[], change:boolean, gain:number, lignes:{cle:string, cible:object,
 *   lancement:number|null, enCours:boolean, fin:number|null, finActuelle:number|null}[]}}
 */
export function proposeOrdre(){
  const now = Date.now(), actuel = ciblesActives().map(prioCle);
  let ordre = ordreConseille(now);
  const dans = cles => new Map(cheminsDansLOrdre(cles).map(c => [prioCle(c), c]));
  const mien = dans(actuel);
  let conseille = ordre.join(',') !== actuel.join(',') ? dans(ordre) : mien, gain = gainMoyen(conseille, mien);
  if(!(gain > 0)){ ordre = actuel; conseille = mien; gain = 0; }
  const change = ordre.join(',') !== actuel.join(',');
  const lignes = ordre.map(cle => {
    const c = conseille.get(cle) || {}, m = mien.get(cle) || {};
    const lance = (c.etapes || []).find(e => e.type === 'lancer');
    return {cle, cible:c, lancement:lance ? lance.at : null, enCours:!!(lance && lance.etat === 'en cours'), fin:c.fin == null ? null : c.fin, finActuelle:m.fin == null ? null : m.fin};
  });
  return {ordre, actuel, change, gain, lignes};
}
