/* ---------- l'en-tête ----------
   La fraîcheur du relevé et le bouton « Actualiser » (`releveAge`,
   `FRAIS_MS`, `majBouton`, `boutonMaj`), le relevé page par page qu'il lance
   (`releveEtapes`, `faitLeReleve`), l'en-tête lui-même (`header`), le choix
   heure locale ou serveur (`setTimeMode`) et l'infobulle posée sur les
   heures écrites (`tagTimes`), et le mode nuit (`modeNuit`, `finDeNuit`).

   Module des vues (issue #49), calé sur ENH-77. `scanEcran` se change par
   `poseScanEcran`, un import ne se réassignant pas. Ce module emprunte encore
   à app.js le rendu et la sauvegarde : ce cycle-là est toléré tant qu'app.js
   existe, et rien n'y est lu au chargement. */
import {
  timeSeen, timeTitle, dur, timeMode, formatTime,
  poseModeHeure
} from '../core/temps.js';
import { S } from '../core/etat.js';
import { esc, planetRef, planetHue } from '../core/format.js';
import { lfAOuvrirCase, lfCost } from '../formes-de-vie/formes-de-vie.js';
import { goUrl, empireUrl } from '../jeu/liens.js';
import { wakeTime, nuitAutoCle, nuitCle } from '../plan/nuit.js';
import { chantierARelire } from '../plan/journee.js';
import { arriveesInconnues } from '../flotte/vaisseaux.js';
import { REGLES, REGLES_ERR } from '../regles/fichier.js';
import { syncFailed, save } from '../synchro/synchro.js';
import { tab, view, habillage, cibleActive, PLUS, RESUMES } from './navigation.js';
import { maxPlanets } from '../colonisation/colonisation.js';
import { toast, render, on } from '../../app.js';

/* ---------- fraîcheur du relevé ---------- */
/* Le copilote ne requête jamais le jeu : il lit la page que le joueur a sous
   les yeux. Les autres planètes datent donc de sa dernière visite. Leur stock,
   lui, ne vieillit pas : la production le fait avancer, borné aux hangars, et
   une cargaison lue se pose à son heure. Le bouton sortait pourtant au bout
   d'une heure (ENH-77), sur l'âge seul, et il fallait le cliquer sans cesse
   alors que rien n'avait changé (ENH-412).
   Il sort désormais sur un fait que le calcul ne sait pas suivre : un combat,
   une soute au contenu inconnu (`arriveesInconnues`), un chantier à recompter,
   une défense jamais lue. L'âge ne compte plus qu'au-delà d'un plafond de
   sûreté — pour ce qui ne laisse aucune trace : le marchand, une annulation,
   un réglage de production changé ailleurs. Le relevé automatique, lui, est
   exclu : Gameforge interdit le rafraîchissement automatique et le polling. */
const FRAIS_MS = 24*3600e3;
/* Les choix du réglage, en minutes. Un ancien réglage (20 à 120 min, quand
   l'âge seul comptait) retombe sur le défaut : le garder ferait ressortir le
   bouton toutes les heures, ce que ce changement retire. */
export const RELEVE_PLAFONDS = [360, 720, 1440, 2880];
/** Le plafond choisi, en ms. */
function releveFraisMs(){ const m = +S.settings.releveFrais; return RELEVE_PLAFONDS.includes(m) ? m * 60e3 : FRAIS_MS; }
/* La durée de confiance, en minutes (demande de Wilfried, 2026-12-10) : au-
   delà, les données ne sont plus sûres. Le bouton sort et Aujourd'hui retire
   ses cartes : en revenant après des heures, il voyait des cartes dont il
   ignorait la date, cliquait, et le jeu disait autre chose. Le relevé reste
   un clic du joueur : rien ne se relit tout seul (règles Gameforge). */
export const RELEVE_CONFIANCE = [30, 60, 120, 240, 360, 720, 1440];
const CONFIANCE_DEFAUT = 30;
function confianceMs(){
  const m = +S.settings.confiance;
  return (RELEVE_CONFIANCE.includes(m) ? m : CONFIANCE_DEFAUT) * 60e3;
}
/**
 * Les données sont-elles trop vieilles pour qu'on s'y fie ?
 * L'âge est celui de la planète lue le moins récemment : une planète relue en
 * passant ne rajeunit pas les autres. Pendant un relevé, la réponse attend sa
 * fin.
 * @returns {{perime:boolean, age:number}}
 */
export function donneesPerimees(){
  const age = releveAge();
  return {perime: !releveEnCours && age > confianceMs(), age};
}
/**
 * Doit-on proposer de relire le jeu ?
 * Une planète jamais relevée compte comme infiniment vieille.
 * Un chantier qui a sorti un lot non recompté, ou une défense jamais lue, le
 * font sortir aussi : c'est le relevé qui les lit. Des cartes « Ouvrir la page
 * Chantier spatial / Défense » le réclamaient, à côté d'un bouton qui le fait
 * (ISS-268).
 * @returns {{sort:boolean, age:number, chantier:string[], defense:string[], arrivees:Array<{p:string, quoi:string, at:number}>, pages?:string[], seulChantier?:boolean}}
 *   `age` : celui de la planète qui fait sortir le bouton par le plafond ;
 *   `arrivees` : les faits inconnus, planète par planète ; `pages` : le relevé
 *   court qui suffit, quand ce ne sont que des faits de stock ou de chantier
 */
function releveARelire(){
  const frais = releveFraisMs(), now = Date.now();
  const lues = S.planets.filter(p => p.gid);
  const chantier = lues.filter(p => chantierARelire(p)).map(planetRef);
  /* Sans la page Défense, `def` reste nul : le plan ne propose ni défense ni
     satellites sur cette planète. */
  const defense = lues.filter(p => p.def == null && (p.b||{}).shipyard >= 1).map(planetRef);
  const arrivees = [];
  for(const p of lues) for(const a of arriveesInconnues(p, now)) arrivees.push({p: planetRef(p), quoi: a.quoi, at: a.at});
  const ages = lues.map(p => p.bNeuve || !(p.stock && p.stock.at) ? Infinity : now - p.stock.at);
  const tropVieux = ages.filter(a => a > Math.min(frais, confianceMs()));
  if(tropVieux.length) return {sort:true, age:Math.max(...tropVieux), chantier, defense, arrivees, manque: bilanManque()};
  /* Un chantier seul se recompte sur ses pages (ISS-268). Un fait de stock,
     lui, demande tout le relevé : borné à Ressources, il laissait les vols,
     les recherches, les installations et les formes de vie vieillir jusqu'au
     plafond, puisque le bouton ne sortait presque plus que pour ces faits. */
  const aLire = chantier.length + defense.length > 0;
  /* Ce que le dernier relevé n'a pas pu lire (ENH-428) : seul, le clic ne
     relit que ces arrêts ; avec autre chose, tout se relit. */
  const manque = bilanManque();
  const seulChantier = aLire && !arrivees.length && !manque.length;
  const seulManque = manque.length > 0 && !aLire && !arrivees.length;
  return {sort: aLire || arrivees.length > 0 || manque.length > 0, age:0, chantier, defense, arrivees, manque,
    pages: seulChantier ? RELEVE_CHANTIER : seulManque ? {arrets: manque} : undefined, seulChantier};
}
/* Les pages qui recomptent un chantier. */
const RELEVE_CHANTIER = ['shipyard', 'defenses'];
/**
 * Les pages que le bouton relira : toutes, ou seulement celles qui suffisent.
 * @returns {string[]|undefined} le filtre de `faitLeReleve`, ou rien pour tout relire
 */
