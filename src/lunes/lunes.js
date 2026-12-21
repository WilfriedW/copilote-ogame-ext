/* ---------- les lunes ----------
   Ce que le copilote sait de la lune d'une planète (ENH-184) : ses
   installations (`LUNE_B`), sa fusion depuis le relevé (`luneFond`), ses cases
   (`luneCases`), son chantier en cours (`luneEnCours`), les priorités qu'on y
   pose (`priosLune`) et le prochain chantier conseillé (`luneProchain`).

   Une lune n'est pas une planète du moteur : elle ne produit rien, n'a ni
   mine ni énergie, et la ranger dans `S.planets` l'aurait fait compter par la
   production, les transports et le plan du jour. Elle vit donc sur sa planète,
   sous `p.lune`, et se désigne par l'id local de cette planète (ADR 0001) ;
   son identifiant de jeu ne sert qu'à parler au jeu.

   Les coûts et les prérequis viennent de la connaissance du jeu : le wiki
   n'a pas pu être relu au moment d'écrire (seule la porte de saut l'a été).
   Le seuil et l'ordre des chantiers, eux, sont des choix de jeu : la règle
   qui s'en sert est un « réglage du copilote ». */
import { S } from '../core/etat.js';
import { B } from '../core/formules.js';
import { REGLES, aSoi } from '../regles/fichier.js';
import { ennemiAPortee } from '../securite/phalanges.js';

/** Les installations d'une lune. Robots, chantier et hangars reprennent les
    coûts d'une planète ; seul le chantier y garde son prérequis. */
export const LUNE_B = {
  lunarBase:{n:'Base lunaire', court:'Base lunaire', c:[20000, 40000, 20000], f:2},
  phalanx:  {n:'Phalange de capteurs', court:'Phalange', c:[20000, 40000, 20000], f:2, req:{b:{lunarBase:1}}},
  jumpGate: {n:'Porte de saut spatial', court:'Porte de saut', c:[2e6, 4e6, 2e6], f:2, req:{b:{lunarBase:1}, t:{hyper:7}}},
  robot:    {n:B.robot.n, court:'Robots', c:B.robot.c, f:B.robot.f},
  shipyard: {n:B.shipyard.n, court:'Chantier', c:B.shipyard.c, f:B.shipyard.f, req:{b:{robot:2}}},
  smetal:   {n:B.smetal.n, court:'Hangar M', c:B.smetal.c, f:B.smetal.f},
  scrystal: {n:B.scrystal.n, court:'Hangar C', c:B.scrystal.c, f:B.scrystal.f},
  sdeut:    {n:B.sdeut.n, court:'Réserv. D', c:B.sdeut.c, f:B.sdeut.f},
};
/** La page du jeu où se monte chaque installation : les hangars sont côté Ressources. */
const LUNE_PAGE = {smetal:'supplies', scrystal:'supplies', sdeut:'supplies'};
/** Les cases qu'un niveau de base lunaire ajoute. Non sourcé ; ne sert que
    lorsque le jeu n'a pas encore redit les cases de la lune. */
const CASES_PAR_BASE = 3;

const luneZero = () => Object.fromEntries(Object.keys(LUNE_B).map(k => [k, 0]));

/** Des cases lues dans une infobulle de lune, si elles ont du sens. Une lune
    part d'une seule case : le plancher des planètes (20) ne vaut pas ici. */
export function luneCasesSaines(c){
  return !!c && Number.isInteger(c.pris) && Number.isInteger(c.max)
    && c.max >= 1 && c.max <= 1000 && c.pris >= 0 && c.pris <= c.max;
}

/**
 * La lune d'une planète telle que le relevé la décrit : le lien de la liste
 * du jeu (`l`) et ce qu'une page de lune a appris (`m`, absent tant que la
 * lune n'a jamais été ouverte).
 * @param {object} l {id, name, cases} lu dans la liste des planètes
 * @param {object} [m] ce que `game.moons` garde sous cet identifiant
 * @returns {object|null}
 */
export function luneFond(l, m){
  if(!l || !/^\d+$/.test(String(l.id || ''))) return null;
  const lu = m && typeof m === 'object' ? m : {};
  const b = luneZero();
  for(const k of Object.keys(b)) if(aSoi(lu.b, k) && Number.isInteger(lu.b[k]) && lu.b[k] >= 0) b[k] = lu.b[k];
  const out = {gid:String(l.id), nom:String(l.name || lu.name || 'Lune').slice(0, 80),
    cases:luneCasesSaines(l.cases) ? {pris:l.cases.pris, max:l.cases.max} : null, b, bLu:lu.bAt ? 1 : 0};
  if(lu.bAt) out.bAt = lu.bAt;
  if(lu.stock && Number.isFinite(lu.stock.m)) out.stock = {m:+lu.stock.m || 0, c:+lu.stock.c || 0, d:+lu.stock.d || 0, at:+lu.stock.at || 0};
  if(lu.ships && typeof lu.ships === 'object') out.ships = Object.assign({}, lu.ships);
  if(Number.isFinite(+lu.shipsAt) && +lu.shipsAt > 0) out.shipsAt = +lu.shipsAt;
  if(typeof lu.shipsPage === 'string') out.shipsPage = lu.shipsPage;
  return out;
}

