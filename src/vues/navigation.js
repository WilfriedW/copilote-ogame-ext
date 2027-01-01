/* ---------- la navigation ----------
   L'onglet affiché (`tab`) et la vue où l'on dessine (`view`) ; ce qui est
   ouvert ou fermé et pour combien de temps (`UI`, `uiOuvert`, `fold`) ; les
   cartes d'une page, en onglets quand elle en a plusieurs (`CARTES`,
   `enOnglets`, `cardLayout`, `cartesSync`) ; les renvois cliquables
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
import { colorie } from './couleurs.js';
import { on } from '../../app.js';

/* ---------- views ---------- */
export const view = document.getElementById('view');
/* ---------- la barre principale (ENH-75, ENH-397, ENH-740) ----------
   Les vues du panneau, et celles que la barre montre : seulement ce que le
   joueur ouvre. Le menu « Plus » d'ENH-397 est parti, il ne rangeait plus que
   des pages jamais ouvertes ; elles s'ouvrent depuis Réglages › Données. La
   barre est écrite d'ici, et nulle part ailleurs : sidepanel.html et le code
   ne peuvent plus diverger. */
export const ONGLETS = [['today','Plan'],['empire','Empire'],['niveaux','Recherche / Cibles'],['defense','Défense'],['expedition','Expédition'],['tools','Outils']];
/* Une entrée : [cible de allerVers, icône, libellé, nom entier s'il est coupé].
   Flotte est une page d'Outils mise devant. Colonie ferme la barre : `header`
   ne la montre que lorsqu'une place de planète est libre. */
export const BARRE = [['today','☀️','Plan'],['empire','🪐','Empire'],['defense','🛡️','Défense'],['tools:fleet','🚀','Flotte'],['expedition','🛰️','Expédition'],['niveaux','🔬','Cibles','Recherche / Cibles'],['tools:colony','🌱','Colonie']];
/* Les pages sorties de la barre (ENH-740). Rangées, pas supprimées : l'autre
   joueur du projet peut s'en servir. */
export const PAGES_RANGEES = [['tools:explore','🎯','Pillage'],['tools:moon','🌙','Lune'],['tools:timers','⏱️','Minuteurs']];
/**
 * Les vues principales dans l'ordre : Outils toujours le dernier, quel que
 * soit l'ordre où la liste est écrite.
 * @param {Array<[string,string]>} [liste]
 */
export function ongletsPrincipaux(liste = ONGLETS){ return [...liste.filter(([k])=>k!=='tools'), ...liste.filter(([k])=>k==='tools')]; }
/* Le compteur d'un bouton : les expéditions qui peuvent partir, les places de planète libres. */
const COMPTEURS = {'expedition':'expoN', 'tools:colony':'coloN'};
/** Le HTML de la barre principale. */
export function barreHtml(){
  return BARRE.map(([k, i, l, entier]) => `<button role="tab" data-tab="${esc(k)}"${entier ? ` title="${esc(entier)}"` : ''}${k === 'tools:colony' ? ' id="coloTab" hidden' : ''}><span class="ico" aria-hidden="true">${i}</span><span class="lib">${esc(l)}</span>${COMPTEURS[k] ? `<span class="tab-n" id="${COMPTEURS[k]}" hidden></span>` : ''}</button>`).join('');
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
/* Rouvert sur une page que la barre ne montre pas, le panneau n'aurait aucun
   onglet allumé (ENH-740). `S.ui.tool` se lit brut : TOOLS n'existe pas encore. */
if(tab === 'tools' && !BARRE.some(([k])=>k === 'tools:' + (S.ui||{}).tool)) tab = 'today';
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

/* ---------- les cartes d'une vue, en onglets ----------
   Une vue de plusieurs cartes les range en onglets, une à la fois ; une vue
   d'une seule n'a pas de barre. Seuls les Réglages ont plusieurs onglets
   depuis que Plan tient sur une page (ENH-678) : le choix « Empiler les
   sections » n'avait plus rien à empiler. L'onglet choisi reste sur la
   machine (chrome.storage.local), comme l'état des volets. */
/** Vue → onglet choisi par le joueur. Seul un clic l'écrit. */
export var cardTabs = (()=>{
  const w = typeof window !== 'undefined' ? window.__cardTab : null;
  if(w && typeof w === 'object') return {...w};
  try{ const v = JSON.parse(LS.getItem(KEY+'-cardTab') || 'null'); if(v && typeof v === 'object') return v; }catch(e){}
  return {};
})();
/** Ce que les cartes calculées au rafraîchissement disent contenir. */
export const RESUMES = {};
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
     dans la page (chiffres, cartes retenues), seul l'œil n'en voit qu'une.
     `data-suite` marque la ligne qui suit sa planète, comme sa lune (ENH-703). */
  return barre + (o.menu ? plierTout(cle, 1, o.menu) : '')
    + ps.map(x => x === p ? ligneOuverte(ligne(x)) : ligne(x).replace(/^(\s*<details\b[^>]*?)>/, '$1 hidden>').replace(/<details data-suite\b/g, '<details data-suite hidden')).join('');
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
  const cles = new Set(S.planets.flatMap(p => [`${cle}:${p.id}`, `${cle}:lune:${p.id}`]));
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
 *   qui s'ouvre à l'arrivée (voir `teteDe`), la planète du jeu par défaut ;
 *   `sous` : le résumé en HTML qui se lit sous le nom tant que la ligne est
 *   fermée, avec un vrai « + » : un clic ailleurs peut ouvrir la seule action
 *   (carteUnique) ; `sobre` : ni son contenu ni un critique ne l'ouvrent, seulement
 *   l'arrivée ou un clic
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
  return `<details class="card ligne pl-onglet${o.classe ? ' ' + o.classe : ''}"${hue == null ? '' : ` style="--pc:var(--p${hue})"`}${o.ferme ? '' : fold(k, !o.sobre && o.n > 0, !o.sobre && !!o.crit)}>
      <summary data-fold="${esc(k)}" class="plsum"><b>${esc(p.name)}</b> <span class="note">${esc(p.coords || '')}</span>${pleinResume(p)}<span class="mono">${esc(o.resume)}</span>${cpt}${o.sous ? `<span class="pl-plus" title="Voir le détail"></span><div class="pl-sous">${o.sous}</div>` : ''}</summary>
      ${o.corps || ''}
    </details>`;
}
/* La déclaration des cartes, dans l'ordre de la pile. Une carte fixe a
   toujours son onglet ; une carte dynamique n'en a que si elle contient
   quelque chose. `getSummary` dit combien d'éléments et le plus grave. */