function releveDemande(){
  const ar = releveARelire();
  return ar.pages && (ar.pages.length || ar.pages.arrets) ? ar.pages : undefined;
}
/**
 * L'âge du relevé le plus vieux de l'empire, en ms.
 * Une planète que la liste du jeu vient de révéler porte `bNeuve` : son stock
 * est daté de maintenant, mais ses 500/500/0 sont inventés et aucun de ses
 * niveaux n'est lu. La compter comme fraîche cachait le bouton au moment où il
 * sert le plus — juste après une colonisation.
 * @returns {number} ms depuis la lecture la plus ancienne, énorme si rien n'est lu
 */
function releveAge(){
  /* Seules les planètes que le jeu nomme comptent : une planète que le panneau
     connaît seul ne fait pas étape du relevé, et la compter laissait le bouton
     rouge en permanence — il proposait une relecture qui ne l'aurait jamais
     rajeunie. */
  const ats = S.planets.filter(p => p.gid).map(p => p.bNeuve ? 0 : (p.stock && p.stock.at) || 0);
  return ats.length ? Date.now() - Math.min(...ats) : 0;
}
/* Le relevé ne lit que les tuiles de la page affichée : chaque domaine demande
   donc son arrêt. Le panneau enchaîne les mêmes liens qu'un clic du joueur —
   rien n'est requêté, rien n'est cliqué dans la page du jeu.
   L'ordre est par page et non par planète : le relevé qu'on arrête à moitié
   rend alors un empire cohérent sur ce qu'il a déjà lu — tous les stocks, puis
   toutes les flottes — au lieu de deux planètes complètes et six muettes. Les
   pages viennent donc de la plus volatile à la plus stable. */
/* « resourcesettings » est le paramétrage de la production. Sans cet arrêt, le
   facteur, le revenu de base, le bonus des formes de vie et le compte de
   foreuses ne se rafraîchissaient qu'en ouvrant la page à la main : la carte
   d'une planète annonçait une production bâtie sur une lecture d'il y a des
   jours. */
const RELEVE_PAGES = ['supplies', 'resourcesettings', 'shipyard', 'defenses', 'facilities', 'lfbuildings', 'lfresearch'];
/* Ce que le coucher demande, et rien d'autre : ce qu'il y a au sol, ce qui peut
   le lever, et ce qui est déjà en vol. La page Empire donne le sol et la
   soute de tout l'empire, la Vue d'ensemble ce que le chantier va lever ;
   Ressources et Chantier spatial ne servent qu'en secours (ENH-430). */
export const RELEVE_NUIT = ['empire', 'overview', 'movement', 'supplies', 'shipyard'];
/**
 * La planète d'où part le relevé, et où il ramène : celle que le joueur regarde.
 * `S.cur` se teste avant de chercher — sans lui, l'égalité trouvait la première
 * planète que le jeu ne nomme pas, et le relevé finissait sur une planète sans
 * identifiant, incapable de dire qu'elle était arrivée.
 * @returns {number} un rang de S.planets, celui du départ ou le premier nommé
 */
/**
 * L'adresse du paramétrage de la production, pour une planète.
 * Cette page est la seule du jeu que le copilote ne sait pas nommer : selon la
 * version, elle s'ouvre par `component=` ou par `page=`. On ne devine donc
 * pas — on reprend le lien que la page des ressources affiche et on n'y change
 * que la planète. Tant qu'aucune page ne l'a montré, la forme commune aux
 * autres pages sert de repli.
 * @param {number} pi rang dans S.planets
 * @returns {string|null}
 */
function prodUrl(pi){
  const gid = (S.planets[pi] || {}).gid, repli = () => goUrl('resourcesettings', pi);
  if(!S.prodUrl || !gid) return repli();
  try{ const u = new URL(S.prodUrl); u.searchParams.set('cp', gid); return u.href; }
  catch(e){ return repli(); }
}
function releveDepart(){
  const i = S.cur ? S.planets.findIndex(p=>p.gid===S.cur) : -1;
  if(i>=0) return i;
  return Math.max(0, S.planets.findIndex(p=>p.gid));
}
/* La page de forme de vie et la file qu'elle montre. */
const LF_FILE = {lfbuildings:'lfbuilding', lfresearch:'lfresearch'};
/**
 * La case de cette file que le relevé a le plus besoin d'ouvrir : la première
 * que le panneau ne sait pas encore chiffrer.
 * Le jeu ne donne le prix et la durée que dans le panneau de détail — et il
 * accepte `openTech` dans ses URL, comme le montrent ses propres encadrés de
 * production. Le relevé ouvre donc la case par un lien, sans rien cliquer dans
 * la page. Une seule par passage : la suivante viendra au relevé d'après, et
 * une case chiffrée suffit à faire taire le rappel du panneau.
 * Les cases ne sont connues qu'une fois la page lue : sur un poste neuf, le
 * premier relevé découvre la liste et le deuxième ouvre.
 * @param {object} p planète de S.planets
 * @param {string} file 'lfbuilding' ou 'lfresearch'
 * @returns {string|null} l'identifiant de la case, ou null si tout est chiffré
 */
function lfAOuvrir(p, file, deja){
  const e = Object.entries(p.lf || {}).find(([id,v]) =>
    lfQueue(id) === file && lfAOuvrirCase(v) && !(deja && deja.has(id)));
  return e ? e[0] : null;
}
/* Cases ouvertes au plus sur une page, par relevé : chaque ouverture coûte
   jusqu'à RELEVE_DELAI_CASE. Une par passage laissait la carte « Clique une
   case » des jours durant sur une planète aux douze cases inconnues. */
const lfParPage = () => { const n = Math.floor(+REGLES.lfCasesParReleve); return n >= 1 && n <= 12 ? n : 3; };
/**
 * L'arrêt suivant sur une page de forme de vie qu'on vient de relever : une
 * case encore sans prix, ni ouverte pendant ce relevé (une case que le jeu
 * n'a pas chiffrée à temps ne se redemande pas en boucle), dans la limite de
 * `lfCasesParReleve`. La case se choisit maintenant, pas au départ du relevé :
 * un prix lu sur une planète vaut pour les autres (lfMetEnCommun), et l'arrêt
 * figé d'avance aurait rouvert la même case partout.
 * @param {object} e arrêt de départ, sur cette page et cette planète
 * @param {Set<string>} deja cases déjà ouvertes là pendant ce relevé
 * @returns {object|null} l'arrêt suivant, ou null
 */