/** La planète qui porte la lune de cet identifiant de jeu, ou null. */
export function planeteDeLune(gid){
  if(gid == null) return null;
  return (S.planets || []).find(p => p.lune && p.lune.gid === String(gid)) || null;
}

/** Le nom qu'on donne à la lune d'une planète dans une phrase. */
export function luneNomDe(p){
  const L = p && p.lune;
  if(!L) return '';
  return L.nom && L.nom !== 'Lune' ? `${L.nom} (lune de ${p.name})` : `Lune de ${p.name}`;
}

/** L'adresse d'une page du jeu sur la lune, ou null tant que le serveur est inconnu. */
export function luneUrl(p, comp){
  const L = p && p.lune;
  if(!S.host || !L || !/^\d+$/.test(L.gid)) return null;
  return `https://${S.host}/game/index.php?page=ingame&component=${comp || 'facilities'}&cp=${L.gid}`;
}
/** La page où se monte une installation de la lune. */
export const lunePage = k => aSoi(LUNE_PAGE, k) ? LUNE_PAGE[k] : 'facilities';

/** Le chantier en cours sur la lune, lu dans les minuteurs du jeu : {k, lvl, end} ou null. */
export function luneEnCours(p, now = Date.now()){
  for(const t of S.timers || []){
    if(t && t.kind === 'x' && t.k === 'lune' && t.pid === p.id && !t.done && t.end > now && t.lune && aSoi(LUNE_B, t.lune.k))
      return {k:t.lune.k, lvl:t.lune.lvl, end:t.end};
  }
  return null;
}

/**
 * La file de bâtiments de la lune est-elle prise ? Un chantier dont le jeu
 * n'a pas dit la case (techId inconnu) la prend quand même. Le chantier
 * spatial de la lune a sa propre file : il ne compte pas.
 * @returns {{end:number}|null}
 */
export function luneFileOccupee(p, now = Date.now()){
  let fin = 0;
  for(const t of S.timers || [])
    if(t && t.kind === 'x' && t.k === 'lune' && t.pid === p.id && !t.done && t.end > now && t.fileJeu !== 'shipyard') fin = Math.max(fin, t.end);
  return fin ? {end:fin} : null;
}
/**
 * Les cases de la lune, chantier en cours compris. Sur une lune, chaque niveau
 * de chaque bâtiment prend une case : la somme des niveaux est donc un plancher
 * sûr, et le jeu, qui redit les cases sur toutes les pages, l'emporte quand il
 * en compte plus (des niveaux montés depuis la dernière visite).
 * @returns {{pris:number, max:number, libres:number}|null}
 */
export function luneCases(p, b){
  const L = p && p.lune;
  if(!L) return null;
  const niv = b || L.b || {};
  const somme = Object.keys(LUNE_B).reduce((s, k) => s + (+niv[k] || 0), 0);
  const lu = luneCasesSaines(L.cases) ? L.cases : null;
  /* Une base lunaire en chantier donnera ses cases à sa sortie : on les
     compte déjà, comme on compte déjà la case que le chantier occupe. */
  const enPlus = Math.max(0, (+niv.lunarBase || 0) - (+(L.b || {}).lunarBase || 0)) * CASES_PAR_BASE;
  const max = (lu ? lu.max : 1 + CASES_PAR_BASE * (+(L.b || {}).lunarBase || 0)) + enPlus;
  const pris = Math.max(lu ? lu.pris : 0, somme);
  /* Le jeu ne compte pas un chantier en cours dans ses cases (vu en jeu : base
     lunaire 1 en construction, « (0/1) »). Des cases du jeu au-dessus des
     niveaux connus, chantier compris, disent donc que des niveaux ont été
     montés depuis la dernière lecture de la lune (ISS-220). */
  const perime = !!lu && lu.pris > somme;
  return {pris, max, libres:Math.max(0, max - pris), perime, connus:somme};
}

/** Les priorités posées sur une lune, dans l'ordre de pose : {pid, k, lvl}. */
export function priosLune(){
  const out = [];
  for(const e of (Array.isArray(S.prio) ? S.prio : [])){
    if(!e || e.kind !== 'lune' || !Number.isInteger(e.lvl) || e.lvl <= 0 || !aSoi(LUNE_B, e.k)) continue;
    const p = (S.planets || []).find(x => x.id === e.pid);
    if(!p || !p.lune) continue;
    if(e.lvl > (p.lune.b[e.k] || 0)) out.push({pid:p.id, k:e.k, lvl:e.lvl});
  }
  return out;
}