export const CARTES = {
  /* ENH-678 : une seule page, sans sous-onglets. Maintenant, Conseils et
     Sécurité redisaient les mêmes planètes à trois endroits. */
  today: [
    {cardId:'plan', titre:'Plan', fixe:true},
  ],
  /* Réglages (ENH-54) : quatre onglets depuis ENH-462 (la défense se règle
     dans son onglet), chacun un groupe de cartes. Plus
     d'une carte : la page se range en onglets (voir enOnglets). */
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
/** La vue se range-t-elle en onglets ? */
function enOnglets(vue){ return !!CARTES[vue] && CARTES[vue].length > 1; }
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
/**
 * Ce qui suit chaque dessin : l'onglet affiché et la barre, puis les renvois
 * et les couleurs. ISS-769 : ces deux passes ne vivaient que dans refresh() ;
 * le battement de 30 s et la fin d'un minuteur, qui dessinent sans lui,
 * effaçaient les couleurs de la page.
 */
export function cartesSync(){ poseOnglets(); lierRenvois(view); colorie(view); }
/** L'onglet affiché et la barre. */
function poseOnglets(){
  const sec = cartesSection(); if(!sec) return;
  const vue = sec.dataset.disposition;
  if(!enOnglets(vue)) return;
  const ids = CARTES[vue].map(c => c.cardId), affiche = ids.includes(cardTabs[vue]) ? cardTabs[vue] : ids[0];
  sec.querySelectorAll('.carte[data-carte]').forEach(w=>{
    const on = w.dataset.carte === affiche;
    w.hidden = !on;
    /* Le contenu de l'onglet est toujours déplié, sans toucher à l'état
       enregistré du volet. Les sections internes, elles, gardent le leur. */
    const d = carteDetails(w);
    if(on && d && !d.open) d.open = true;
  });
  const bar = sec.querySelector('#carteTabs');
  if(bar){
    const h = segTabs(CARTES[vue].map(c => [c.cardId, c.titre]), 'data-carte-tab', affiche);
    // réécrite seulement quand elle change : le focus clavier et le défilement de la barre restent
    if(bar.dataset.h !== h){ bar.innerHTML = h; bar.dataset.h = h; }
    if(bar.dataset.vu !== affiche){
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
/** Le joueur choisit un onglet : il est retenu. */
export function carteChoisie(id){
  const sec = cartesSection(); if(!sec) return;
  cardTabs[sec.dataset.disposition] = id;
  carteRetiens();
  poseOnglets();
}
export function carteRetiens(){
  try{
    if(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local){ const r = chrome.storage.local.set({cardTab: cardTabs}); if(r && r.catch) r.catch(()=>{}); }
    else LS.setItem(KEY+'-cardTab', JSON.stringify(cardTabs));
  }catch(e){}
}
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
     habitudes : Défense est devenu un onglet, Cibles s'appelle Pillage, Serveur est une
     carte des Réglages. */
  const ancien = {'Défense':'defense', 'Cibles':'tools:explore', 'Serveur':'settings:donnees'};
  if(zone === 'Outils'){ const t = TOOLS.find(([, l])=>l === nom); return t ? 'tools:' + t[0] : ancien[nom] || null; }
  const g = {'Profil':'jeu', 'Plan du jour':'jeu', 'Formes de vie':'jeu', 'Bonus':'jeu', 'Énergie':'jeu',
    'Sécurité':'defense', 'Ma journée':'jeu', 'Défense':'defense', 'Affichage':'affichage', 'Page du jeu':'affichage',
    'Règles':'moteur', 'Données':'donnees', 'Serveur':'donnees', 'Sauvegarde':'donnees', 'Version':'donnees'}[nom];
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
export const TOOLS = [['explore','Pillage'],['colony','Colonie'],['fleet','Flotte'],['moon','Lune'],['timers','Minuteurs']];
/* ENH-399 : plus de « En savoir plus » nulle part ; une explication longue
   vit derrière un ⓘ (`infoBulle`), comme dans les Réglages (ENH-298). */