function lfEncore(e, deja){
  if(!LF_FILE[e.page] || deja.size >= lfParPage()) return null;
  const p = S.planets.find(x => String(x.gid) === String(e.gid));
  const tuile = p && lfAOuvrir(p, LF_FILE[e.page], deja);
  return tuile ? Object.assign({}, e, {tuile, url: e.url.replace(/&openTech=[^&]*/, '') + '&openTech=' + encodeURIComponent(tuile)}) : null;
}
/**
 * Le second arrêt d'une page de forme de vie, quand ses cases viennent juste
 * d'être lues. La liste des arrêts se fige avant que le relevé commence : sur
 * une installation neuve, aucune case n'est encore connue, donc aucun arrêt ne
 * demandait de prix — le relevé entier passait sans en lire un seul, et il
 * fallait cliquer « Actualiser » une deuxième fois pour que les cartes
 * « Clique une case » s'en aillent. Une fois la page lue, la case à ouvrir est
 * là : on y retourne tout de suite.
 * C'est le premier pas de `lfEncore`, qui ouvre ensuite les suivantes.
 * @param {object} e arrêt qui vient d'être fait
 * @returns {object|null} l'arrêt de rattrapage, ou null s'il n'y a rien à ouvrir
 */
function lfRelance(e){
  return e.tuile ? null : lfEncore(e, new Set());
}
/* ENH-430 : ce que la page Empire donne pour tout l'empire en une page —
   stock, niveaux, flotte, défense, recherches. Ces pages ne servent plus
   qu'en secours, quand la page Empire n'a rien rendu. */
const RELEVE_SECOURS = ['supplies', 'shipyard', 'defenses', 'facilities', 'research'];
/* Les pages lues une fois pour tout l'empire, sur la planète de départ. */
const RELEVE_GLOBALES = new Set(['empire', 'empirelunes', 'research', 'movement']);
/* L'ordre des arrêts : Empire d'abord, puis les files de chaque planète, puis
   ce qui ne se relit que s'il a changé, et les vols pour finir — le dernier
   arrêt est ainsi le plus frais au moment où le panneau se redessine. Page
   par page et non planète par planète : arrêté à moitié, le relevé rend un
   empire cohérent sur ce qu'il a déjà lu. */
const RELEVE_ORDRE = ['empire', 'empirelunes', 'overview', ...RELEVE_PAGES, 'research', 'movement'];
/**
 * Ce paramétrage de production est-il encore celui des niveaux connus ?
 * (ENH-430) Sans signature — lu avant ce relevé, ou jamais —, il se relit.
 * @param {object} p planète de S.planets
 */
function prodAJour(p){
  const r = (S.prod || {})[p.gid];
  return !!(r && r.sig && typeof prodSig === 'function' && r.sig === prodSig(p, S.tech));
}
/**
 * Cette page de forme de vie vaut-elle l'arrêt ? (ENH-430) Oui si une case
 * attend son prix, si ce poste ne l'a jamais lue, ou si sa lecture a passé le
 * plafond de fraîcheur : les niveaux viennent de la page Empire, mais l'état
 * de chaque case (population, prérequis) ne se lit que là.
 * @param {object} p planète de S.planets
 * @param {string} page 'lfbuildings' ou 'lfresearch'
 */
function lfAVoir(p, page){
  if(lfAOuvrir(p, LF_FILE[page])) return true;
  const at = (S.lus || {})[p.gid + '|' + page] || 0;
  /* Le plafond, pas la durée de confiance : relire ces pages à chaque heure
     doublerait le relevé pour l'état de cases qui bouge peu. */
  return Date.now() - at > releveFraisMs();
}
/**
 * Les arrêts du relevé : {gid, page, url, tuile?, global?, secours?}, dans l'ordre.
 * Sans filtre : le relevé « Empire d'abord » (ENH-430). Avec une liste de
 * pages : ces pages-là ; si la liste nomme Empire, les pages qu'elle remplace
 * deviennent son secours au lieu d'arrêts. Avec `{arrets}` : ces arrêts précis.
 * @param {string[]|{arrets:object[]}} [filtre]
 * @param {boolean} [secours] vrai pour bâtir le parcours de secours lui-même
 */
function releveEtapes(filtre, secours){
  /* Les pages de formes de vie n'existent que pour qui en a : sans jamais en
     avoir lu une, le relevé irait attendre quatre secondes devant une page qui
     ne se nomme pas, deux fois par planète. Le panneau demande déjà d'en
     ouvrir une à la main ; après ça, le relevé les prend. */
  /* Deux façons de savoir que ces pages existent, et il suffit de l'une : le
     menu du jeu, qui le dit dès la première page lue — c'est ce qui manquait à
     un second ordinateur, où rien n'a encore été vu — ou une de ces pages déjà
     relevée ici. Le menu ne fait qu'ajouter : s'il changeait de forme un jour,
     le relevé retomberait sur ce qu'il a vu plutôt que de s'arrêter. */
  const avecLf = !!S.lfMenu
    || S.planets.some(p=>Object.keys(p.lfSeen||{}).length || Object.keys(p.lf||{}).length);
  /* Le filtre : des pages (le relevé court d'un chantier), ou les arrêts
     précis qu'un relevé précédent n'a pas pu lire (ENH-428). */
  const arrets = filtre && !Array.isArray(filtre) && Array.isArray(filtre.arrets) ? filtre.arrets : null;
  const liste = arrets ? [...new Set(arrets.map(a => a.page))]
    : Array.isArray(filtre) ? filtre
    : ['empire', 'empirelunes', 'overview', 'resourcesettings', 'lfbuildings', 'lfresearch', 'movement', ...RELEVE_SECOURS];
  const parEmpire = liste.includes('empire') && !secours;
  /* Sans filtre, ce qui ne change pas ne se relit pas : le paramétrage de
     production suit des niveaux que la page Empire donne, et les cases de
     forme de vie se relisent au plafond. */
  const auBesoin = !filtre && !secours;
  const garde = c => liste.includes(c) && (!parEmpire || !RELEVE_SECOURS.includes(c))
    && (avecLf || !c.startsWith('lf'));
  const gardeIci = (c, gid, global) => !arrets || arrets.some(a => a.page === c && (global || a.global || String(a.gid) === String(gid)));
  const i0 = releveDepart(), gid0 = (S.planets[i0]||{}).gid;
  const out = [];
  if(!S.planets.some(p => p.gid)) return out;
  for(const page of RELEVE_ORDRE.filter(garde)){
    if(RELEVE_GLOBALES.has(page)){
      if(!gardeIci(page, gid0, true)) continue;
      /* Les lunes n'ont leur vue que s'il y en a une (ENH-432). */
      if(page === 'empirelunes' && !S.planets.some(p => p.lune)) continue;
      const url = page === 'empire' ? empireUrl(i0)
        : page === 'empirelunes' ? (empireUrl(i0) ? empireUrl(i0) + '&planetType=1' : null)
        : goUrl(page, i0);
      if(!url) continue;
      const e = {gid:gid0, page, url, global:true};
      if(page === 'empire') e.secours = RELEVE_SECOURS.filter(c => liste.includes(c));
      out.push(e);
      continue;
    }
    S.planets.forEach((p,i)=>{
      if(!p.gid || !gardeIci(page, p.gid)) return;
      if(auBesoin && page === 'resourcesettings' && prodAJour(p)) return;
      if(auBesoin && LF_FILE[page] && !lfAVoir(p, page)) return;
      let url = page === 'resourcesettings' ? prodUrl(i) : goUrl(page, i);
      let tuile = null;
      if(url && LF_FILE[page]){
        tuile = lfAOuvrir(p, LF_FILE[page]);
        if(tuile) url += '&openTech=' + encodeURIComponent(tuile);
      }
      if(url) out.push({gid:p.gid, page, url, tuile});
    });
  }
  /* Sans filtre, des pages globales seules ne font pas un relevé : sans
     aucune page de planète, il n'y a rien à faire (serveur inconnu). Un
     relevé ciblé, lui, peut ne viser qu'elles : le bilan qui ne garde que
     les vols ou les lunes faisait sortir le bouton, et le clic ne relisait
     rien (Wilfried, 2026-12-10). */
  if(filtre) return out;
  return out.some(e => !e.global) || out.some(e => e.page === 'empire') ? out : [];
}
/**
 * L'état d'un arrêt du relevé, pour l'écran.
 * Une page muette a coûté le délai entier sans rien apprendre : c'est elle qui
 * fait traîner un relevé, et elle ne se distingue pas d'une page lue si on ne
 * les sépare pas ici.
 * @param {number} i rang de l'arrêt
 * @param {number} fait nombre d'arrêts terminés
 * @param {object} etat compte rendu de l'arrêt, {muet, ms}
 * @returns {'attente'|'encours'|'muet'|'lu'}
 */
