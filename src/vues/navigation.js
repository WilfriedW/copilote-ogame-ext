/* ---------- la navigation ----------
   L'onglet affiché (`tab`) et la vue où l'on dessine (`view`) ; ce qui est
   ouvert ou fermé et pour combien de temps (`UI`, `uiOuvert`, `fold`) ; les
   cartes empilées ou en onglets, avec les onglets de chaque page (`CARTES`,
   `VUES_ONGLETS`, `cardLayout`, `cartesSync`) ; les renvois cliquables
   (`lierRenvois`) ; les listes de cartes (`listeCartes`) ;
   et le dessin qui ne fait pas sauter la vue (`garderVue`).

   Module des vues (issue #49), calé sur ENH-75. `tab` se change par
   `poseOnglet`, un import ne se réassignant pas. Le contenu de chaque onglet
   (`VIEWS`, `REFRESH`), les événements, et `render` et `refresh`, qui
   appellent tous les modules de vue et que tous rappellent, restent dans app.js jusqu'aux PR
   suivantes : ce cycle-là est toléré tant qu'app.js existe, et rien n'y est
   lu au chargement. */
import { KEY, S } from '../core/etat.js';
import { esc, planetRef, planetHue } from '../core/format.js';
import { production, stockNow } from '../economie/production.js';
import { regleParam } from '../regles/moteur.js';
import { syncFailed } from '../synchro/synchro.js';
import { bascule, infoBulle } from './commun.js';
import { render, on } from '../../app.js';

/* ---------- views ---------- */
export const view = document.getElementById('view');
/* ---------- la barre principale (ENH-75, ENH-397) ----------
   Les vues du panneau. La barre n'en montre que quatre, celles que le joueur
   ouvre chaque jour ; les autres attendent dans le menu « Plus » (ENH-397) :
   deux lignes de boutons, puis une seconde barre dans Outils, c'était trois
   niveaux de menu avant la moindre carte. La barre est écrite d'ici, et nulle
   part ailleurs : sidepanel.html et le code ne peuvent plus diverger. */
export const ONGLETS = [['today',"Aujourd'hui"],['empire','Empire'],['niveaux','Recherche / Cibles'],['defense','Défense'],['tools','Outils']];
/* Une entrée : [cible de allerVers, icône, libellé]. Flotte est une page
   d'Outils mise devant : c'est celle que Wilfried ouvre, pas les autres. */
export const BARRE = [['today','☀️',"Aujourd'hui"],['empire','🪐','Empire'],['defense','🛡️','Défense'],['tools:fleet','🚀','Flotte']];
/* Colonie en tête : elle sert dès qu'un emplacement de planète se libère, et
   l'entrée le dit. Le trait sépare ce qui sert parfois de ce qui ne sert pas. */
export const PLUS = [['tools:colony','🌱','Colonie'],['niveaux','🔬','Recherche / Cibles'],['tools:explore','🎯','Pillage'],['tools:moon','🌙','Lune'],['tools:timers','⏱️','Minuteurs'],['tools:server','🖥️','Serveur']];
const PLUS_TRAIT = 2;
/**
 * Les vues principales dans l'ordre : Outils toujours le dernier, quel que
 * soit l'ordre où la liste est écrite.
 * @param {Array<[string,string]>} [liste]
 */
export function ongletsPrincipaux(liste = ONGLETS){ return [...liste.filter(([k])=>k!=='tools'), ...liste.filter(([k])=>k==='tools')]; }
/** Le HTML de la barre principale : quatre vues et le menu « Plus ». */
export function barreHtml(){
  const bouton = ([k, i, l], role) => `<button role="${role}" data-tab="${esc(k)}"><span class="ico" aria-hidden="true">${i}</span><span class="lib">${esc(l)}</span>${role === 'menuitem' ? `<span class="note" data-plusnote="${esc(k)}"></span>` : ''}</button>`;
  return BARRE.map(e => bouton(e, 'tab')).join('')
    + `<details class="plus" id="plusMenu"><summary role="tab" id="plusBtn"><span class="ico" aria-hidden="true">⋯</span><span class="lib" id="plusNom">Plus</span><span class="plus-pt" id="plusPt" hidden></span></summary>`
    + `<div class="plus-menu" role="menu">${PLUS.map((e, n) => (n === PLUS_TRAIT ? '<hr>' : '') + bouton(e, 'menuitem')).join('')}</div></details>`;
}
/** La page d'Outils ouverte : le choix retenu, ou Colonie. */
export function outilOuvert(){ return TOOLS.some(([k])=>k===(S.ui||{}).tool) ? S.ui.tool : 'colony'; }
/**
 * Vrai si la cible d'un bouton (« today », « tools:fleet ») est la page affichée.
 * @param {string} cible
 */
export function cibleActive(cible){
  const [t, sous] = String(cible || '').split(':');
  return t === tab && (!sous || (t === 'tools' && outilOuvert() === sous));
}
/** Un onglet retenu qui n'existe plus (une version d'avant, un autre poste) rouvre sur Aujourd'hui. */
export function ongletValide(k){ return k === 'settings' || ongletsPrincipaux().some(([x])=>x===k) ? k : 'today'; }
export let tab = 'today';
try{ tab = LS.getItem(KEY+'-tab') || 'today'; }catch(e){}
tab = ongletValide(tab);
export function poseOnglet(v){ tab = v; }
/* ---------- ce qui est ouvert, ce qui est fermé ----------
   Un panneau latéral est étroit : tout déplié, Aujourd'hui se lit en trois
   écrans de défilement. Les sections qui ne servent pas à chaque passage se
   replient donc, et se souviennent : le panneau se redessine en entier à chaque
   plan (innerHTML), et toute ouverture tenue par le seul DOM se perdait au
   passage suivant — c'est ce qui repliait « Comment faire » dès qu'une autre
   carte apparaissait.

   L'état vit donc ici, par identifiant stable, jamais par rang ni par texte :
   - carte fixe : son nom déclaré (`expeditions`, `journee`…), le même sur
     toutes les planètes ;
   - carte dynamique : `missionKey()`, ce qui définit la recommandation
     (type, règle, planète, cible) et rien de ce qui bouge sans elle ;
   - section : `{carte}.{section}`, ex. `…:2-430-16.comment-faire`.
   Le tout est propre au poste : chrome.storage.local, hors de S (qui part dans
   save.json) et hors de la synchro. boot.js le lit avant le premier rendu,
   sinon le panneau s'ouvrirait fermé puis se rouvrirait.
   Seul un clic du joueur écrit : une ouverture forcée par une alerte passe par
   `force`, qui ne touche pas au choix enregistré. */
