/* ---------- une page lue fait foi (ENH-644, lot Flotte) ----------
   Une carte de flotte est bâtie sur une estimation du sol : le dernier relevé
   plus ce qui s'est posé depuis. Quand la page du jeu vient de dire autre
   chose, c'est elle qui a raison : la carte qui demande plus que la page ne
   montre est recomposée (des petits transporteurs à la place des grands
   absents) ou attend, avec ce que la page a montré. Les gardes calculées
   (ISS-481, ISS-500…) restent : elles évitent la carte avant que la page ne
   soit ouverte ; ceci rattrape ce qu'elles n'ont pas prévu.
   Chaque écart entre le sol estimé et le sol lu se note dans `S.ecarts`, pour
   corriger sa cause plutôt que la masquer. */
import { S } from '../core/etat.js';
import { fmtLigne } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { REGLES } from '../regles/fichier.js';
import { SHIPS, SHIP_PLURAL, shipStats, flotteAuSol, flotteLune, mouvements } from '../flotte/vaisseaux.js';

/** Les réglages de `rules.json` › `pageLue`, bornés. */
export function pageLueReglages(){
  const r = REGLES.pageLue && typeof REGLES.pageLue === 'object' ? REGLES.pageLue : {};
  const n = (v, d) => Number.isFinite(+v) && +v > 0 ? +v : d;
  return {fraicheMin: n(r.fraicheMin, 15), ecartsMax: Math.round(n(r.ecartsMax, 100)), expoAttenteMin: n(r.expoAttenteMin, 120)};
}

/* Le nom de la page qui a donné le sol, tel que le joueur la connaît. */
const NOM_PAGE = {fleetdispatch:'Flotte', shipyard:'Chantier spatial', empire:'Empire'};
const pageDe = page => NOM_PAGE[page] ? `La page ${NOM_PAGE[page]}` : 'La page du jeu';
const nomVx = (k, n) => `${fmtLigne(n)} ${n > 1 ? SHIP_PLURAL[k] || k : SHIPS[k] ? SHIPS[k].n.toLowerCase() : k}`;
/* Les deux transporteurs se remplacent l'un l'autre : un convoi ne demande
   qu'une soute. Les autres vaisseaux ont un rôle, rien ne les remplace. */
const TRANSPORTEURS = ['lc', 'sc'];

/**
 * Ce que la page du jeu a montré du sol d'une planète (ou de sa lune), tant
 * que cette lecture est fraîche et que rien ne s'est posé ni n'est sorti du
 * chantier depuis : passé ce point, l'estimation reprend la main.
 * @param {object} p planète de l'état
 * @param {boolean} lune le sol de sa lune
 * @param {number} now ms
 * @returns {{sol:object, at:number, page:string}|null}
 */
export function lectureFlotte(p, lune, now){
  const o = lune ? p && p.lune : p;
  if(!o || !o.ships || !(+o.shipsAt > 0)) return null;
  const {fraicheMin} = pageLueReglages();
  if(now - o.shipsAt > fraicheMin * 60e3) return null;
  const est = lune ? flotteLune(p, now) : flotteAuSol(p, now);
  for(const k of Object.keys(SHIPS)) if((+est[k] || 0) !== (+o.ships[k] || 0)) return null;
  return {sol: o.ships, at: +o.shipsAt, page: o.shipsPage || ''};
}

/**
 * Le verdict d'une carte de flotte devant la page lue.
 * @param {{ships?:object}} carte
 * @param {{sol:object, at:number, page:string}|null} lecture
 * @returns {{verdict:'possible'|'recomposee'|'refusee', ships?:object, manque?:object, raison?:string}}
 */
export function confronte(carte, lecture){
  if(!lecture || !carte || !carte.ships) return {verdict:'possible'};
  const dem = carte.ships, sol = lecture.sol || {}, manque = {};
  for(const [k, n] of Object.entries(dem)) if(+n > 0 && +n > (+sol[k] || 0)) manque[k] = +n - (+sol[k] || 0);
  const ks = Object.keys(manque);
  if(!ks.length) return {verdict:'possible'};
  const vide = !Object.values(sol).some(n => +n > 0);
  const quand = formatTime(lecture.at);
  const raison = vide
    ? `Il n'y a aucun vaisseau sur cette planète (${pageDe(lecture.page).replace(/^La/, 'la')} lue à ${quand}).`
    : `${pageDe(lecture.page)} lue à ${quand} montre ${ks.map(k => nomVx(k, +sol[k] || 0)).join(', ')}, la carte en demandait ${ks.map(k => fmtLigne(dem[k])).join(', ')}.`;
  if(ks.length === 1 && TRANSPORTEURS.includes(ks[0])){
    const k = ks[0], o = TRANSPORTEURS.find(x => x !== k);
    const capK = shipStats(k).cargoEff, capO = shipStats(o).cargoEff;
    const n = capO > 0 ? Math.ceil(manque[k] * capK / capO) : Infinity;
    if(n <= (+sol[o] || 0) - (+dem[o] || 0)){
      const ships = Object.assign({}, dem, {[k]: +sol[k] || 0, [o]: (+dem[o] || 0) + n});
      if(!ships[k]) delete ships[k];
      return {verdict:'recomposee', ships, manque, raison:`${raison} Recomposée : ${nomVx(o, n)} à la place.`};
    }
  }
  return {verdict:'refusee', manque, raison};
}