export function scanEtat(i, fait, etat){
  if(i === fait) return 'encours';
  if(i > fait) return 'attente';
  return etat && etat.muet ? 'muet' : 'lu';
}
/* Ce que chaque page du relevé rapporte, dit au joueur. */
export const RELEVE_NOMS = {
  supplies:'ressources', resourcesettings:'production', facilities:'installations',
  shipyard:'chantier', defenses:'défense', lfbuildings:'formes de vie',
  lfresearch:'recherche de forme de vie', research:'recherche', movement:'flotte',
  empire:'page Empire', empirelunes:'lunes', overview:'files'
};
/* Vrai pendant que l'écran du relevé tient la place du contenu. Un clic sur un
   onglet le baisse : le joueur reprend la main sans attendre la fin. */
export let scanEcran = false;
export function poseScanEcran(v){ scanEcran = v; }
/* Le temps qu'on laisse à une page pour se dire relevée. */
const RELEVE_DELAI = 4000;
/* Un arrêt qui va chercher le prix d'une case attend deux choses du jeu, pas
   une : la page, puis le panneau de détail qu'il charge à part. Le délai d'une
   page simple ne lui laisse pas le temps — c'est ce qui faisait échouer les
   planètes les plus lentes alors que les autres passaient. */
const RELEVE_DELAI_CASE = 9000;
export let releveEnCours = false;
export let releveFin = null;
/** Réveille le relevé dès que la page visitée a été lue. */
export function releveLu(){ if(releveFin) releveFin(); }
/* Le relevé arrive toutes les cinq secondes depuis la page ouverte : un relevé
   qui tombe pendant la navigation parle encore de la page d'avant. On n'avance
   donc que sur un relevé qui nomme la planète où l'on vient d'aller — et, à
   défaut, au bout de quatre secondes, pour qu'une page muette n'arrête rien. */
/**
 * Cette case est-elle chiffrée, maintenant, sur cette planète ?
 * @param {string} gid planète du jeu
 * @param {string|null} tuile identifiant de case, ou null si l'arrêt n'en demandait pas
 */
function lfChiffree(gid, tuile){
  if(!tuile) return true;
  const p = S.planets.find(x=>x.gid === gid);
  const v = p && (p.lf || {})[tuile];
  return !!(v && v.secs > 0 && lfCost(v, (v.lvl||0)+1));
}
/**
 * Un arrêt du relevé : attend que sa page ait été lue pour sa planète.
 * @param {string} gid planète du jeu
 * @param {string} page page attendue
 * @param {string|null} tuile case de forme de vie à chiffrer, ou rien
 * @returns {Promise<{muet:boolean, ms:number}>}
 */
/**
 * Cette page a-t-elle été lue depuis `t` ? Une page globale (Empire, lunes,
 * vols) vaut pour tout l'empire : sa lecture compte d'où qu'elle vienne. La
 * vue des lunes se note même sous l'identifiant d'une lune, pas sous la
 * planète de son adresse (ENH-432, page enregistrée par Wilfried).
 * @param {string} gid planète de l'arrêt
 * @param {string} page
 * @param {boolean} global
 * @param {number} t heure à dépasser
 * @param {boolean} [strict] vrai : strictement après `t`
 */
function luDepuis(gid, page, global, t, strict){
  const lus = S.lus || {}, ok = v => strict ? v > t : v >= t;
  if(!global) return ok(lus[gid + '|' + page] || 0);
  return Object.keys(lus).some(k => k.endsWith('|' + page) && ok(lus[k] || 0));
}
function relevePas(gid, page, tuile, global){
  return new Promise(res=>{
    /* Ce que l'arrêt a donné : la page a parlé, ou le délai l'a emporté. Un
       relevé lent n'a pas la même cause selon le cas — des pages lentes à
       charger, ou des pages que le copilote attend pour rien — et l'écran le
       montre plutôt que de laisser deviner. */
    const t0 = Date.now();
    const fin = muet=>{ clearTimeout(t); releveFin = null; res({muet, ms:Date.now()-t0}); };
    const t = setTimeout(()=>fin(true), tuile ? RELEVE_DELAI_CASE : RELEVE_DELAI);
    /* La planète seule ne suffit pas : six arrêts de suite la gardent, et le
       battement de la page d'avant ferait avancer le relevé sans rien lire. */
    /* Le prix d'une case arrive après la page : le jeu le charge à part. Un
       arrêt qui part chercher une case attend donc de l'avoir — sinon on
       repartait sur le premier instantané, celui d'avant le prix, et aucune
       case n'était jamais chiffrée. Le délai borne l'attente comme ailleurs. */
    /* Lue pour cette planète depuis le départ de l'arrêt (ENH-428) : la
       dernière page vue (`S.cur`, `S.page`) peut venir de l'onglet du joueur,
       qui parle lui aussi toutes les cinq secondes. */
    /* La page Empire ne compte que notée par le service worker, qui ne la
       note que si elle a rendu ses planètes (ENH-430) : chargée vide, elle
       passerait pour lue. */
    const lue = () => luDepuis(gid, page, global, t0)
      || (!page.startsWith('empire') && String(S.cur) === String(gid) && S.page === page && (S.syncAt || 0) >= t0);
    releveFin = ()=>{ if(lue() && lfChiffree(gid, tuile)) fin(false); };
  });
}
/** La clé d'un arrêt : sa planète, sa page, sa case. */
const cleArret = e => [e.global ? '' : e.gid, e.page, e.tuile || ''].join('|');
/**
 * Le bilan d'un relevé (ENH-428) : le dernier essai de chaque arrêt dit s'il
 * a été lu. Un arrêt muet deux fois manque.
 * @param {Array<{e:object, r:{muet:boolean}}>} essais dans l'ordre
 * @returns {Array<{gid:string, page:string, global:boolean}>}
 */