const UI_GARDE_MS = 7*24*3600e3;
/* Une date de dernière apparition se réécrit au plus une fois l'heure : le
   panneau se redessine toutes les 30 s, et l'âge ne compte qu'en jours. */
const UI_VU_PAS_MS = 3600e3;
export const UI = {etats: {}, vus: {}};
/* ENH-302 marquait dans le store les lignes ouvertes par l'arrivée ; ENH-410
   l'a remplacé. Une marque restée d'une version d'avant s'efface. */
const AUTO = 'auto>';
var uiT = 0;
/**
 * Oublie les cartes dynamiques disparues depuis plus de sept jours, avec leurs
 * sections. Une carte revenue entre-temps a vu sa date rafraîchie : elle reste.
 * @returns {boolean} vrai si quelque chose a été effacé
 */
export function uiPurge(now){
  let n = 0;
  for(const [k, iso] of Object.entries(UI.vus)){
    if(now - Date.parse(iso) <= UI_GARDE_MS) continue;
    delete UI.vus[k]; n++;
    for(const e of Object.keys(UI.etats)) if(e === k || e.startsWith(k + '.')) delete UI.etats[e];
  }
  return n > 0;
}
/** Écrit le store tout de suite. */
export function uiEcrit(){
  clearTimeout(uiT); uiT = 0;
  if(typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  try{ const r = chrome.storage.local.set({uiState: Object.assign({}, UI.etats), uiSeen: Object.assign({}, UI.vus)}); if(r && r.catch) r.catch(e=>console.error('Copilote : affichage des cartes non enregistré', e)); }
  catch(e){ console.error('Copilote : affichage des cartes non enregistré', e); }
}
/* Trois clics d'affilée ne font qu'une écriture. */
function uiPlusTard(){ clearTimeout(uiT); uiT = setTimeout(uiEcrit, 300); }
/**
 * Ouvert ou fermé, au moment du rendu.
 * @param {string} id identifiant stable de la carte ou de la section
 * @param {boolean} def l'état par défaut déclaré, pour une carte jamais touchée
 * @param {boolean} [force] une alerte critique l'ouvre, sans rien enregistrer
 */
export function uiOuvert(id, def, force){
  if(force) return true;
  const v = UI.etats[id];
  return v ? v === 'open' : !!def;
}
/** Le choix du joueur, au clic. */
export function uiNote(id, ouvert){ noteEtat(id, ouvert); uiPlusTard(); }
function noteEtat(id, ouvert){ UI.etats[id] = ouvert ? 'open' : 'closed'; }
/** Une carte dynamique vient d'être dessinée : sa date de dernière apparition avance. */
export function uiVu(key){
  const now = Date.now(), d = UI.vus[key];
  if(d && now - Date.parse(d) < UI_VU_PAS_MS) return;
  UI.vus[key] = new Date(now).toISOString(); uiPlusTard();
}
/** « Réinitialiser l'affichage des cartes » : chaque carte reprend son défaut. */
export function uiReset(){ UI.etats = {}; UI.vus = {}; uiEcrit(); }
/** L'attribut `open` d'un <details>, lu dans le store. */
export function fold(name, def, force){ return uiOuvert(name, def, force) ? ' open' : ''; }
/**
 * Une carte titrée, repliable (ENH-75) : le titre ouvre et ferme, l'état se
 * retient par `cle`. Une carte qui porte un critique ne part pas fermée, et
 * fermée elle montre son compteur, de la couleur du plus grave.
 * @param {string} cle clé de repli
 * @param {string} titre HTML du titre
 * @param {string} corps HTML du contenu
 * @param {{ouvert?:boolean, resume?:{count:number,maxLevel:string}|null, pliable?:boolean, note?:string}} [o]
 *   `pliable` : la carte reste repliable même quand elle est seule dans son onglet
 */
export function carteHtml(cle, titre, corps, o = {}){
  const r = o.resume, crit = r && r.maxLevel === 'crit';
  const cpt = r && r.count ? ` <span class="cpt ${r.maxLevel || 'info'}">(${r.count})</span>` : '';
  return `<details class="card${o.pliable ? ' pliable' : ''}"${fold(cle, !!o.ouvert || !!crit)}><summary data-fold="${esc(cle)}">${titre}${o.note || ''}${cpt}</summary>${corps}</details>`;
}

/* ---------- disposition des cartes : empilées ou en onglets ---------- */
/* Aujourd'hui empile ses cartes, et il faut défiler pour retrouver la bonne.
   Le joueur peut préférer les ranger en onglets — une carte à la fois, avec la
   barre de la section Outils. Les cartes, elles, ne savent pas comment elles
   sont montrées : chacune se déclare (identifiant, titre, fixe ou non, ce
   qu'elle contient) et c'est le conteneur qui les empile ou les range.
   Le mode suit le joueur d'un poste à l'autre (chrome.storage.sync) ; l'onglet
   choisi reste sur la machine (chrome.storage.local), comme l'état des volets. */
/* `var` : header() peut s'exécuter avant que ces lignes soient atteintes.
   ENH-54 : les onglets deviennent le défaut. Seul un joueur qui a choisi
   « empilé » (la valeur est alors écrite dans chrome.storage.sync) le garde ;
   qui n'avait jamais touché au réglage passe en onglets. */
export var cardMode = (typeof window !== 'undefined' && window.__cardLayout === 'stacked') ? 'stacked' : 'tabs';
/** Vue → onglet choisi par le joueur. Seul un clic l'écrit (ou le passage
    d'empilé à onglets, qui retient la carte qu'il lisait). */
export var cardTabs = (()=>{
  const w = typeof window !== 'undefined' ? window.__cardTab : null;
  if(w && typeof w === 'object') return {...w};
  try{ const v = JSON.parse(LS.getItem(KEY+'-cardTab') || 'null'); if(v && typeof v === 'object') return v; }catch(e){}
  return {};
})();
/** Vue → onglet où une alerte critique a fait basculer. Il passe devant le
    choix du joueur tant que sa carte existe, et s'efface au premier clic :
    l'alerte finie, le joueur retrouve son onglet, pas le premier venu. */
export var cardForce = {};
/** Vue → onglet réellement affiché au dernier passage. */
var cardAffiche = {};
/** Les alertes critiques déjà traitées dans cette session du panneau : une
    même alerte ne fait basculer qu'une fois, même si le joueur revient sur
    son onglet. */
var cardCritVus = new Set();
/** Ce que les cartes calculées au rafraîchissement disent contenir. */
export var RESUMES = {};
const NIVEAU_RANG = {crit:3, imp:2, info:1};
/** Le niveau d'un élément : rouge (critique), orange (important), gris (conseil). */
function niveauDe(sev){ return sev === 'bad' ? 'crit' : sev === 'warn' ? 'imp' : 'info'; }
/** Ce qui identifie une alerte sans ses montants : un stock qui grossit ne
    fait pas une nouvelle alerte. */
function critCle(s){ return String(s || '').replace(/[\d\s.,:%]+/g, ' ').trim(); }
/**
 * Le résumé d'une carte, pour son onglet.
 * @param {{sev?:string, key?:string}[]} items les éléments de la carte
 * @param {string} cardId la carte, préfixe des clés d'alerte critique
 * @returns {{count:number, maxLevel:string|null, critiques:string[]}}
 */
export function resumeDe(items, cardId){
  let max = null; const critiques = [];
  for(const x of items){
    const n = niveauDe(x.sev);
    if(!max || NIVEAU_RANG[n] > NIVEAU_RANG[max]) max = n;
    if(n === 'crit' && x.key) critiques.push(cardId + ':' + critCle(x.key));
  }
  return {count: items.length, maxLevel: max, critiques};
}
/**
 * Le résumé d'une carte qui ne compte que ce qui se fait maintenant (ENH-279) :
 * le chiffre et la couleur viennent des seuls éléments `aFaire`, l'onglet
 * existe tant que la carte montre quelque chose, même pour information.
 * @param {{sev?:string, key?:string, aFaire?:boolean}[]} items les éléments de la carte
 * @param {string} cardId la carte, préfixe des clés d'alerte critique
 * @returns {{count:number, total:number, maxLevel:string|null, critiques:string[]}}
 */
export function resumeAFaire(items, cardId){
  return Object.assign(resumeDe(items.filter(x => x.aFaire), cardId), {total: items.length});
}
/* ---------- une seule planète ouverte (ENH-410) ----------
   Demande de Wilfried (2026-12-08) : en arrivant sur une planète, chaque liste
   n'ouvre que sa ligne et ferme toutes les autres, même celles qu'il avait
   ouvertes à la main ; il rouvre le reste à la volée. Ça remplace ENH-302, où
   une ligne ouverte à la main restait ouverte et où toute planète qui avait
   quelque chose à faire s'ouvrait : huit lignes dépliées, la liste se lisait
   en plusieurs écrans.
   « Arriver », c'est voir la planète du jeu changer, ou rouvrir le panneau.
   La remise se fait ligne par ligne, au premier dessin qui suit l'arrivée :
   une liste d'un onglet fermé se remet quand on l'ouvre, et un clic du joueur
   après ce dessin tient jusqu'à l'arrivée suivante. */
let _cur = null;
const _remises = new Set();
/** Vrai si la planète du jeu est connue ; une arrivée oublie les remises faites. */
function planeteChangee(){
  if(S.cur == null) return false;
  const cur = String(S.cur);
  if(cur === _cur) return true;
  _cur = cur; _remises.clear();
  for(const k of Object.keys(UI.etats)) if(k.startsWith(AUTO)) delete UI.etats[k];
  return true;
}
/**
 * La première fois qu'une ligne ou un volet se dessine depuis l'arrivée, il
 * prend l'état voulu, en le notant comme un clic.
 * @param {string} k clé de repli
 * @param {boolean} ouvert
 */
function remiseALArrivee(k, ouvert){
  if(!planeteChangee() || _remises.has(k)) return;
  _remises.add(k);
  const v = ouvert ? 'open' : 'closed';
  if(UI.etats[k] !== v){ UI.etats[k] = v; uiPlusTard(); }
}
/**
 * La planète ouverte dans le jeu, ou null. Sur une lune, sa planète : sa
 * ligne est la seule qui la montre.
 */
export function planeteDuJeu(){
  if(S.cur == null) return null;
  const cur = String(S.cur);
  return (S.planets || []).find(p => (p.gid != null && String(p.gid) === cur) || (p.lune && p.lune.gid != null && String(p.lune.gid) === cur)) || null;
}
/**
 * La planète dont la ligne s'ouvre, dans une liste où seules certaines
 * planètes ont quelque chose (Maintenant, Expéditions) : celle du jeu si elle
 * y est, sinon la première. Sans elle, une planète calme laisserait toute la
 * liste fermée, et le panneau ne montrerait plus rien à faire.
 * @param {Object[]} ps les planètes qui ont du contenu, dans l'ordre de la liste
 */
export function teteDe(ps){
  const ici = planeteDuJeu();
  return ps.includes(ici) ? ici : (ps[0] || null);
}
/* ---------- une planète à la fois (ENH-475, ENH-483) ----------
   Une liste de planètes se lit une planète à la fois : ‹ et › passent à la
   voisine, ▾ ouvre la liste, et une rangée de points dit combien il y a à
   faire sur chacune. Choix de Wilfried (2026-12-10) : le choix est commun à
   toutes les pages ; c'est la planète du jeu au départ et à chaque arrivée.
   « Toutes les planètes » rend la liste complète. */
let choixPl = null, choixIci;
try{ choixPl = LS.getItem(KEY + '-planete'); if(choixPl == null) choixPl = LS.getItem(KEY + '-defpl'); }catch(e){}
/**
 * Retient la planète choisie pour tout le panneau.
 * @param {string} id l'id local de la planète, '' pour toutes
 */
export function poseChoixPlanete(id){
  choixPl = id || '';
  try{ LS.setItem(KEY + '-planete', choixPl); }catch(e){}
}
/** L'id choisi ('' : toutes, null : jamais choisi) ; à l'arrivée sur une autre planète du jeu, le choix la suit. */
export function choixPlaneteBrut(){
  const ici = planeteDuJeu(), idIci = ici ? ici.id : null;
  if(choixIci !== undefined && idIci && idIci !== choixIci && choixPl) poseChoixPlanete(idIci);
  choixIci = idIci;
  return choixPl;
}
/** Ouvre la ligne de planète d'un HTML rendu par `lignePlanete`. */
export function ligneOuverte(h){ return h.replace(/^(\s*<details\b[^>]*?)(\s+open)?>/, '$1 open>'); }
/**
 * La ligne ‹ planète ▾ › et ses points, et la planète à montrer.
 * @param {Object[]} ps les planètes proposées, dans l'ordre de la liste
 * @param {(p:Object)=>{n?:number, crit?:boolean, ok?:boolean, txt?:string, long?:string}} info
 *   ce que dit chaque planète : `n` à faire, `crit` un critique, `ok` faux
 *   cercle le point, `txt` le résumé de la ligne, `long` celui du survol
 * @param {{tous?:string}} [o] `tous` : le résumé de « Toutes les planètes »
 * @returns {{p:Object|null, barre:string}} `p` null : toutes
 */
export function choixPlanete(ps, info, o = {}){
  if(ps.length < 2) return {p: ps[0] || null, barre: ''};
  const brut = choixPlaneteBrut();
  const p = brut === '' ? null : ps.find(x => x.id === brut) || teteDe(ps);
  const is = ps.map(info), i = ps.indexOf(p);
  const pc = x => { const h = planetHue(planetRef(x)); return h == null ? '' : ` style="--pc:var(--p${h})"`; };
  const etat = y => `<span class="et ${y.crit || y.ok === false ? 'ko' : 'ok'}">${esc(y.txt || '')}</span>`;
  const tous = esc(o.tous || '');
  const cur = i < 0 ? `<span class="nm">Toutes les planètes</span><span class="et">${tous}</span>`
    : `<span class="nm">${esc(p.name)}</span><span class="co">${esc(p.coords || '')}</span>${etat(is[i])}`;
  const prev = i < 0 ? ps[ps.length - 1] : ps[(i - 1 + ps.length) % ps.length];
  const next = i < 0 ? ps[0] : ps[(i + 1) % ps.length];
  const liste = `<button type="button" class="defnav-opt" data-defpl="" aria-pressed="${i < 0}"><span class="nm">Toutes les planètes</span><span class="et">${tous}</span></button>`
    + ps.map((x, k) => `<button type="button" class="defnav-opt" data-defpl="${esc(x.id)}" aria-pressed="${k === i}"${pc(x)}><span class="pt"></span><span class="nm">${esc(x.name)}</span><span class="co">${esc(x.coords || '')}</span>${etat(is[k])}</button>`).join('');
  const point = (x, k) => { const y = is[k];
    return `<button type="button" data-defpl="${esc(x.id)}" class="${[k === i ? 'on' : '', y.ok === false ? 'ko' : '', y.crit ? 'crit' : '', y.n ? 'nb' : ''].filter(Boolean).join(' ')}"${pc(x)} title="${esc(`${x.name} ${x.coords || ''} · ${y.long || y.txt || ''}`)}" aria-label="${esc(x.name)}">${y.n ? y.n : ''}</button>`; };
  const barre = `<div class="defnav">
      <button type="button" class="defnav-ar" data-defpl="${esc(prev.id)}" title="${esc(prev.name)}" aria-label="Planète précédente : ${esc(prev.name)}">‹</button>
      <details class="defnav-cur"${i < 0 ? '' : pc(p)}><summary>${cur}<span class="dd">▾</span></summary><div class="defnav-liste" role="listbox" aria-label="Quelle planète">${liste}</div></details>
      <button type="button" class="defnav-ar" data-defpl="${esc(next.id)}" title="${esc(next.name)}" aria-label="Planète suivante : ${esc(next.name)}">›</button>
    </div>
    <div class="defnav-pts">${ps.map(point).join('')}</div>`;
  return {p, barre};
}
/**
 * Une liste de planètes, une planète à la fois : la ligne de choix, puis la
 * ligne de la planète choisie, ouverte, les autres masquées ; « Toutes » : la
 * liste complète.
 * @param {string} cle le préfixe des clés de repli (Tout ouvrir / Tout fermer)
 * @param {Object[]} ps les planètes de la liste
 * @param {(p:Object)=>string} ligne le HTML de la ligne d'une planète
 * @param {Parameters<typeof choixPlanete>[1]} info
 * @param {{tous?:string, menu?:string}} [o] `menu` : ce que plierTout pose à gauche
 */
export function unePlanete(cle, ps, ligne, info, o = {}){
  const {p, barre} = choixPlanete(ps, info, o);
  if(!p || ps.length < 2) return barre + plierTout(cle, ps.length, o.menu) + ps.map(ligne).join('');
  /* Les autres lignes restent écrites, masquées : ce qu'elles portent reste
     dans la page (chiffres, cartes retenues), seul l'œil n'en voit qu'une. */
  return barre + (o.menu ? plierTout(cle, 1, o.menu) : '')
    + ps.map(x => x === p ? ligneOuverte(ligne(x)) : ligne(x).replace(/^(\s*<details\b[^>]*?)>/, '$1 hidden>')).join('');
}
/**
 * Un volet hors liste de planètes (les réglages d'Expéditions) : fermé à
 * chaque arrivée, comme les lignes qui ne sont pas la planète du jeu.
 * @param {string} k clé de repli
 */
export function foldVolet(k){
  remiseALArrivee(k, false);
  return fold(k, false);
}
/**
 * L'attribut `open` d'une ligne de planète : `fold`, plus l'ouverture à
 * l'arrivée sur la planète. Toutes les listes de planètes passent par ici,
 * pour que changer de planète se voie partout pareil.
 * @param {string} k clé de repli, `<liste>:<id de la planète>`
 * @param {Object} p la planète
 * @param {boolean} def ouverte par défaut
 * @param {boolean} [force] une alerte critique la garde ouverte
 */
export function foldPlanete(k, p, def, force){
  remiseALArrivee(k, p === planeteDuJeu());
  return fold(k, def, force);
}
/**
 * « Tout ouvrir » et « Tout fermer », en tête d'une liste de planètes : huit
 * clics pour replier huit lignes, c'était le seul moyen.
 * @param {string} cle le préfixe des clés de repli de la liste
 * @param {number} n combien de lignes : sous deux, la barre ne sert à rien
 * @param {string} [menu] ce que la liste pose à gauche sur la même ligne (les
 *   filtres de Conseils), pour ne pas en coûter une de plus
 */
export function plierTout(cle, n, menu = ''){
  if(!(n > 1)) return menu ? `<div class="row plier-tout">${menu}</div>` : '';
  return `<div class="row plier-tout">${menu}<button class="btn sm ghost" data-plier="${esc(cle)}" data-sens="open">Tout ouvrir</button><button class="btn sm ghost" data-plier="${esc(cle)}" data-sens="closed">Tout fermer</button></div>`;
}
/**
 * Ouvre ou ferme d'un coup les lignes d'une liste de planètes, et l'enregistre
 * comme un clic sur chacune.
 * @param {Element} racine où chercher les lignes
 * @param {string} cle le préfixe des clés de repli de la liste
 * @param {boolean} ouvert
 * @returns {number} combien de lignes ont été touchées
 */
export function plierLesLignes(racine, cle, ouvert){
  const cles = new Set(S.planets.map(p => `${cle}:${p.id}`));
  let n = 0;
  for(const sm of racine.querySelectorAll('summary[data-fold]')){
    if(!cles.has(sm.dataset.fold)) continue;
    const d = sm.parentElement;
    if(d.hidden) continue;
    d.open = ouvert;
    noteEtat(sm.dataset.fold, ouvert);
    n++;
  }
  /* Huit lignes, une seule écriture du store. */
  if(n) uiPlusTard();
  return n;
}
/**
 * Une planète sur sa ligne repliable, au format d'Empire et du plan de la
 * nuit (ENH-265) : nom à la couleur de sa pastille, coordonnées, un résumé qui
 * se lit replié, et le nombre de ce qui s'y fait maintenant. Les onglets
 * d'Aujourd'hui (hors Maintenant) se lisent tous ainsi (ENH-279) : on voit
 * d'un coup d'œil sur quelle planète il y a quelque chose.
 * @param {{p:Object, cle:string, resume:string, n:number, crit?:boolean, corps:string, classe?:string, ferme?:boolean, tete?:boolean}} o
 *   `cle` préfixe la clé de repli ; une planète qui a quelque chose à faire
 *   s'ouvre par défaut, un critique la garde ouverte ; `ferme` : rien dessous,
 *   la ligne reste fermée quoi qu'en dise l'état retenu ; `tete` : la ligne
 *   qui s'ouvre à l'arrivée (voir `teteDe`), la planète du jeu par défaut
 */
/**
 * Les ressources presque pleines d'une planète, pour l'en-tête de sa ligne
 * (ENH-488) : « D 97 % », aux couleurs et aux seuils
 * du résumé d'Empire (règle RES_STORAGE_FULL). Rien tant que tout a de la
 * place, ni pour un stock pas encore relevé.
 * @param {Object} p la planète
 * @returns {string}
 */
export function pleinResume(p){
  if(!p || p.bNeuve || !p.stock || !p.stock.at) return '';
  let prod, stk;
  try{ prod = production(p); stk = stockNow(p); }catch(e){ return ''; }
  const seuilPlein = regleParam('RES_STORAGE_FULL', 'seuil', 0.98), seuilAvertir = regleParam('RES_STORAGE_FULL', 'avertir', 0.9);
  const pleins = [0, 1, 2].map(j => {
    const taux = prod.cap[j] > 0 ? stk[j] / prod.cap[j] : 0;
    if(taux < seuilAvertir) return '';
    const pc = Math.min(100, Math.floor(taux * 100));
    return `<span class="pl-plein ${taux >= seuilPlein ? 'st-bad' : 'st-warn'}" title="${esc(`${['Métal', 'Cristal', 'Deutérium'][j]} à ${pc} % de la capacité`)}">${'MCD'[j]} ${pc} %</span>`;
  }).filter(Boolean);
  return pleins.length ? `<span class="pl-pleins">${pleins.join('')}</span>` : '';
}
export function lignePlanete(o){
  const p = o.p, hue = planetHue(planetRef(p));
  const cpt = o.n ? `<span class="pl-afaire${o.crit ? ' crit' : ''}" title="${esc(`${o.n} à faire maintenant sur ${p.name}`)}">${o.n}</span>` : '';
  const k = `${o.cle}:${p.id}`;
  /* Une ligne fermée faute de contenu est remise quand même : elle s'ouvre
     dès qu'elle a quelque chose à montrer, si elle est en tête. */
  remiseALArrivee(k, o.tete != null ? !!o.tete : p === planeteDuJeu());
  return `<details class="card ligne pl-onglet${o.classe ? ' ' + o.classe : ''}"${hue == null ? '' : ` style="--pc:var(--p${hue})"`}${o.ferme ? '' : fold(k, o.n > 0, !!o.crit)}>
      <summary data-fold="${esc(k)}" class="plsum"><b>${esc(p.name)}</b> <span class="note">${esc(p.coords || '')}</span>${pleinResume(p)}<span class="mono">${esc(o.resume)}</span>${cpt}</summary>
      ${o.corps || ''}
    </details>`;
}
/* La déclaration des cartes, dans l'ordre de la pile. Une carte fixe a
   toujours son onglet ; une carte dynamique n'en a que si elle contient
   quelque chose. `getSummary` dit combien d'éléments et le plus grave. */
export const CARTES = {
  /* Le profil est un réglage : il vit dans l'onglet Mon jeu des Réglages (ENH-75), et
     Maintenant y renvoie tant qu'il n'est pas posé. */
  today: [
    /* Une attaque ou un espionnage entrants : la carte n'existe que tant qu'il y en a. */
    {cardId:'attaque', titre:'Attaque', fixe:false, getSummary:()=>RESUMES.attaque},
    {cardId:'maintenant', titre:'Maintenant', fixe:true, getSummary:()=>RESUMES.maintenant},
    /* ENH-445 : le chemin daté de chaque cible. L'onglet n'existe que s'il y
       a une cible : sans elle, il n'aurait rien à prévoir. */
    {cardId:'prevu', titre:'Prévu', fixe:false, getSummary:()=>RESUMES.prevu},
    /* ENH-419 : ce qui se fait vit dans Maintenant. Conseils (l'ancien onglet
       Alertes) garde ce qui tourne et ce qui se lit pour information, plafonds
       sans remède compris ; Ressources en trop n'a plus d'onglet. */
    {cardId:'alertes', titre:'Conseils', fixe:false, getSummary:()=>RESUMES.alertes},
    {cardId:'securite', titre:'Sécurité', fixe:true, getSummary:()=>RESUMES.securite},
    {cardId:'expeditions', titre:'Expéditions', court:'Expé.', fixe:true, getSummary:()=>RESUMES.expeditions},
  ],
  /* Réglages (ENH-54) : quatre onglets depuis ENH-462 (la défense se règle
     dans son onglet), chacun un groupe de cartes. Toujours en
     onglets, quel que soit le choix d'Aujourd'hui (voir VUES_ONGLETS). */
  /* Empire : l'état des planètes, rien d'autre. La recherche et les niveaux
     visés ont leur onglet, Recherche / Cibles (ENH-75). */
  empire: [
    {cardId:'planetes', titre:'Planètes', fixe:true},
  ],
  settings: [
    {cardId:'jeu', titre:'Mon jeu', fixe:true},
    {cardId:'affichage', titre:'Affichage', fixe:true},
    {cardId:'moteur', titre:'Moteur', fixe:true},
    {cardId:'donnees', titre:'Données', fixe:true},
  ],
};
/* Les vues toujours rangées en onglets : « Empiler les sections » ne vaut que
   pour Aujourd'hui. Treize cartes de réglages empilées, c'est la page qu'on
   ne veut plus. */
export const VUES_ONGLETS = new Set(['settings']);
/* L'onglet ouvert quand le joueur n'en a choisi aucun. Pour Aujourd'hui, ce
   n'est pas le premier : une fois le profil posé, l'onglet Profil n'en montre
   que le résumé, et le joueur vient chercher Maintenant. */
const CARTE_DEFAUT = {today: ()=> 'maintenant'};
/** La vue se range-t-elle en onglets ? */
/* Une vue d'une seule carte n'a pas de barre : Empire n'a plus que Planètes (ENH-75). */
function enOnglets(vue){ return VUES_ONGLETS.has(vue) || (cardMode === 'tabs' && CARTES[vue] && CARTES[vue].length > 1); }
const CPT_TITRE = {crit:'dont au moins un urgent', imp:'dont au moins un important', info:'des conseils'};
/**
 * La barre d'onglets du panneau, la même partout (Outils, cartes en onglets) :
 * `.seg`, qui passe à la ligne quand les onglets ne tiennent pas (ISS-171).
 * @param {Array<[string, string, {count:number, maxLevel:string}?]>} items clé, libellé, compteur
 * @param {string} attr l'attribut qui porte la clé (data-carte-tab)
 * @param {string} sel la clé sélectionnée
 */
export function segTabs(items, attr, sel){
  return items.map(([k, l, n])=>{
    const cpt = n && n.count ? ` <span class="cpt ${n.maxLevel || 'info'}" title="${n.count} élément${n.count>1?'s':''}, ${CPT_TITRE[n.maxLevel || 'info']}">(${n.count})</span>` : '';
    return `<button role="tab" ${attr}="${esc(k)}" aria-selected="${sel===k}">${esc(l)}${cpt}</button>`;
  }).join('');
}
/**
 * Le conteneur des cartes : il les empile, ou les range en onglets.
 * @param {string} vue la vue, clé de CARTES
 * @param {Object<string,string>} html le HTML de chaque carte, par cardId
 */
export function cardLayout(vue, html){
  const tabs = enOnglets(vue);
  const corps = CARTES[vue].map(c=>`<div class="carte" data-carte="${c.cardId}">${html[c.cardId] || ''}</div>`).join('');
  return `<section class="panel${tabs ? ' en-onglets' : ''}" data-disposition="${vue}">${tabs ? '<div class="seg" role="tablist" id="carteTabs" aria-label="Sections"></div>' : ''}${corps}</section>`;
}
export function cartesSection(){ const s = view.querySelector('[data-disposition]'); return s && s.dataset && s.dataset.disposition && CARTES[s.dataset.disposition] ? s : null; }
/** Les cartes qui ont un onglet, avec leur résumé. */
function cartesPresentes(vue){
  return CARTES[vue].map(c=>({c, r:(c.getSummary && c.getSummary()) || null}))
    .filter(({c, r})=>c.fixe || (r && (r.count > 0 || r.total > 0)));
}
/**
 * La carte de la première alerte critique jamais vue, ou null. `vus` est
 * complété au passage : une alerte ne fait basculer qu'une fois par session.
 * Sorti de cartesSync, qui lit le DOM, pour se vérifier sans lui.
 */
function alerteNeuve(presentes, vus){
  let bascule = null;
  for(const {c, r} of presentes) for(const k of (r && r.critiques) || []){
    if(vus.has(k)) continue;
    vus.add(k); if(!bascule) bascule = c.cardId;
  }
  return bascule;
}
/** L'onglet à montrer : la bascule d'alerte d'abord, puis le choix du joueur, puis le défaut de la vue, puis le premier. */
function ongletAffiche(ids, force, choisi, defaut){
  const voulu = force && ids.includes(force) ? force : ids.includes(choisi) ? choisi : defaut;
  return ids.includes(voulu) ? voulu : ids[0];
}
/**
 * Pose l'onglet affiché, la barre et ses compteurs, après chaque rafraîchissement.
 * En mode empilé, elle ne fait que noter les alertes critiques déjà vues.
 */
export function cartesSync(){
  const sec = cartesSection(); if(!sec) return;
  const vue = sec.dataset.disposition, presentes = cartesPresentes(vue), ids = presentes.map(x=>x.c.cardId);
  /* Une alerte critique jamais vue fait basculer sur sa carte, une fois. Vue
     en mode empilé, elle est vue aussi : passer en onglets ne la rejoue pas. */
  const bascule = alerteNeuve(presentes, cardCritVus);
  if(!enOnglets(vue)){ delete cardAffiche[vue]; return; }
  if(bascule) cardForce[vue] = bascule;
  const affiche = ongletAffiche(ids, cardForce[vue], cardTabs[vue], CARTE_DEFAUT[vue] && CARTE_DEFAUT[vue]());
  cardAffiche[vue] = affiche;
  sec.querySelectorAll('.carte[data-carte]').forEach(w=>{
    const on = w.dataset.carte === affiche;
    w.hidden = !on;
    /* Le contenu de l'onglet est toujours déplié, sans toucher à l'état
       enregistré du volet : revenu en mode empilé, la carte retrouve le sien.
       Les sections internes, elles, gardent le leur. */
    const d = carteDetails(w);
    if(on && d && !d.open) d.open = true;
  });
  const bar = sec.querySelector('#carteTabs');
  if(bar){
    /* Le libellé court (ENH-397) : la barre tient sur une ligne, la carte garde son titre entier. */
    const h = segTabs(presentes.map(({c, r})=>[c.cardId, c.court || c.titre, r]), 'data-carte-tab', affiche);
    // réécrite seulement quand elle change : le focus clavier et le défilement de la barre restent
    if(bar.dataset.h !== h){ bar.innerHTML = h; bar.dataset.h = h; }
    if(bascule || bar.dataset.vu !== affiche){
      bar.dataset.vu = affiche;
      const b = bar.querySelector(`[data-carte-tab="${affiche}"]`);
      if(b && b.scrollIntoView) b.scrollIntoView({block:'nearest', inline:'nearest'});
    }
  }
}
/**
 * Le volet qui fait la carte : enfant direct de son enveloppe, ou un cran plus
 * bas quand la carte est dessinée dans un bloc rafraîchi — Alertes vit dans
 * #tdAlerts, que REFRESH réécrit sans toucher à l'enveloppe.
 */
export function carteDetails(w){
  const a = w && w.firstElementChild;
  /* Une carte pliable se replie même seule dans son onglet : Maintenant fermé
     laisse voir Tes priorités juste dessous (ENH-75). */
  if(a && a.tagName === 'DETAILS') return a.classList && a.classList.contains('pliable') ? null : a;
  const b = a && a.firstElementChild;
  return b && b.tagName === 'DETAILS' && b.classList && b.classList.contains('card') && !b.classList.contains('pliable') ? b : null;
}
/** Le joueur choisit un onglet : il est retenu, et la bascule d'alerte s'efface. */
export function carteChoisie(id){
  const sec = cartesSection(); if(!sec) return;
  const vue = sec.dataset.disposition;
  cardTabs[vue] = id; delete cardForce[vue];
  carteRetiens();
  cartesSync();
  if(AU_CHOIX[id]) AU_CHOIX[id]();
}
/* Ce qu'un onglet dessine au moment où il se montre, quand son contenu est
   trop cher pour être recalculé à chaque relevé alors que personne ne le lit
   (l'onglet Prévu, ENH-445). Rempli par la vue qui le possède. */
export const AU_CHOIX = {};
/**
 * L'onglet est-il lu ? Toujours en mode empilé ; en onglets, seulement s'il
 * est celui qui s'affiche.
 * @param {string} vue
 * @param {string} id
 */
export function carteVue(vue, id){
  if(!enOnglets(vue)) return true;
  return (cardAffiche[vue] || cardTabs[vue]) === id;
}
export function carteRetiens(){
  try{
    if(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local){ const r = chrome.storage.local.set({cardTab: cardTabs}); if(r && r.catch) r.catch(()=>{}); }
    else LS.setItem(KEY+'-cardTab', JSON.stringify(cardTabs));
  }catch(e){}
}
/** Le bas de la barre d'onglets collante : ce qui passe dessous n'est pas lu. */
function carteSeuil(){ const n = document.getElementById('tabs'); const r = n && n.getBoundingClientRect ? n.getBoundingClientRect() : null; return r ? r.bottom : 0; }
/** La carte que le joueur lit en mode empilé : la première visible sous la barre. */
export function carteEnHaut(sec){
  const seuil = carteSeuil() + 8;
  for(const w of sec.querySelectorAll('.carte[data-carte]')){
    const el = w.firstElementChild, r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if(r && r.height > 0 && r.bottom > seuil) return w.dataset.carte;
  }
  return null;
}
/* La carte que le joueur lisait, notée quand le défilement se pose. L'en-tête
   ne colle pas en haut : pour atteindre l'interrupteur, le joueur remonte, et
   au moment du clic la carte du haut serait toujours la première. On garde
   donc celle où il s'est arrêté de défiler, pas celles qu'il a traversées. */
export var cardLue = {};
/* ---------- renvois cliquables (ENH-54) ----------
   Le texte du panneau renvoie souvent ailleurs : « Outils › Défense dit, planète
   par planète, ce qui manque », « à changer dans Réglages › Plan du jour ». Le
   joueur devait trouver l'onglet, puis le sous-onglet. Ces renvois deviennent
   des liens, posés sur le texte déjà affiché : une phrase écrite demain avec
   un renvoi sera cliquable sans qu'on y pense. */
const RENVOI_RE = /(Réglages|Outils) › (Plan du jour|Ma journée|Formes de vie|Page du jeu|[A-ZÀ-Ý][a-zà-ÿ]+)/g;
/**
 * La cible d'un renvoi, ou null s'il ne mène nulle part de connu.
 * @param {string} zone « Réglages » ou « Outils »
 * @param {string} nom le nom qui suit le ›
 * @returns {string|null} « settings:jeu », « tools:defense »…
 */
function renvoiCible(zone, nom){
  /* Les noms d'avant ENH-75 restent dans de vieux textes et de vieilles
     habitudes : Défense est devenu un onglet, Cibles s'appelle Pillage. */
  const ancien = {'Défense':'defense', 'Cibles':'tools:explore'};
  if(zone === 'Outils'){ const t = TOOLS.find(([, l])=>l === nom); return t ? 'tools:' + t[0] : ancien[nom] || null; }
  const g = {'Profil':'jeu', 'Plan du jour':'jeu', 'Formes de vie':'jeu', 'Bonus':'jeu', 'Énergie':'jeu',
    'Sécurité':'defense', 'Ma journée':'jeu', 'Défense':'defense', 'Affichage':'affichage', 'Page du jeu':'affichage',
    'Règles':'moteur', 'Sauvegarde':'donnees', 'Version':'donnees'}[nom];
  // ENH-462 : la défense se règle dans son onglet, plus dans les Réglages.
  if(zone === 'Réglages' && g === 'defense') return 'defense';
  return zone === 'Réglages' && g ? 'settings:' + g : null;
}
/** Pose les liens de renvoi dans le texte affiché sous `root`. */
export function lierRenvois(root){
  if(!root || typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') return;
  const w = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  for(let n = w.nextNode(); n; n = w.nextNode()){
    RENVOI_RE.lastIndex = 0;
    // Pas dans ce qui se clique déjà, ni dans un résumé de volet (le clic l'ouvrirait).
    if(RENVOI_RE.test(n.nodeValue) && !(n.parentElement && n.parentElement.closest('a,button,summary,option,select,textarea'))) nodes.push(n);
  }
  for(const n of nodes){
    const txt = n.nodeValue, frag = document.createDocumentFragment();
    let last = 0, m;
    RENVOI_RE.lastIndex = 0;
    while((m = RENVOI_RE.exec(txt))){
      const cible = renvoiCible(m[1], m[2]); if(!cible) continue;
      frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
      const a = document.createElement('a');
      a.href = '#'; a.className = 'renvoi'; a.dataset.aller = cible; a.textContent = m[0];
      frag.appendChild(a); last = m.index + m[0].length;
    }
    if(!last) continue;
    frag.appendChild(document.createTextNode(txt.slice(last)));
    n.parentNode.replaceChild(frag, n);
  }
}
/** Fait défiler la pile jusqu'à une carte, juste sous la barre collante. */
function carteDefile(id){
  const w = view.querySelector(`.carte[data-carte="${id}"]`), el = w && w.firstElementChild;
  const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
  if(r && r.height > 0 && typeof window.scrollBy === 'function') window.scrollBy(0, r.top - carteSeuil() - 8);
}
/**
 * Change de disposition, la retient, et redessine sans recharger. La carte
 * lue passe de l'un à l'autre : empilé → onglets, celle du haut devient
 * l'onglet actif ; onglets → empilé, la pile défile jusqu'à l'onglet actif.
 * @param {string} m 'tabs' ou 'stacked'
 * @param {boolean} [distant] venu d'un autre panneau : rien à réécrire
 */
export function setCardMode(m, distant){
  m = m === 'stacked' ? 'stacked' : 'tabs';
  if(m === cardMode) return;
  /* Une vue toujours en onglets (Réglages, d'où se règle ce choix) ne change
     pas : rien à retenir ni à faire défiler. */
  const sec = cartesSection(), dv = sec ? sec.dataset.disposition : null;
  const vue = dv && !VUES_ONGLETS.has(dv) ? dv : null;
  let cible = null;
  if(vue && m === 'tabs'){
    const haut = cardLue[vue] || carteEnHaut(sec);
    if(haut){ cardTabs[vue] = haut; delete cardForce[vue]; carteRetiens(); }
  } else if(vue) cible = cardAffiche[vue];
  cardMode = m;
  if(!distant) try{ if(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync){ const r = chrome.storage.sync.set({cardLayout: m}); if(r && r.catch) r.catch(syncFailed); } }catch(e){ syncFailed(e); }
  render();
  if(cible) carteDefile(cible);
}

/* ---------- une liste de cartes ----------
   ENH-399 : plus de limite « Afficher : N » ni de « Voir plus ». Les listes
   sont rangées par planète, et une ligne de planète se replie déjà : couper
   en plus chaque ligne ajoutait un réglage et un clic pour rien. */
/**
 * Le HTML d'une liste de cartes `{html, crit}` : les urgentes d'abord, puis
 * les autres dans leur ordre.
 * @param {{html:string, crit?:boolean}[]} cartes
 * @param {string} cls les classes de la liste
 */
export function listeCartes(cartes, cls){
  return `<ul class="${cls}">${cartes.filter(c => c.crit).concat(cartes.filter(c => !c.crit)).map(c => c.html).join('')}</ul>`;
}
/** Réglages › Affichage : la disposition des cartes d'Aujourd'hui. */
export function affichageCard(){
  return carteHtml('reg:affichage', 'Affichage', `
      <div class="bascules">
        ${bascule('sEmpile','data-empile="1"','Empiler les sections', cardMode !== 'tabs', 'Les cartes d\'Aujourd\'hui s\'affichent les unes sous les autres. Décoché, elles se rangent en onglets, une seule affichée à la fois.')}
      </div>`, {pliable:true});
}
/* ---------- la vue ne saute pas ----------
   Le rendu remplace les nœuds : l'ancrage de défilement du navigateur
   (overflow-anchor) perd son ancre avec eux et ne corrige rien. On le fait à la
   main : avant le dessin, la carte que le joueur lit — la plus profonde à
   chevaucher le haut de l'écran, sinon la première en dessous — et sa position ;
   après, la même carte, retrouvée par sa clé, et le défilement corrigé de
   l'écart. Tout en haut de la page on ne corrige rien : ce qui apparaît
   au-dessus doit se voir, comme le fait le navigateur. */
/* L'onglet du dernier dessin : un changement d'onglet n'a rien à garder. */
var vueOnglet = null;
function vueAncre(){
  if(vueOnglet !== tab) return null;
  if(typeof window.scrollBy !== 'function' || !(window.scrollY > 0)) return null;
  const nav = document.getElementById('tabs'), haut = nav && nav.getBoundingClientRect ? nav.getBoundingClientRect().bottom : 0;
  let pris = null;
  for(const el of view.querySelectorAll('[data-ck], details > summary[data-fold]')){
    const r = el.getBoundingClientRect(), id = el.dataset.ck || 'fold:' + el.dataset.fold;
    if(r.height === 0) continue;
    if(r.top <= haut && r.bottom > haut) pris = {id, top:r.top};
    else if(r.top > haut){ if(!pris) pris = {id, top:r.top}; break; }
  }
  return pris && Object.assign(pris, {tab});
}
function vueRecale(a){
  if(!a || a.tab !== tab) return;
  for(const el of view.querySelectorAll('[data-ck], details > summary[data-fold]')){
    if((el.dataset.ck || 'fold:' + el.dataset.fold) !== a.id) continue;
    const d = el.getBoundingClientRect().top - a.top;
    if(Math.abs(d) >= 1) window.scrollBy(0, d);
    return;
  }
}
/** Dessine sans faire bouger la carte lue. */
var vueN = 0;
export function garderVue(fn){
  // render() appelle refresh() : seul le dessin le plus extérieur mesure.
  if(vueN) return fn();
  vueN++;
  let a = null;
  try{ a = vueAncre(); }catch(e){}
  try{ fn(); }
  finally{ vueN--; try{ vueRecale(a); }catch(e){} vueOnglet = tab; }
}
/* Les cinq habillages du panneau. La peau ne change que des couleurs et des
   formes dans `panel.css` : aucune vue n'en sait rien, donc les cinq valent
   pour toutes les pages, écran de relevé et bandeaux compris. */
export const HABILLAGES = {relief:'Relief — sobre (par défaut)', domaine:'Une couleur par page', hud:'Console de bord', arcade:'Arcade', leger:'Léger — sans effets'};
export const habillage = () => HABILLAGES[S.settings.skin] ? S.settings.skin : 'relief';
/* Un outil retiré laisse son nom dans les réglages du joueur : on ne demande à
   VIEWS que ce qu'il sait encore dessiner. */
/* Minuteurs (ISS-72) : sortis d'Aujourd'hui pour que la barre y tienne ;
   les alertes de fin, elles, ne dépendent pas de l'onglet ouvert. */
/* ENH-75 : la Défense est un onglet principal, et « Cibles » devient Pillage
   pour ne plus se confondre avec Recherche / Cibles. */
export const TOOLS = [['explore','Pillage'],['colony','Colonie'],['fleet','Flotte'],['moon','Lune'],['timers','Minuteurs'],['server','Serveur']];
/* ENH-399 : plus de « En savoir plus » nulle part ; une explication longue
   vit derrière un ⓘ (`infoBulle`), comme dans les Réglages (ENH-298). */