/** L'ordre des chantiers lunaires, lu dans rules.json (`lune.ordre`). ENH-639 :
    un objet par style de profil (`mineur`, `defaut`…) ; l'ancien tableau vaut
    pour tous. Un pas peut porter une condition `si` (voir LUNE_SI). Une
    entrée inconnue est sautée ; un fichier sans cette clé garde l'ordre
    validé par Wilfried le 29 novembre 2026.
    @param {string} [style] style du profil ; par défaut celui du joueur
    @returns {Array<{k:string, lvl:number, si?:string}>} */
export function luneOrdre(style){
  const st = style != null ? style : (S.profil && S.profil.set ? S.profil.style : '');
  const o = REGLES.lune && REGLES.lune.ordre;
  const f = Array.isArray(o) ? o : o && typeof o === 'object' ? (Array.isArray(o[st]) ? o[st] : Array.isArray(o.defaut) ? o.defaut : null) : null;
  const brut = f || [{k:'phalanx', lvl:1}, {k:'robot', lvl:2}, {k:'shipyard', lvl:1}, {k:'jumpGate', lvl:1}];
  return brut.filter(e => e && aSoi(LUNE_B, e.k) && Number.isInteger(e.lvl) && e.lvl > 0)
    .map(e => typeof e.si === 'string' && e.si ? {k:e.k, lvl:e.lvl, si:e.si} : {k:e.k, lvl:e.lvl});
}

/* ENH-639 : les conditions d'un pas de l'ordre. Chacune rend null quand le pas
   vaut la peine, sinon la raison de le sauter, que la carte dit au survol.
   Une condition inconnue saute le pas : mieux vaut ne rien conseiller que
   conseiller ce que la règle voulait peut-être écarter. */
const LUNE_SI = {
  ennemiAPortee: (p, e) => ennemiAPortee(p.coords, e.lvl) ? null : 'aucune planète ennemie active à portée',
  deuxLunes: () => (S.planets || []).filter(q => q && q.lune).length >= 2 ? null : 'une seule lune, rien à relier'
};
function luneSaute(p, e){
  if(!e.si) return null;
  const f = Object.prototype.hasOwnProperty.call(LUNE_SI, e.si) ? LUNE_SI[e.si] : null;
  return f ? f(p, e) : `condition inconnue (${e.si})`;
}

/** Ce qui manque pour monter `k` : la première installation de la lune en
    retard, 'tech' pour une recherche, ou null quand rien ne manque. */
function luneManque(k, b){
  const r = LUNE_B[k].req || {};
  for(const [q, n] of Object.entries(r.b || {})) if((b[q] || 0) < n) return {k:q, lvl:n};
  for(const [q, n] of Object.entries(r.t || {})) if(((S.tech || {})[q] || 0) < n) return 'tech';
  return null;
}

/**
 * Le prochain chantier conseillé sur la lune d'une planète, ou null.
 * Trois sources, dans cet ordre : les cases d'abord (il en reste `seuil` ou
 * moins, la base lunaire passe devant tout), puis la première priorité posée
 * par le joueur, puis l'ordre par défaut. Le chantier en cours compte comme
 * fait : la lune n'en monte qu'un à la fois, le conseil dit le suivant.
 * @param {object} p la planète
 * @param {number} seuil cases libres à partir desquelles la base passe devant
 * @returns {{k:string, lvl:number, source:string, cible:number, cases:object, enCours:object|null, sautes:Array<{k:string, lvl:number, raison:string}>}|null} `sautes` : les pas de l'ordre écartés par leur condition (ENH-639)
 */
export function luneProchain(p, seuil, now = Date.now()){
  const L = p && p.lune;
  if(!L || !L.bLu) return null;
  const b = Object.assign(luneZero(), L.b);
  const ec = luneEnCours(p, now);
  if(ec) b[ec.k] = Math.max(b[ec.k] || 0, ec.lvl);
  const cases = luneCases(p, b);
  // des niveaux en retard sur le jeu : conseiller serait deviner (ISS-220)
  if(cases.perime) return null;
  const sautes = [];
  const pas = (k, cible, source, pour) => ({k, lvl:(b[k] || 0) + 1, cible, source, pour:pour || null, cases, enCours:ec, sautes});
  if(cases.libres <= seuil) return pas('lunarBase', (b.lunarBase || 0) + 1, 'cases');
  /* Une installation qui attend un prérequis de la lune fait monter le
     prérequis ; une recherche qui manque ne se règle pas ici, on passe. */
  const essaie = (k, cible, source) => {
    if((b[k] || 0) >= cible) return null;
    const m = luneManque(k, b);
    if(m === 'tech') return null;
    return m ? pas(m.k, m.lvl, source, {k, lvl:cible}) : pas(k, cible, source);
  };
  for(const e of priosLune()) if(e.pid === p.id){ const x = essaie(e.k, e.lvl, 'prio'); if(x) return x; }
  for(const e of luneOrdre()){
    if((b[e.k] || 0) >= e.lvl) continue;
    const raison = luneSaute(p, e);
    if(raison){ sautes.push({k:e.k, lvl:e.lvl, raison}); continue; }
    const x = essaie(e.k, e.lvl, 'ordre'); if(x) return x;
  }
  return null;
}