export function releveManques(essais){
  const dernier = new Map();
  for(const x of essais || []) dernier.set(cleArret(x.e), x);
  return [...dernier.values()].filter(x => x.r && x.r.muet).map(x => ({gid: String(x.e.gid), page: x.e.page, global: !!x.e.global}));
}
/** Les manques du dernier bilan que rien n'a relus depuis. */
function bilanManque(){
  const b = S.releveBilan;
  if(!b || !Array.isArray(b.manque)) return [];
  return b.manque.filter(m => !luDepuis(m.gid, m.page, m.global, b.at, true));
}
/** Les manques dits au joueur, planète par planète. */
function manqueTexte(manque){
  const par = new Map();
  for(const m of manque){
    const p = m.global ? null : S.planets.find(x => String(x.gid) === String(m.gid));
    const nom = p ? planetRef(p) : 'Empire';
    if(!par.has(nom)) par.set(nom, new Set());
    par.get(nom).add(RELEVE_NOMS[m.page] || m.page);
  }
  return [...par].map(([nom, pages]) => `${nom} (${[...pages].join(', ')})`).join(', ');
}
/** Le relevé complet : passe sur chaque page de chaque planète, puis ramène l'onglet. */
export async function faitLeReleve(filtre){
  const etapes = releveEtapes(filtre);
  if(releveEnCours || !etapes.length) return;
  /* Le point de départ se note avant le relevé : chaque page visitée déplace la
     planète courante, et à la fin S.cur serait le dernier arrêt. */
  const depart = releveDepart();
  const debut = Date.now();
  releveEnCours = {fait:0, total:etapes.length, etapes, etats:[], debut}; scanEcran = true; render();
  const essais = [];
  let fini = false;
  /* Un arrêt : la page part dans l'onglet du relevé, et l'on attend qu'elle
     soit lue. Chaque essai est gardé, pour le bilan. */
  const fais = async e => {
    chrome.runtime.sendMessage({type:'scan', url:e.url});
    const r = await relevePas(e.gid, e.page, e.tuile, e.global);
    essais.push({e, r});
    if(releveEnCours){ releveEnCours.etats.push(r); releveEnCours.fait++; render(); }
    return r;
  };
  try{
    for(let i = 0; i < etapes.length; i++){
      if(!releveEnCours) break; // le joueur a rappuyé sur le bouton
      const e = etapes[i];
      if(e.essai) break; // les nouveaux essais viennent après
      /* Le relevé a son propre onglet : l'onglet du joueur ne bouge pas, et il
         n'a plus sa page de jeu qui clignote sous les yeux. */
      const r = await fais(e);
      /* La page Empire n'a rien rendu (ENH-430) : l'ancien parcours prend sa
         place tout de suite, rangé juste après elle. L'arrêt est alors tenu
         pour fait — ses pages de secours sont jugées, et refaites, une à une. */
      if(r.muet && e.page === 'empire' && (e.secours || []).length){
        const sec = releveEtapes(e.secours, true);
        etapes.splice(i + 1, 0, ...sec);
        releveEnCours.total += sec.length; render();
        essais.push({e, r:{muet:false, remplace:true}});
        continue;
      }
      const deja = new Set(e.tuile ? [String(e.tuile)] : []);
      for(let rat; releveEnCours && (rat = lfEncore(e, deja));){
        deja.add(String(rat.tuile));
        /* Rangé juste après son arrêt : l'écran lit les arrêts dans l'ordre où
           ils se font. */
        etapes.splice(++i, 0, rat);
        releveEnCours.total++; render();
        await fais(rat);
      }
    }
    /* Les arrêts muets, une seconde fois (ENH-428) : sans elle, une page
       lente laissait sa planète fausse jusqu'au relevé suivant. */
    for(const m of releveEnCours ? releveManques(essais) : []){
      const e0 = essais.find(x => cleArret(x.e) === [m.global ? '' : m.gid, m.page, x.e.tuile || ''].join('|') && x.r.muet);
      if(!e0 || !releveEnCours) continue;
      const e = Object.assign({}, e0.e, {essai: 2});
      etapes.push(e); releveEnCours.total++; render();
      await fais(e);
    }
    fini = !!releveEnCours;
    /* Chaque page visitée déplace la planète courante du côté du jeu, pour
       l'onglet du joueur aussi : le dernier arrêt le remet où il était. */
    const retour = goUrl('overview', depart);
    if(retour){ chrome.runtime.sendMessage({type:'scan', url:retour}); await relevePas((S.planets[depart]||{}).gid, 'overview'); }
  } catch(e){ console.error('Copilote : relevé interrompu', e); }
  finally{
    chrome.runtime.sendMessage({type:'scanFin'});
    /* Le bilan d'un relevé allé au bout : ce qui manque reste dit, et le
       bouton reste rouge, tant que rien ne l'a relu. Un relevé arrêté par le
       joueur n'en laisse pas : il n'a pas tout tenté. */
    if(fini){
      const manque = releveManques(essais);
      S.releveBilan = {at: Date.now(), debut, total: essais.length, manque};
      save();
      toast(manque.length ? `Relevé incomplet : ${manqueTexte(manque)}` : 'Relevé terminé : tout est relu');
    }
    releveEnCours = null; scanEcran = false; header(); render();
  }
}
/** Le bouton : lance le relevé, ou l'arrête s'il tourne. */
export function boutonMaj(){
  if(releveEnCours){ releveEnCours = null; scanEcran = false; render(); return; }
  faitLeReleve(releveDemande());
}
/* Ce que l'infobulle dit de chaque fait inconnu, et de chaque page relue. */
const ARRIVEE_NOM = {attaque:'attaque', livraison:'livraison sans cargaison lue', pillage:'retour de pillage, butin inconnu',
  recyclage:'retour de recyclage, débris inconnus', 'expédition':'retour d\'expédition, butin inconnu'};
const PAGE_NOM = {supplies:'Ressources', shipyard:'Chantier spatial', defenses:'Défense'};
/* Le bouton du haut : caché tant que le relevé est frais, et le seul moyen
   d'arrêter un relevé en route — à huit planètes il y a cinquante arrêts, et
   le joueur qui change d'avis ne doit pas attendre la fin. */