/* La planète d'où part une carte, et si c'est sa lune (ENH-638 : `gid`). */
function departDe(c){
  const p = S.planets[c.p];
  if(!p) return null;
  return {p, lune: !!(c.gid && p.lune && String(c.gid) === String(p.lune.gid))};
}

/* Le premier vol à moi qui ramène sur ce sol un type qui manque : l'heure où
   la carte peut redevenir possible. */
function premierRetour(p, lune, manque, now){
  for(const m of mouvements()){
    if(m.camp !== 'own' || m.hostile || m.arrivee <= now || m.pose !== p.coords) continue;
    if(m.sens === 'aller' && m.mission !== 4) continue;
    if(!!(m.sens === 'retour' ? m.origine.lune : m.cible.lune) !== lune) continue;
    if(Object.keys(manque).some(k => +m.vaisseaux[k] > 0)) return m.arrivee;
  }
  return 0;
}

/**
 * Le verdict d'une carte du panneau : une carte qui part avec des vaisseaux,
 * devant la dernière page lue de sa planète de départ.
 * @param {object} c carte de mission ou acte du plan
 * @param {number} now ms
 * @returns {{verdict:string, ships?:object, raison?:string, libreA?:number}}
 */
export function confronteCarte(c, now){
  if(!c || c.info || !c.mission || !c.ships || !Object.keys(c.ships).length) return {verdict:'possible'};
  const d = departDe(c);
  if(!d) return {verdict:'possible'};
  const v = confronte(c, lectureFlotte(d.p, d.lune, now));
  if(v.verdict === 'refusee') v.libreA = premierRetour(d.p, d.lune, v.manque, now);
  return v;
}

/**
 * Trie les cartes d'Aujourd'hui devant la page lue : les possibles restent,
 * les recomposables repartent avec les vaisseaux de la page (copie : le plan
 * est partagé entre onglets), les autres sortent avec leur verdict.
 * @param {object[]} missions
 * @param {object[]} acts actes de la session en cours
 * @param {number} now ms
 * @returns {{missions:object[], acts:object[], refusees:{x:object, v:object}[]}}
 */
export function trieAuSol(missions, acts, now){
  const refusees = [];
  const passe = x => {
    const v = confronteCarte(x, now);
    if(v.verdict === 'refusee'){ refusees.push({x, v}); return null; }
    return v.verdict === 'recomposee' ? Object.assign({}, x, {ships: v.ships, why: [v.raison, x.why].filter(Boolean).join(' '), recomposee: true}) : x;
  };
  return {missions: missions.map(passe).filter(Boolean), acts: acts.map(passe).filter(Boolean), refusees};
}

/* ISS-716 : une expédition préparée depuis une carte, puis envoyée, vide le
   quai de ses vaisseaux. Elle n'explique la baisse que tout entière (une
   flotte retouchée dans le jeu reste un écart à lire) et une seule fois : deux
   départs jumeaux demandent deux cartes ouvertes. */
function expoPartie(p, est, lu, at){
  const ttl = pageLueReglages().expoAttenteMin * 60e3;
  for(const x of Array.isArray(S.expoPrep) ? S.expoPrep : []){
    if(!x || x.partie || x.de !== p.coords || !(+x.at < at) || at - x.at > ttl) continue;
    const vx = Object.entries(x.ships || {}).filter(([, n]) => +n > 0);
    if(!vx.length || !vx.every(([k, n]) => (+est[k] || 0) - (+lu[k] || 0) >= +n)) continue;
    for(const [k, n] of vx) est[k] -= +n;
    x.partie = at;
  }
}

/**
 * Note l'écart entre le sol estimé d'une planète et celui qu'une page vient
 * de lire. Appelé par le relevé avant qu'il n'écrase l'ancien compte.
 * @param {object} p planète de l'état, encore sur son ancien relevé
 * @param {object} lu vaisseaux lus, par clé
 * @param {number} at heure de la lecture
 * @param {string} page la page lue
 */
export function noteEcartFlotte(p, lu, at, page){
  if(!p || !(+p.shipsAt > 0) || !(+at > +p.shipsAt)) return;
  const est = Object.assign({}, flotteAuSol(p, at)), e = {}, l = {};
  /* ISS-652 : un envoi préparé par une carte, pas encore vu partir, explique
     la baisse jusqu'à ses vaisseaux : c'est le joueur qui vient d'envoyer. */
  for(const x of Array.isArray(S.envois) ? S.envois : []){
    if(!x || x.parti || x.de !== p.coords || !(+x.at < +at)) continue;
    for(const [k, n] of Object.entries(x.ships || {})) est[k] = (+est[k] || 0) - Math.min(+n || 0, Math.max(0, (+est[k] || 0) - (+(lu || {})[k] || 0)));
  }
  expoPartie(p, est, lu || {}, +at);
  /* Sur la page Ferrailleur, une baisse est la vente que le joueur vient de
     faire : seule une hausse y dit que l'estimation se trompait. */
  const vente = page === 'trader';
  for(const k of Object.keys(SHIPS)){
    const a = +est[k] || 0, b = +(lu || {})[k] || 0;
    if(a !== b && !(vente && b < a)){ e[k] = a; l[k] = b; }
  }
  if(!Object.keys(e).length) return;
  const journal = Array.isArray(S.ecarts) ? S.ecarts : [];
  journal.push({at: +at, page: page || '', pid: p.id, objet: 'vaisseaux', estime: e, lu: l});
  S.ecarts = journal.slice(-pageLueReglages().ecartsMax);
}