function majBouton(){
  const b = document.getElementById('majBtn'); if(!b) return;
  const n = releveEtapes().length, ar = n && !releveEnCours ? releveARelire() : {sort:false, age:0};
  b.hidden = !n || (!releveEnCours && !ar.sort);
  /* Rouge tant qu'il est là : ce bouton ne sort que quand le plan se fie à des
     chiffres périmés, et un bouton de la couleur des autres se regarde sans se
     voir. Il n'a rien à signaler le reste du temps — il est caché. */
  b.classList.toggle('bad', !b.hidden);
  if(releveEnCours){
    b.textContent = `Arrêter (${releveEnCours.fait}/${releveEnCours.total})`;
    b.title = "Le relevé passe par chaque page de chaque planète, puis te ramène où tu étais.";
  } else {
    b.textContent = 'Actualiser';
    /* Une planète jamais relevée a un stock daté de zéro : « vieux de 20778j »
       au lieu de dire simplement que rien n'a encore été lu. La synchro, qui
       vivait dans l'en-tête, se lit ici : elle date la page sous les yeux,
       le bouton parle de la planète la moins souvent vue. */
    const vieux = !Number.isFinite(ar.age) || ar.age > 7*864e5 ? 'Relevé jamais fait' : `Relevé vieux de ${dur(ar.age/1000)}`;
    const synchro = S.syncAt ? ` Dernière synchro ${formatTime(S.syncAt)}.` : '';
    /* Le jeu dit ce que son chantier construit, jamais combien : après un lot,
       seule la page relue redonne le compte. Le bouton dit pourquoi il sort,
       puisque ce n'est pas l'âge du stock. */
    const chantier = ar.chantier && ar.chantier.length
      ? `Chantier à recompter (${ar.chantier.join(', ')}) : un lot est sorti, le jeu ne dit pas combien. ` : '';
    const defense = ar.defense && ar.defense.length
      ? `Défense jamais lue (${ar.defense.join(', ')}) : ni défense ni satellites proposés d'ici là. ` : '';
    /* Le fait qui rend le stock faux, planète par planète : le joueur voit
       ce qui s'est passé, pas seulement qu'il faudrait relire. */
    const arr = ar.arrivees && ar.arrivees.length
      ? `Stock à relire : ${ar.arrivees.map(a => `${a.p} (${ARRIVEE_NOM[a.quoi] || a.quoi} à ${formatTime(a.at)})`).join(', ')}. ` : '';
    const manque = ar.manque && ar.manque.length ? `Relevé incomplet : ${manqueTexte(ar.manque)}. ` : '';
    const court = ar.pages && ar.pages.arrets
      ? `Le relevé repasse par ${ar.pages.arrets.length > 1 ? `les ${ar.pages.arrets.length} pages` : 'la page'} qui manque${ar.pages.arrets.length > 1 ? 'nt' : ''}.`
      : ar.pages && ar.pages.length ? `Le relevé repasse par ${ar.pages.map(c => PAGE_NOM[c] || c).join(', ')}.` : '';
    b.title = court
      ? `${manque}${arr}${chantier}${defense}${court}${synchro}`
      : `${manque}${arr}${chantier}${defense}${vieux} : ${n} page${n>1?'s':''} à relire pour tout savoir, ou ouvre la page Empire du jeu, qui les dit toutes.${synchro}`;
  }
}
export function header(){
  majBouton();
  /* Un rules.json illisible ne bloque rien, mais il change ce que le panneau
     sait dire. L'en-tête le portait dans son badge ; le badge parti, un
     bandeau le dit sous l'en-tête, seulement quand il y a lieu. */
  const err = document.getElementById('reglesErr');
  if(err){ err.textContent = REGLES_ERR || ''; err.hidden = !REGLES_ERR; }
  /* Le mode nuit vit dans l'en-tête, à côté de l'engrenage : il tient en une
     icône, et la carte Maintenant n'a plus à le porter. */
  const nb = document.getElementById('nightBtn'), nuit = !!S.day.night;
  nb.textContent = nuit ? '☀️' : '🌙';
  nb.title = nb.ariaLabel = nuit ? 'Mode jour' : 'Mode nuit';
  nb.classList.toggle('primary', nuit);
  nb.classList.toggle('ghost', !nuit);
  /* Le masquage de la page du jeu et la disposition des cartes se règlent une
     fois pour toutes : ils vivent dans les Réglages, plus dans l'en-tête. */
  /* L'engrenage est un onglet comme les autres, hors de la barre : il porte le
     même `data-tab`, donc le même état sélectionné. */
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected', String(cibleActive(b.dataset.tab))));
  menuPlus();
  compteExpedition();
  /* L'habillage et l'onglet courant vivent sur <html> : « une couleur par
     page » lit le second, les trois autres peaux l'ignorent. */
  const r = document.documentElement;
  r.dataset.skin = habillage();
  r.dataset.page = tab;
}
/**
 * Le menu « Plus » (ENH-397) : il prend le nom de la page qu'il a ouverte, et
 * signale un emplacement de planète libre, le seul moment où Colonie sert.
 */
function menuPlus(){
  const btn = document.getElementById('plusBtn'); if(!btn) return;
  const dedans = PLUS.find(([k])=>cibleActive(k));
  btn.setAttribute('aria-selected', String(!!dedans));
  document.getElementById('plusNom').textContent = dedans ? dedans[2] : 'Plus';
  const libres = Math.max(0, maxPlanets() - S.planets.length);
  document.getElementById('plusPt').hidden = !libres;
  const note = document.querySelector('[data-plusnote="tools:colony"]');
  if(note) note.textContent = libres ? `${libres} emplacement${libres > 1 ? 's' : ''} libre${libres > 1 ? 's' : ''}` : '';
}
/** Le compteur d'Expédition (ENH-676) : combien d'envois attendent un clic. */
function compteExpedition(){
  const el = document.getElementById('expoN'); if(!el) return;
  const n = RESUMES.expedition || 0;
  el.hidden = !n; el.textContent = n ? String(n) : '';
  el.title = n ? `${n} expédition${n > 1 ? 's' : ''} peu${n > 1 ? 'ven' : ''}t partir` : '';
}
/** Vrai tant que l'écran du relevé tient la place du contenu. */
export function enScan(){ return !!(scanEcran && releveEnCours); }
/** Change de mode, le retient, et redessine sans recharger. */
export function setTimeMode(m){
  m = m === 'local' ? 'local' : 'server';
  if(m === timeMode) return;
  poseModeHeure(m);
  try{ if(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync){ const r = chrome.storage.sync.set({timeMode: m}); if(r && r.catch) r.catch(syncFailed); } }catch(e){ syncFailed(e); }
  render();
}

/* ---------- le mode nuit ---------- */
/* La question du coucher — alarme « nuit », notification et bandeau — a laissé
   la place au rappel de mise à l'abri (Réglages › Sécurité), qui ne fait
   qu'allumer l'icône. Le mode nuit, lui, reste : il s'allume à la main. */

/**
 * Allume ou éteint la mise à l'abri, et retient jusqu'à quand elle vaut.
 *
 * Sans cet instant, le mode nuit ne s'éteignait qu'au clic : au matin le joueur
 * retrouvait un plan vide et croyait le copilote en panne. Il ne se devine pas
 * au réveil — « il est 7 h » ne distingue pas un réveil d'une absence qui
 * commence, et l'heure de nuit ne dit rien d'une absence de jour. C'est donc
 * l'allumage qui dit sa propre fin, avec le même `wakeTime` qui choisit la
 * vitesse de la flotte : le plan revient quand la flotte revient.
 *
 * Éteindre efface l'heure de retour : elle appartenait à cette absence-là.
 * @param {boolean} on
 */
export function modeNuit(on){
  /* Éteint dans la soirée, il dit « je ne me couche pas encore » : la mise à
     l'abri de cette nuit se tait jusqu'à ce qu'il le rallume (ISS-434). Le
     réveil qui l'éteint au matin tombe hors de la soirée et ne retient rien. */
  S.day.nuitCoupee = on ? null : (S.day.night && nuitCle(Date.now())) || null;
  S.day.night = !!on;
  if(!on) S.day.backHour = null;
  S.day.until = on ? (wakeTime(Date.now()) || 0) : 0;
}

/**
 * Rend le mode jour quand l'instant que la mise à l'abri s'était donné est
 * passé. Appelée au chargement et à chaque battement.
 * @returns {boolean} vrai si le plan vient de revenir
 */
export function finDeNuit(){
  if(!S.day.night) return false;
  /* Une sauvegarde d'avant `until` n'en porte pas : lui en donner un vaut mieux
     que de la laisser en veille pour toujours. */
  if(!S.day.until){ S.day.until = wakeTime(Date.now()) || 0; save(); return false; }
  if(Date.now() < S.day.until) return false;
  modeNuit(false);
  save(); render();
  toast('Mode jour : le plan est revenu');
  return true;
}
/**
 * Le mode nuit qui s'allume seul, `nuitAvance` heures avant le coucher
 * (ENH-77). Une fois par nuit : la nuit est marquée faite dès qu'elle est
 * allumée, à la main ou ici, et un joueur qui l'éteint pour finir sa partie
 * n'a pas à recommencer toutes les trente secondes.
 * Il ne lance pas le relevé du coucher que lance le bouton : ce relevé ouvre
 * des pages du jeu, et rien ne s'ouvre sans un clic du joueur.
 * Appelée à chaque battement (trente secondes), pas au chargement : rouvrir
 * le panneau ne doit pas, à lui seul, basculer le plan sous les yeux.
 * @returns {boolean} vrai s'il vient de s'allumer
 */
export function nuitAuto(){
  const cle = nuitAutoCle(Date.now());
  if(!cle || S.day.nuitAutoFaite === cle) return false;
  S.day.nuitAutoFaite = cle;
  if(S.day.night){ save(); return false; }
  modeNuit(true);
  save(); render();
  toast('Mode nuit activé automatiquement');
  return true;
}
/* Les en-têtes de la grille du relevé : une colonne étroite par page, le nom
   entier reste dans l'infobulle. Les noms complets faisaient déborder la ligne
   (ENH-575). */
const RELEVE_COURTS = {
  supplies:'Ress', resourcesettings:'Prod', facilities:'Inst', shipyard:'Chan',
  defenses:'Déf', lfbuildings:'FdV', lfresearch:'R FdV', research:'Rech',
  overview:'Files', movement:'Flotte'
};
const RELEVE_MARQUES = {attente:'', encours:'\u2026', lu:'\u2713', muet:'\u231b', so:'\u2013'};
const RELEVE_LEGENDE = {attente:'à lire', encours:'en cours', lu:'lu', muet:'muette', so:'sans objet'};
/* Plusieurs arrêts d'une même page pour une planète (une case de forme de vie
   à chiffrer en plus de la page) ne font qu'une case : la moins avancée
   l'emporte, et une page muette ne se laisse pas cacher par sa voisine lue. */
const RELEVE_RANG = {encours:0, muet:1, attente:2, lu:3};
/**
 * La grille de l'écran du relevé (ENH-575) : les pages lues pour tout
 * l'empire à part, puis une ligne par planète et une colonne par page, dans
 * l'ordre où le relevé les visite.
 * @param {object[]} etapes arrêts du relevé, {gid, page, global}
 * @param {object[]} etats comptes rendus des arrêts terminés, {muet, ms}
 * @param {number} fait nombre d'arrêts terminés
 * @returns {{globales:object[], colonnes:string[], lignes:{gid:string, cases:object[]}[]}}
 *   chaque case : {page, etat:'attente'|'encours'|'lu'|'muet'|'so', ms}
 */
export function releveGrille(etapes, etats, fait){
  const cases = new Map(), globales = [], colonnes = [], gids = [];
  etapes.forEach((e, i) => {
    const et = etats[i] || {}, etat = scanEtat(i, fait, et);
    const cle = e.global ? '|' + e.page : e.gid + '|' + e.page;
    let c = cases.get(cle);
    if(!c){
      c = {page:e.page, etat, ms:0};
      cases.set(cle, c);
      if(e.global) globales.push(c);
      else {
        if(!colonnes.includes(e.page)) colonnes.push(e.page);
        if(!gids.includes(e.gid)) gids.push(e.gid);
      }
    } else if(RELEVE_RANG[etat] < RELEVE_RANG[c.etat]) c.etat = etat;
    c.ms += et.ms || 0;
  });
  // l'ordre de la liste du jeu, comme partout ailleurs (ENH-288)
  const rang = gid => { const k = S.planets.findIndex(p => p.gid === gid); return k < 0 ? Infinity : k; };
  gids.sort((a, b) => rang(a) - rang(b));
  const lignes = gids.map(gid => ({gid, cases:colonnes.map(page => cases.get(gid + '|' + page) || {page, etat:'so', ms:0})}));
  return {globales, colonnes, lignes};
}
export const VIEWS_RELEVE = {
/* L'écran du relevé. Il tient la place du contenu tant qu'il tourne : ce que
   le joueur regardait est en train d'être relu, et le voir se recomposer carte
   par carte ne lui apprend rien. Ici il voit ce qui reste à lire. */
scan(){
  const r = releveEnCours || {fait:0, total:0, etapes:[], etats:[], debut:Date.now()};
  const etats = r.etats || [];
  const g = releveGrille(r.etapes || [], etats, r.fait);
  const nom = page => RELEVE_NOMS[page] || page;
  const marque = (c, quoi) => {
    const titre = esc(quoi + ' : ' + ({
      so: 'rien à lire ici', attente: 'à lire', encours: 'en cours de lecture',
      lu: 'lu' + (c.ms ? ` en ${Math.round(c.ms)} ms` : ''),
      muet: `rien n'est revenu, ${Math.round((c.ms || 0) / 1000)} s d'attente pour rien`
    })[c.etat]);
    return `<span class="rel-c ${c.etat}" title="${titre}">${RELEVE_MARQUES[c.etat]}</span>`;
  };
  const globales = g.globales.length ? `<div class="rel-glob">${g.globales.map(c =>
    `<span class="rel-g">${marque(c, nom(c.page))}${esc(nom(c.page))}</span>`).join('')}</div>` : '';
  const tete = g.colonnes.map(page => `<th title="${esc(nom(page))}">${esc(RELEVE_COURTS[page] || nom(page))}</th>`).join('');
  const lignes = g.lignes.map(l => {
    const p = S.planets.find(x => x.gid === l.gid), hue = p ? planetHue(planetRef(p)) : null;
    const n = p ? p.name : l.gid;
    return `<tr${hue == null ? '' : ` style="--pc:var(--p${hue})"`}><th scope="row" title="${esc(n)}">${esc(n)}</th>${l.cases.map((c, j) =>
      `<td>${marque(c, n + ' · ' + nom(g.colonnes[j]))}</td>`).join('')}</tr>`;
  }).join('');
  const grille = g.colonnes.length ? `<div class="tbl-wrap"><table class="rel-grille"><thead><tr><th>Planète</th>${tete}</tr></thead><tbody>${lignes}</tbody></table></div>` : '';
  const legende = `<p class="note rel-leg">${['attente', 'encours', 'lu', 'muet', 'so'].map(e =>
    `<span><span class="rel-c ${e}">${RELEVE_MARQUES[e]}</span>${RELEVE_LEGENDE[e]}</span>`).join('')}</p>`;
  const muets = etats.filter(x => x && x.muet).length;
  const ecoule = Math.max(0, Date.now() - (r.debut || Date.now())) / 1000;
  const reste = r.fait ? ` · encore ~${dur(ecoule / r.fait * (r.total - r.fait))}` : '';
  return `<section class="panel"><div class="card">
    <div class="row spread"><h2>Relevé en cours</h2><span class="pill info">${r.fait} / ${r.total}</span></div>
    <p class="note">Le relevé lit chaque page dans un onglet à lui, ouvert en arrière-plan : ta page de jeu ne bouge pas, tu peux continuer à jouer. Il se referme tout seul à la fin.</p>
    <p class="note">${dur(ecoule)} écoulées${reste}${muets ? ` · <b>${muets} page${muets>1?'s':''} muette${muets>1?'s':''}</b> : rien n'en est revenu` : ''}</p>
    ${globales}${grille}${legende}
    <div class="row mt-2"><button class="btn sm" id="scanStop">Arrêter</button><span class="note">Ce qui est déjà lu reste acquis.</span></div>
  </div></section>`;
},
};
/* ---------- masquer des morceaux de la page du jeu ----------
   Trois interrupteurs indépendants — Masquer la pub, la bannière, le
   chat — rangés dans chrome.storage.sync sous `masque`. C'est masque.js, dans
   la page, qui les applique : il écoute la même clé, donc un changement ici
   se voit dans chaque onglet ouvert, sans recharger. Le panneau n'en garde
   qu'un miroir pour se dessiner.
   Par défaut les trois sont masqués : un choix jamais fait (clé absente)
   vaut « masqué ». Un choix enregistré, lui, n'est jamais réécrit. masque.js
   applique la même règle, sans quoi la page et le panneau se contrediraient. */
export const MASQUE_CLES = ['pub', 'bandeau', 'chat'];
/** Les trois choix ramenés à des booléens : ce qui manque vaut « masqué ». */
export function masqueNorme(m){ const o = {}; for(const k of MASQUE_CLES) o[k] = !m || m[k] === undefined ? true : !!m[k]; return o; }
/* Lu au chargement du module, avant le premier header() : boot.js a posé
   `window.__masque` avant de charger le panneau. */
export let masque = masqueNorme(typeof window !== 'undefined' ? window.__masque : null);
/** Vrai quand les trois sont masqués : le raccourci dit alors « Tout afficher ». */
export function toutMasque(){ return MASQUE_CLES.every(k=>masque[k]); }
/** Ce que fait « Tout masquer » : tout cacher, ou tout rendre si tout l'est déjà. */
export function masqueBascule(m){ const tout = MASQUE_CLES.every(k=>m[k]); return masqueNorme({pub:!tout, bandeau:!tout, chat:!tout}); }
/** Pose un nouveau choix, le retient, et redessine ce qui le montre. */
export function setMasque(m, retenir){
  m = masqueNorme(m);
  if(MASQUE_CLES.every(k=>m[k] === masque[k])) return;
  masque = m;
  if(retenir !== false){
    try{ if(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync){ const r = chrome.storage.sync.set({masque: m}); if(r && r.catch) r.catch(syncFailed); } }catch(e){ syncFailed(e); }
  }
  header();
  // la carte des Réglages porte les cases : elles ne doivent pas mentir
  if(tab === 'settings') view.querySelectorAll('[data-masque]').forEach(el=>{ el.checked = !!masque[el.dataset.masque]; });
  const tb = view.querySelector('[data-masque-tout]');
  if(tb) tb.textContent = toutMasque() ? 'Tout afficher' : 'Tout masquer';
}
/* L'infobulle se pose après coup, sur ce qui est déjà dans la page : les heures
   vivent dans des phrases que esc() traverse, un balisage glissé par
   formatTime y serait échappé. On cherche donc dans les textes les écritures
   que formatTime vient de produire, et on les entoure d'un <time>. */
export function tagTimes(root){
  /* ISS-539 : une racine, ou les seuls morceaux qui viennent de changer.
     Toute la page relue à chaque seconde de compte à rebours, c'était une
     fouille du panneau entier par seconde. */
  const racines = (Array.isArray(root) ? root : [root]).filter(Boolean);
  if(!racines.length || typeof document.createTreeWalker !== 'function' || !timeSeen.size) return;
  const keys = [...timeSeen.keys()].sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'));
  const re = new RegExp('(?<![\\w:])(' + keys.join('|') + ')(?![\\d:])', 'g');
  const todo = [];
  for(const r of racines){
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    /* Le motif d'abord, les parents ensuite : remonter les parents de chaque
       texte coûtait plus que le motif. */
    for(let n; (n = w.nextNode());){
      re.lastIndex = 0;
      if(!re.test(n.nodeValue) || todo.includes(n)) continue;
      if(n.parentElement && !n.parentElement.closest('time.hr,script,style,textarea,input,select,option')) todo.push(n);
    }
  }
  for(const n of todo){
    const f = document.createDocumentFragment(), s = n.nodeValue; let i = 0; re.lastIndex = 0;
    for(let m; (m = re.exec(s));){
      if(m.index > i) f.appendChild(document.createTextNode(s.slice(i, m.index)));
      const el = document.createElement('time'); el.className = 'hr';
      const ms = timeSeen.get(m[1]); el.dateTime = new Date(ms).toISOString(); el.title = timeTitle(ms);
      el.textContent = m[1]; f.appendChild(el); i = m.index + m[1].length;
    }
    if(i < s.length) f.appendChild(document.createTextNode(s.slice(i)));
    n.parentNode.replaceChild(f, n);
  }
}
