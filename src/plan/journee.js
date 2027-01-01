/* ---------- la journée ----------
   Le moteur du plan du jour : la journée simulée session par session
   (`simulateDay`), les bâtiments choisis (`pickBuildings`, `mineWhy`), la
   prochaine recherche et ce qu'elle rapporte (`nextResearch`, `techWhy`,
   `ROADMAPS`), ce qu'une priorité demande (`prioStep`, `prioBloque`), la
   projection des ressources et le moment où une dépense devient payable
   (`projectResources`, `whenAffordable`, `depensesPayables`), et la défense
   qui absorbe un hangar plein une fois le palier tenu (`defSurplus`, ici
   parce que la journée est seule à la lire et qu'elle tient les refus).

   Module du plan du jour (issue #49). Il emprunte encore à app.js quelques outils
   de planète : ce cycle-là est toléré tant qu'app.js existe, et rien n'y est lu au
   chargement. */
import { luneNomDe } from '../lunes/lunes.js';
import { luneAbrite } from '../lunes/vider.js';
import { planetIndexById } from '../core/planetes.js';
import {
  DEF_ORDER, defRatio, computeDefenseGap, DEF, defPropositions, defPhrase,
  defBloqueTexte, defsAuSol, lotDefReste, sansDefense, lotDefMin
} from '../defense/defense.js';
import { MISSILES, SILO_PLACES, siloVise, interceptionsManquantes, missilesAuSol } from '../defense/missiles.js';
import {
  tournee, hubIndex, centreIndex, POURQUOI_LABO, centreNote, labPlanet,
  labLevel, researchTime, reqOk, laboAccelere
} from '../economie/centre.js';
import {
  addBuilt, mineEnRetard, mineDuGroupeEnRetard, signe, naniteRetard, naniteRentable, robotsOuNanites, laboEnRetard, robotsEnRetard,
  labOkPour, reglesRecherche
} from '../economie/chantiers.js';
import {
  stockNow, production, planeteDurable, boostPct, foreusesFin, mse, NOM_RES, storageNote, upLabel
} from '../economie/production.js';
import { LF_MODE, lfMode } from './place-formes-de-vie.js';
import { remplacementSats, satsReglages, satsTiennent } from './satellites.js';
import { goulotDeut, goulot } from './goulot.js';
import { sousTenue, dessinEnCours, sansTenue } from '../core/tenue.js';
import { rankUpgrades, mineSurBoost, besoinEmpire, VOC_KEYS, VOC_NOM, vocations } from './vocations.js';
import {
  HANGARS, regleActive, regleParam, regleTexte, rangNiveau, constats, repondA, chantierConseille, enCoursPour, convoiSeuils, secoursEnergieMax,
  regle, NIVEAUX, gardeSourceReglages, uneCibleReglages, epargneHorizonH, vagueHeures, lotDefenseHeures, lotDefensePart, previsionnelReglages, ordreChantiers, CAT_FAMILLE, siloReglages, transporteursReglages
} from '../regles/moteur.js';
import { KITS, colShipAt, colSentNow, colBuilt, maxPlanets, coloTarget, coloEnvoi } from '../colonisation/colonisation.js';
import { COL_SHIP_COST, SHIP_COST, shipReqOk, shipTime } from '../flotte/coques.js';
import { S, sample } from '../core/etat.js';
import { fmt, num, planetRef, majus } from '../core/format.js';
import {
  B, B_SHORT, T, levelCost, rangeCost, storageLevelFor, storageCap, SAT_COST,
  satEnergy, energieRequise
} from '../core/formules.js';
import { ecoSpeed, hyperCargoPct, buildTime, API } from '../core/serveur.js';
import { dur, formatTime, jourEnClair } from '../core/temps.js';
import { hangarSiJustifie, debordeTexte, horizonPlein } from '../economie/debordements.js';
import {
  expoFind, expoFleet, EXPO_READ_TTL, expoInFlight, expoCap,
  astroForExpo, expoWanted, expoDuree, expoScore, expoCible
} from '../flotte/expeditions.js';
import { shipStats, flight, shipList, shipCourt, mouvements, fleetSlots, parseC, flotteAuSol } from '../flotte/vaisseaux.js';
import { lfCandidates, lfSuspendu, lfCost, lfCaseQuiMonte, lfPousseePop, lfTropLent } from '../formes-de-vie/formes-de-vie.js';
import { lfTechno } from '../formes-de-vie/cases.js';
import { timerLabel } from '../minuteurs/minuteurs.js';
import { poseHeure, isNight } from './nuit.js';
import { prios, priosLf, prioOf, prioDevant, prioOrdonne, FOCUS, FOCUS_FLOTTE } from './priorites.js';
import { suisChemins } from './derive.js';
import { cheminDe, ensuiteDe } from './chemin.js';
import { poidsCat, catActe, placeProfil } from './profil.js';
import { stationnersEnRoute } from '../flotte/stationner.js';
import { sortisDepuisSol, calendrier, dansFileLue } from '../flotte/file-chantier.js';
import { palierDe, besoinPalier, placePalier, choisirSources, livraisonMode, LIVRAISON, flotteLibre, soutePour, surplusMin, convoiVaut, souteDesConvois } from './palier.js';
import { planetAlerts } from '../../app.js';


/* Les emplacements d'une planète, quand le relevé les a vus et qu'ils tiennent
   debout. Un chiffre aberrant — une parenthèse attrapée ailleurs dans
   l'infobulle — déclarerait une planète pleine et ferait taire le plan dessus :
   on préfère ne rien savoir. Aucune planète d'OGame n'a moins de vingt
   emplacements. */
export function casesSaines(c){
  return !!c && Number.isFinite(c.pris) && Number.isFinite(c.max)
    && c.max >= 20 && c.max <= 1000 && c.pris >= 0 && c.pris <= c.max;
}
/** Emplacements libres, ou null si on ne sait pas. */
export function casesLibres(p){
  return casesSaines(p && p.cases) ? p.cases.max - p.cases.pris : null;
}

/** Ce qui ne va pas sur une planète, maintenant, quoi que fassent ses files.
    Volontairement séparée de pickBuildings : celle-là choisit quoi construire
    et se tait dès qu'une file est occupée ou que des satellites arrivent, ce
    qui est juste pour choisir et faux pour avertir. */
/* Les quatre bâtiments qui engloutissent des ressources sans rien produire, et
   que le classement par amortissement ne proposera donc jamais. Ils sont les
   bons puits pour vider un hangar : chacun sert à quelque chose plus tard — le
   labo aux recherches, les robots et les nanites à la vitesse des chantiers, le
   chantier spatial aux vaisseaux.
   Le Dépôt, le Silo, le Dock et le Terraformeur n'y sont pas : ils coûtent cher
   mais ne servent qu'à un usage précis, et les proposer pour vider un hangar
   ferait dépenser un emplacement de planète pour rien. La Fusion non plus : elle
   mange du deutérium tous les jours, et ce choix-là ne se prend pas pour
   désaturer un stock. Les hangars eux-mêmes sont écartés : c'est eux qu'on
   contourne. */
const PUITS = ['lab', 'robot', 'shipyard', 'nanite'];
/* La règle dont une file vide lit son gain minimal de convoi (ISS-166, ISS-368). */
const GAIN_REGLE = {b:'INST_QUEUE_EMPTY', t:'RECH_LAB_IDLE', lfbuilding:'FDV_QUEUE_EMPTY', lfresearch:'FDV_RESEARCH_IDLE'};
/**
 * Le chantier spatial ne produit rien pendant l'amélioration de l'Usine de
 * nanites ou du Chantier spatial : le jeu refuse défense, satellites et
 * vaisseaux. Sans ce test, le plan proposait « 50 artilleries à ions » sur une
 * planète dont les nanites montaient (ISS-140).
 * @param {object} p planète de la simulation (`bq`, `bqKey`)
 * @param {number} T instant de la session
 * @returns {boolean}
 */
export function chantierBloque(p, T){
  return p.bq > T && (p.bqKey === 'nanite' || p.bqKey === 'shipyard');
}
/**
 * `chantierBloque` lu hors de la simulation, dans les minuteurs : une carte
 * qui se pose maintenant (dépense d'une ressource en trop) lisait les sessions
 * suivantes du plan, Nanites finies, et proposait une défense que le jeu
 * refuse (ISS-500).
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function chantierBloqueLu(p, now = Date.now()){
  return (S.timers || []).some(t => t && !t.done && t.end > now && t.pid === p.id && t.kind === 'b' && (t.k === 'nanite' || t.k === 'shipyard'));
}
/**
 * La file des bâtiments de `p` tourne : un bâtiment lancé (« Lancé » ou file
 * lue dans le jeu). Le jeu n'en prend pas un second (ISS-229, ISS-500).
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function fileBatimentsTourne(p, now = Date.now()){
  return (S.timers || []).some(t => t && !t.done && t.end > now && t.pid === p.id && t.kind === 'b');
}
/**
 * Ce que le jeu lit maintenant : une case de forme de vie monte sur `p`. Elle
 * tient la file des cases (une seule à la fois) et bloque Robots et Nanites
 * (ISS-367). La simulation a `lfOccupe` ; Ressources en trop, qui lit le plan
 * sans simuler, a besoin de l'état lu (ISS-532).
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function caseDeVieMonteLu(p, now = Date.now()){
  return (S.timers || []).some(t => t && !t.done && t.end > now && t.pid === p.id && t.queue === 'lfbuilding');
}
/**
 * Une recherche de forme de vie tourne sur `p`, lue dans le jeu : sa file n'en
 * prend qu'une à la fois, et Ressources en trop reproposait celle qui montait
 * déjà (ISS-564). Les cases de bâtiment ont leur propre file, sauf la case
 * Technologies, que le jeu refuse pendant la recherche (ISS-752).
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function rechercheDeVieTourneLu(p, now = Date.now()){
  return (S.timers || []).some(t => t && !t.done && t.end > now && t.pid === p.id && t.queue === 'lfresearch');
}
/**
 * La case de forme de vie `id` attend-elle la fin de la recherche qui tourne
 * sur `p`, lue dans le jeu ? Seule la case Technologies est concernée
 * (ISS-752).
 * @param {number|string} id identifiant de la case
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function caseBloqueeParRechercheDeVie(id, p, now = Date.now()){
  return lfTechno(id) && rechercheDeVieTourneLu(p, now);
}
/**
 * Les Nanites qui montent sur `p`, lues : le jeu refuse alors toute case de
 * forme de vie (ISS-309), même quand le plan la range dans ses attentes
 * (ISS-532).
 * @param {object} p planète de l'état (`id`)
 * @param {number} [now] instant de lecture
 * @returns {boolean}
 */
export function nanitesMontentLu(p, now = Date.now()){
  return (S.timers || []).some(t => t && !t.done && t.end > now && t.pid === p.id && t.kind === 'b' && t.k === 'nanite');
}
/**
 * L'Usine de nanites en chantier bloque aussi les bâtiments de forme de vie de
 * sa planète : le jeu les refuse jusqu'à la fin de la montée (ISS-309).
 * @param {object} p planète de la simulation (`bq`, `bqKey`)
 * @param {number} T instant de la session
 * @returns {boolean}
 */
export function naniteBloqueLf(p, T){
  return p.bq > T && p.bqKey === 'nanite';
}
/**
 * Le sens inverse de `chantierBloque` : tant que le chantier spatial produit,
 * le jeu refuse d'améliorer l'Usine de nanites et le Chantier spatial (ISS-191).
 * @param {object} p planète de la simulation (`sq`)
 * @param {string} k bâtiment envisagé
 * @param {number} T instant de la session
 * @returns {boolean}
 */
export function chantierOccupe(p, k, T){
  return (k === 'nanite' || k === 'shipyard') && p.sq > T;
}
/**
 * Le pendant d'ISS-309 : tant qu'un bâtiment de forme de vie monte, le jeu
 * refuse d'améliorer l'Usine de robots et l'Usine de nanites de la planète
 * (« Ferme biosphérique est en cours d'extension »), alors que sa file de
 * bâtiments est vide (ISS-367).
 * @param {object} p planète de la simulation (`lfq`)
 * @param {string} k bâtiment envisagé
 * @param {number} T instant de la session
 * @returns {boolean}
 */
export function lfOccupe(p, k, T){
  return (k === 'robot' || k === 'nanite') && !!p.lfq && p.lfq.lfbuilding > T;
}
/** Une recherche tourne-t-elle en ce moment ? Le jeu n'en permet qu'une. */
export function rechercheEnCours(){
  return (S.timers || []).some(t => t.kind === 't' && !t.done && t.end > Date.now());
}
/**
 * Ce qui vide le plus vite la ressource `j` ici, parmi ce qui est payable tout
 * de suite. La plus grosse dépense d'abord.
 *
 * Un hangar plus grand n'est pas la réponse quand le stock est DÉJÀ au plafond.
 * Il met des heures à monter, et la production reste à l'arrêt tout ce
 * temps-là : le hangar se prévoit avant la saturation, il ne la répare pas.
 * Ce qui redémarre la production, c'est dépenser — et dépenser gros, pour que
 * le plafond ne revienne pas dans l'heure.
 *
 * Quatre familles, et chacune a sa raison d'être traitée à part :
 *  - les mines et la centrale passent par `rankUpgrades`, qui sait ce qu'une
 *    montée oblige à payer en centrale ; celles qui en demandent une
 *    (`extraSolar`) sont écartées, le pas réel étant la centrale, pas la mine ;
 *  - les quatre puits de `PUITS` se lisent en direct : aucun ne consomme
 *    d'énergie, donc rien à arbitrer ;
 *  - les cases de forme de vie, par `lfCandidates`, qui tient déjà leurs prix ;
 *  - les recherches, mais seulement depuis la planète du labo — le jeu les paie
 *    là — et seulement si aucune ne tourne, puisqu'il n'en permet qu'une.
 * @param {object} p planète, réelle ou simulée
 * @param {number} j 0 métal, 1 cristal, 2 deutérium
 * @param {number[]} st le stock au sol — `stockNow(p)` sur une vraie planète,
 *   `p.st` sur une copie simulée
 * @returns {{kind:string, what:string, cost:number[], k?:string, lvl?:number}[]}
 *   la plus grosse dépense en premier ; vide quand rien n'est payable
 */
export function depensesPayables(p, j, st){
  const payable = c => c[j] > 0 && [0,1,2].every(i => c[i] <= st[i]);
  const out = [];
  /* Chaque niveau de bâtiment prend un emplacement : sur une planète pleine le
     jeu refuse tout, et un chantier proposé là serait un mensonge. Sans relevé
     des emplacements, `casesLibres` rend null et rien ne change. */
  if(casesLibres(p) !== 0){
    for(const u of rankUpgrades(p))
      if(B[u.key] && !u.extraSolar && payable(u.cost))
        out.push({kind:'b', what:`${B_SHORT[u.key]} ${u.lvl}`, k:u.key, lvl:u.lvl, cost:u.cost});
    for(const k of PUITS){
      if(reqOk(B[k].req, p).length) continue;
      const lvl = (p.b[k] || 0) + 1, c = levelCost(B[k], lvl);
      if(payable(c)) out.push({kind:'b', puits:true, what:`${B_SHORT[k]} ${lvl}`, k, lvl, cost:c});
    }
  }
  /* L'id de la case : sans lui, le constat Stockage plein ne savait pas que
     le jeu refuse un bâtiment de forme de vie pendant la montée des nanites
     (ISS-554), et nommait comme remède une case bloquée. */
  for(const q of ['lfbuilding','lfresearch'])
    for(const c of lfCandidates(p, q))
      if(payable(c.cost)) out.push({kind:'lf', id:c.id, lvl:c.next, what:`${c.nom} ${c.next}`, cost:c.cost});
  const lab = labPlanet();
  if(lab && lab.id === p.id && !rechercheEnCours())
    for(const k of Object.keys(T)){
      if(reqOk(T[k].req, p).length) continue;
      const lvl = (S.tech[k] || 0) + 1, c = levelCost(T[k], lvl);
      if(payable(c)) out.push({kind:'t', what:`${T[k].n} ${lvl}`, k, lvl, cost:c});
    }
  return out.sort((a,b)=>b.cost[j]-a.cost[j]);
}

/* ---------- daily planner ---------- */
/* Ce que chaque recherche rapporte, en une proposition qui se compose : « …, qui
   ajoute 1 % de métal… ». Le joueur voyait « Technologie Énergie 8 » sans rien
   d'autre, donc sans moyen de savoir que c'est un péage ni vers quoi il mène. */
const T_EFFET = {
  energy:    'ouvre les recherches suivantes',
  laser:     'ouvre les recherches suivantes',
  ion:       'ouvre les recherches suivantes',
  hyper:     'ouvre la propulsion hyperespace',
  plasma:    'ajoute 1 % de métal, 0,66 % de cristal et 0,33 % de deutérium sur toutes tes planètes à la fois',
  // Un niveau d'Astrophysique n'ajoute pas une expédition : il faut un carré
  // parfait. Le dire, parce que c'est exactement ce que le joueur croit.
  astro:     'ouvre une planète de plus un palier sur deux ; les expéditions simultanées, elles, n\'augmentent qu\'aux carrés parfaits (9, 16…)',
  computer:  'ajoute un emplacement de flotte par niveau',
  espionage: 'rend les rapports d\'espionnage plus complets',
  combustion:'ajoute 10 % de vitesse aux vaisseaux à combustion, transporteurs compris',
  impulse:   'ajoute 20 % de vitesse aux vaisseaux à impulsion',
  hyperdrive:'ajoute 30 % de vitesse aux vaisseaux à hyperespace',
  irn:       'ajoute les laboratoires de tes autres planètes à la vitesse de recherche',
};
/* Celles-ci ne font rien par elles-mêmes. On les traverse pour trouver la
   destination réelle d'un péage, au lieu de renvoyer le joueur vers un autre
   péage. */
const T_PEAGE = {energy:1, laser:1, ion:1, hyper:1};

/** Vrai si `k` exige `need`, directement ou par ses prérequis. */
function requiresTech(k, need, d){
  const rt = (T[k].req || {}).t || {};
  if(rt[need]) return true;
  return d < 6 && Object.keys(rt).some(x => requiresTech(x, need, d+1));
}
/** Première recherche utile, plus loin dans la feuille de route, qui exige `k`. */
function roadmapGoal(rm, i){
  for(let j = i+1; j < rm.length; j++)
    if(!T_PEAGE[rm[j][0]] && requiresTech(rm[j][0], rm[i][0], 0)) return rm[j];
  return null;
}
/**
 * Amortissement d'un niveau de recherche, en heures, ou null si la recherche ne
 * produit rien. Les bâtiments annoncent le leur depuis toujours ; la recherche,
 * jamais, alors que le modèle connaît déjà le bonus de Plasma. Les guides
 * répètent « Plasma d'abord » ; seul le chiffre dit si c'est vrai ici.
 * @param {string} k clé de recherche
 * @param {number} lvl niveau visé
 * @returns {number|null} heures de production pour rembourser le niveau
 */
function techPayback(k, lvl){
  if(k !== 'plasma' || !S.planets.length) return null;
  // Le gain est linéaire en Plasma : on le mesure sur un niveau, à bâtiments
  // égaux. `production` ne sait pas surcharger la recherche, d'où l'aller-retour.
  const garde = S.tech.plasma;
  const total = t => { S.tech.plasma = t; let m=0,c=0,d=0;
    for(const p of S.planets){ const pr = production(p); m+=pr.m; c+=pr.c; d+=pr.d; }
    return mse(m, c, d); };
  let gain;
  try { gain = total(garde + 1) - total(garde); } finally { S.tech.plasma = garde; }
  return gain > 0 ? mse(...levelCost(T[k], lvl)) / gain : null;
}
/** Niveau d'Astrophysique qui autorisera une planète de plus. */
export function astroForPlanet(){ return S.tech.astro + (S.tech.astro % 2 ? 2 : 1); }

const ROADMAPS = {
  /* Ne pas prioriser ne veut pas dire tout mener de front : le joueur n'a
     qu'un labo, qu'une file par planète et qu'une poignée d'emplacements de
     flotte. L'équilibre se fait donc sur les paliers qui servent deux piliers
     à la fois, et nulle part ailleurs. Espionnage ouvre le pillage et
     Astrophysique ; Ordinateur donne les emplacements que se partagent
     pillages et expéditions ; Astrophysique ajoute une planète, et une
     expédition simultanée aux carrés parfaits ; Combustion ramène les
     transporteurs plus vite, donc fait tourner les deux ; Plasma porte sur
     toutes les planètes à la fois. Peu de paliers critiques : ce sont eux qui
     mettent les ressources de côté, et un plan qui épargne tout le temps ne
     construit plus de mines ni de formes de vie. */
  equi:[['espionage',4,'c'],['impulse',3,'c'],['astro',3,'c'],['computer',4],['combustion',6],['astro',5,'c'],['energy',8],['laser',10],['ion',5],['plasma',4],['computer',6],['astro',7,'c'],['plasma',8],['astro',9]],
  /* Une planète de plus bat n'importe quelle recherche à ce stade : Astrophysique
     5 coûte 262 500 éq. et ouvre une production entière, quand la chaîne vers
     Plasma 4 coûte 785 800 pour 4 020/h. Plasma reste l'objectif de long terme,
     et chaque colonie le rend plus rentable — son bonus porte sur toutes les
     planètes. D'où le rythme : Astro 5 puis colonie, Astro 6 et 7 puis colonie,
     Astro 8 et 9 puis colonie. */
  ecocol:[['impulse',3,'c'],['astro',3,'c'],['computer',2],['espionage',4],['astro',5,'c'],['astro',7,'c'],['energy',8],['laser',10],['ion',5],['plasma',4],['astro',9],['computer',6],['plasma',8]],
  eco:[['energy',8],['laser',10],['ion',5],['plasma',6],['impulse',3],['astro',3],['computer',4],['plasma',10]],
  /* Le pillage que le copilote sait planifier est celui de l'onglet Cibles :
     des transporteurs sur un inactif, et `raidPlan` refuse la cible dès qu'une
     défense ou une flotte y tire. La feuille de route sert donc ce raid-là et
     pas le combat — Armes, Bouclier et Protection n'y sont pas, parce que rien
     dans le panneau ne saurait quoi en faire et qu'un palier qu'on ne sait pas
     exploiter n'est qu'un détour.
     Ce qui compte pour piller : voir les cibles (Espionnage), y aller vite
     (Combustion sur les transporteurs, puis Impulsion 5, où le petit
     transporteur change de moteur et double sa vitesse — 5 000 à 10 000), et
     en mener plusieurs de front (Ordinateur, un emplacement de flotte par
     niveau). L'économie vient après : un raideur a des mines comme tout le
     monde, elles ne sont simplement plus ce qui décide de sa journée. */
  /* Astrophysique n'est pas dans la liste, et c'est voulu : tant qu'il reste
     une case de planète libre la feuille de route la saute de toute façon, et
     dès qu'elles sont prises le plafond la remet en tête de lui-même. L'y
     écrire ne changeait qu'une chose — `roadmapGoal` faisait d'elle la
     destination d'Espionnage, et le pilleur lisait « prérequis de
     Astrophysique » là où la vraie raison est de voir ses cibles. */
  raid:[['espionage',4,'c'],['combustion',6,'c'],['computer',4],['impulse',5,'c'],['computer',6],['espionage',8],['energy',8],['laser',10],['ion',5],['plasma',4]],
  fleet:[['combustion',6,'c'],['impulse',3,'c'],['espionage',4],['computer',6],['astro',4],['hyper',3],['hyperdrive',2],['impulse',5],['astro',6],['energy',8]],
};
export const RESEARCH_MODE = {normal:'À son tour', first:'Avant les bâtiments'};
/* ENH-454 : avec un profil, la case « Recherche » décide : ses points au
   moins égaux à ceux des mines, la prochaine recherche passe avant les
   chantiers. Sans profil, l'ancien réglage reste lu. */
export function researchMode(){
  const w = placeProfil('recherche');
  if(w === null) return RESEARCH_MODE[S.day.research] ? S.day.research : 'normal';
  return w > 0 && w >= poidsCat('mines') ? 'first' : 'normal';
}
/**
 * Ce qu'un réglage de journée vaut, d'après son contrôle. Les modes sont des
 * mots d'une liste fermée, tout le reste est un nombre d'heures ou de minutes.
 * La liste des modes se lit dans les tables : un mode ajouté à l'écran sans
 * être ajouté ici était converti en nombre, donc en 0, et le réglage ne
 * prenait jamais — en silence.
 * @param {string} k clé du réglage
 * @param {string} v valeur lue dans le contrôle
 * @param {*} prev valeur en place, gardée si le mot n'est pas de la liste
 */
export function dayValue(k, v, prev){
  if(k === 'night' || k === 'nuitAuto' || k === 'uneCible' || k === 'laisserProduire' || k === 'orion') return v === '1' || v === true;
  if(k === 'nuitAvance'){ const x = parseFloat(v); return Number.isFinite(x) && x >= 0 && x <= 6 ? x : prev; }
  /* Vide veut dire « je n'ai pas d'heure de retour » : le plan retombe alors
     sur la longueur de la nuit. Zéro est une heure, pas une absence. */
  if(k === 'backHour'){ const x = parseInt(v); return Number.isFinite(x) && x >= 0 && x <= 23 ? x : null; }
  /* Le coucher et le réveil, à la minute : « 07:30 » d'un champ horaire, ou un nombre
     d'heures. Rien d'autre ne passe — l'ancienne valeur reste. */
  if(k === 'nightEnd' || k === 'nightStart'){
    const m = String(v).trim().match(/^(\d{1,2}):(\d{2})$/);
    const x = m ? +m[1] + +m[2] / 60 : String(v).trim() === '' ? NaN : Number(v);
    return Number.isFinite(x) && x >= 0 && x < 24 && (!m || +m[2] < 60) ? Math.round(x * 60) / 60 : prev;
  }
  const t = {focus:FOCUS, lf:LF_MODE, research:RESEARCH_MODE, livraison:LIVRAISON}[k];
  return t ? (t[v] ? v : prev) : Math.max(0, parseInt(v) || 0);
}
/* Les deux réglages que le style pose, et qu'il ne reprend jamais : ce que le
   plan vise, et le modèle de défense. Un turtle vise la tortue de fin de
   partie et les mines, un raideur le pillage et rien qui fortifie.

   Aucun des deux ne s'impose. Le réglage ne dit pas qui l'a écrit, alors le
   copilote s'en tient à ce qu'il peut savoir : tant que la valeur en place est
   celle du style d'avant — ou celle d'usine, pour qui n'a jamais répondu —
   elle suit ; dès qu'elle s'en écarte, c'est un choix du joueur et l'assistant
   n'y touche plus. Les deux ensemble, parce que c'est la même règle : l'avoir
   écrite pour le modèle de défense et oubliée pour le plan du jour est
   exactement ce que la relecture a trouvé.

   Ça compte d'autant plus pour le plan que deux de ses cinq valeurs —
   « Équilibré » et « Économie pure » — ne sont atteignables que par le menu
   des Réglages : aucun style ne les vise, donc ce sont précisément celles que
   l'assistant écraserait sans jamais pouvoir les rendre. */
/** @param {string} avant le style d'avant, vide s'il n'y en avait pas
    @param {string} apres le style qu'on vient de choisir */
export function styleRepose(avant, apres){
  const neuf = PROFILS.styles[apres]; if(!neuf) return;
  const vieux = PROFILS.styles[avant], def = sample();
  // `dayValue` relit la clé dans FOCUS, comme pour le menu des Réglages.
  if(S.day.focus === (vieux ? vieux.plan : def.day.focus))
    S.day.focus = dayValue('focus', neuf.plan, S.day.focus);
  if(S.settings.defModele === (vieux ? vieux.defense : def.settings.defModele))
    S.settings.defModele = neuf.defense;
}
/**
 * Les heures de connexion sur l'horizon, nuit sautée.
 * @param {number} now
 * @param {number} [heures] l'horizon, celui du plan du jour par défaut
 * @param {number} [max] le nombre de connexions au plus. 80 tient le plan du
 *   jour léger ; le prévisionnel (ENH-444) en demande autant que son horizon
 *   en contient, sans quoi 72 h à 30 min s'arrêtaient au bout de 40 h.
 */
function sessionTimes(now, heures, max){
  const out=[now], end=now+(heures||+S.day.horizon||24)*3600e3, step=Math.max(15,+S.day.interval||90)*60e3;
  let t=now;
  while(out.length<(max||80)){
    t+=step;
    /* En pleine nuit, la connexion suivante est le réveil lui-même, à la
       minute : avancer d'heure en heure faisait d'un réveil à 7 h 30 une
       première connexion à 8 h. */
    if(isNight(t)){ const d = poseHeure(new Date(t), +S.day.nightEnd); if(d.getTime() <= t) d.setDate(d.getDate()+1); t = d.getTime(); }
    if(t>end) break;
    out.push(t);
  }
  return out;
}
/** Next actionable step toward a research target, or the lab level it waits for. */
function resolveTech(k, lvl, depth){
  if(S.tech[k]>=lvl || depth>6) return null;
  const req = T[k].req || {};
  if(req.t) for(const [rk,rl] of Object.entries(req.t)){ const r = resolveTech(rk, rl, depth+1); if(r) return r; }
  if(req.lab && labLevel()<req.lab) return {lab:req.lab};
  return {k, lvl:S.tech[k]+1};
}
/**
 * Pourquoi lancer ce niveau : l'étape, la destination du péage, l'effet qu'on
 * finira par toucher et, quand il se chiffre, l'amortissement.
 * @param {{k:string,lvl:number}} r prochain niveau réellement lançable
 * @param {string} k recherche visée par la feuille de route
 * @param {number} l niveau visé par la feuille de route
 * @param {Array|null} goal entrée de feuille de route que ce péage dessert
 * @returns {string}
 */
function techWhy(r, k, l, goal){
  const bouts = [];
  if(r.k !== k) bouts.push(`Prérequis pour ${T[k].n} ${l}`);
  else if(r.lvl < l) bouts.push(`Étape vers ${T[k].n} ${l}`);
  if(goal) bouts.push(`${bouts.length ? 'prérequis' : 'Prérequis'} de ${T[goal[0]].n} ${goal[1]}`);
  const effet = T_EFFET[goal ? goal[0] : k];
  let out = bouts.join(', ');
  out = out ? (effet ? `${out}, qui ${effet}.` : out+'.') : (effet ? majus(effet)+'.' : '');
  /* L'amortissement de l'étape en cours quand elle produit ; sinon celui du
     premier niveau de la destination, qui est la seule raison de payer le
     péage. Sans ce chiffre, « Énergie 8 » ne se compare à aucune mine. */
  const pb = techPayback(r.k, r.lvl);
  if(pb) return `${out} Amorti en ${dur(pb*3600)}.`.trim();
  const g = goal && goal[0] !== r.k ? techPayback(goal[0], S.tech[goal[0]]+1) : null;
  return g ? `${out} Son premier niveau s'amortira en ${dur(g*3600)}.`.trim() : out;
}
/**
 * ENH-594 : « Sans priorité, laisser produire » est-il en vigueur ? Le joueur qui
 * retire toutes ses priorités veut voir l'empire produire et remplir ses
 * hangars, pas le copilote rapatrier tout vers la planète du labo pour la
 * recherche qu'il a choisie de lui-même (Astrophysique au plafond des
 * planètes, 12 M en un soir). Une seule priorité posée, et le plan reprend sa
 * conduite habituelle : c'est elle qui dit où va l'épargne.
 * @returns {boolean}
 */
export function laisseProduire(){
  return !!S.day.laisserProduire && !(Array.isArray(S.prio) && S.prio.some(e => e && Number.isInteger(e.lvl) && e.lvl > 0));
}
export function nextResearch(){
  let labNeed = 0, prioLab = 0; const list = [];
  /* La priorité du joueur se glisse en tête d'une copie de la feuille de route,
     avec le drapeau critique, et tout le reste suit tout seul : `resolveTech`
     remonte les prérequis et le labo qui manque, `crit` met l'épargne en route
     par le chemin que `tryResearch` a déjà. Une copie, jamais la table
     elle-même : `ROADMAPS` est lue à chaque session de chaque prévision.
     C'est `prioOf` qui arbitre, pas le `kind` : une priorité de bâtiment posée
     avant sur le centre tient le rang, et la recherche attend son tour. */
  const mienne = prioOf((labPlanet() || {}).id);
  const prio = mienne && mienne.kind === 't' ? mienne : null;
  /* Les pas que les règles du moteur poussent (RECH_PLASMA_MINER…) passent
     derrière la priorité du joueur et devant la feuille de route, sans drapeau
     critique : ils n'épargnent pas, ils passent à leur tour, en premier. */
  const pousses = reglesRecherche();
  const rm = (prio ? [[prio.k, prio.lvl, 'c']] : []).concat(pousses, ROADMAPS[S.day.focus] || ROADMAPS.ecocol);
  rm.forEach(([k,l,flag,rid], i)=>{
    const mien = !!prio && i === 0;
    /* Ordre de priorité : un emplacement de planète libre se colonise avant de
       payer le palier suivant. Tant qu'il en reste un, Astrophysique n'ajoute
       rien que la colonie n'apporte déjà — c'est quand ils sont tous pris que
       le palier passe en tête, plus bas. Une Astrophysique que le joueur a
       posée, elle, ne se saute pas : le copilote obéit sans juger, et une
       priorité sautée serait muette. */
    if(!mien && k==='astro' && S.tech.astro >= 1 && S.day.focus !== 'eco' && S.planets.length < maxPlanets()) return;
    const r = resolveTech(k, l, 0); if(!r) return;
    // ENH-467 : une recherche dont le profil dit « Non » ne sort plus, sauf la priorité posée.
    if(!mien && poidsCat(catActe({kind:'t', k:r.k})) === 0) return;
    /* `prioLab` : le labo manque pour la priorité du joueur, et elle n'entre
       alors dans aucune liste. Sans ce chiffre rendu, la seule carte du jour
       est « Laboratoire 6 · Débloque la recherche suivante », que rien ne relie
       à ce que le joueur a posé — la priorité est muette. */
    if(r.lab){ labNeed = Math.max(labNeed, r.lab); if(mien) prioLab = r.lab; return; }
    const pourquoi = techWhy(r, k, l, roadmapGoal(rm, i));
    const deRegle = rid ? regleTexte(rid, 'raison', '', {style:(PROFILS.styles[S.profil.style] || {}).n || '', pct:hyperCargoPct(), cible:l}) : '';
    /* `entete` : ce que la carte d'une priorité garde quand un plafond dit, en
       plus précis, ce que disait l'effet générique (ISS-572). */
    const entete = mien ? `Tu as mis ${T[k].n} ${l} en priorité.${r.k === k && r.lvl < l ? ` Étape vers ${T[k].n} ${l}.` : ''}` : '';
    if(!list.some(x=>x.k===r.k)) list.push({k:r.k, lvl:r.lvl, crit:flag==='c', prio:mien, regle:rid || undefined, entete:entete || undefined,
      why:mien ? `Tu as mis ${T[k].n} ${l} en priorité. ${pourquoi}`.trim() : deRegle ? `${deRegle} ${pourquoi}`.trim() : pourquoi});
  });
  /* Les deux plafonds que le joueur touche tous les jours ont chacun leur
     recherche. La feuille de route cesse de parler d'Astrophysique dès qu'on l'a
     dépassée : plus rien ne dit alors comment envoyer une expédition de plus. */
  const plafonds = [];
  /* Le plafond des planètes vient en premier : passé le dernier palier
     d'Astrophysique de la feuille de route, plus rien ne disait comment en
     gagner une, et une colonie vaut plus que n'importe quelle recherche. Son
     texte remplace l'effet générique ; les plafonds suivants le complètent. En
     économie pure le plan ne colonise pas, donc ne rien promettre ici : le
     conseil s'en charge, sans engager le plan. */
  /* Une planète de plus ne vient qu'aux niveaux impairs (ISS-572) : le niveau
     suivant d'un niveau impair n'en ajoute pas, il faut donc nommer celui qui la
     donne. Les expéditions ne s'y disent que si leur plafond n'a pas sa phrase. */
  if(S.day.focus !== 'eco' && S.tech.astro && S.planets.length >= maxPlanets()){
    const need = astroForPlanet();
    plafonds.push(['astro', `Autorisera une ${maxPlanets()+1}ᵉ planète${need === S.tech.astro+1 ? '' : ` au niveau ${need}`} : une production complète, soit des dizaines de fois ce qu'ajoute un niveau de Plasma, pour trois fois moins cher.${expoWanted() > expoCap() ? '' : astroForExpo() === S.tech.astro+1 ? ` Fait passer de ${expoCap()} à ${expoCap()+1} expéditions simultanées.` : ` Les expéditions simultanées, elles, n'augmenteront qu'au niveau ${astroForExpo()}.`}`, true]);
  }
  if(expoWanted() > expoCap()){
    const cap = expoCap(), need = astroForExpo();
    plafonds.push(['astro', need === S.tech.astro+1
      ? `Fait passer de ${cap} à ${cap+1} expéditions simultanées.`
      : `Étape vers Astrophysique ${need}, qui donnera une ${cap+1}ᵉ expédition simultanée.`]);
  }
  const fsl = fleetSlots();
  if(fsl && fsl[0] >= fsl[1]) plafonds.push(['computer', 'Un emplacement de flotte de plus : tes missions se marchent dessus.']);
  /* `tete` : ce plafond ne se range pas derrière la feuille de route, il la
     double. Une planète de plus vaut une production entière, quand les
     recherches qu'elle doublait ne font que grossir les mines existantes —
     attendre la fin de la chaîne vers Plasma revenait à payer trois fois le
     prix pour dix fois moins. */
  /* `garde` : la place que le joueur a prise. Un plafond « tête » double la
     feuille de route, mais pas une priorité — `tryResearch` ne regarde que
     `list[0]`, donc l'unshift de l'Astrophysique rendait la priorité inerte, et
     muette. Le copilote obéit, et il chiffre : ce que le plafond écarté coûte se
     dit sur la carte de la priorité, parce que la recherche repoussée n'a aucune
     ligne à elle — au-delà de `list[0]`, rien ne s'affiche. */
  const garde = (list[0] || {}).prio ? 1 : 0;
  for(const [k, why, tete] of plafonds){
    const r = resolveTech(k, S.tech[k]+1, 0); if(!r) continue;
    if(poidsCat(catActe({kind:'t', k:r.k})) === 0) continue;
    if(r.lab){ labNeed = Math.max(labNeed, r.lab); continue; }
    const w = r.k === k ? why : `Prérequis pour ${T[k].n}.`;
    const deja = list.find(x=>x.k===r.k);
    // Aujourd'hui le seul plafond « tête » est celui des planètes : son prix,
    // c'est la planète de plus qui attend.
    if(tete && garde && !(deja && deja.prio))
      list[0].why += ` Une planète de plus attend : tu as mis ${T[prio.k].n} ${prio.lvl} devant.`;
    // Les deux raisons sont vraies : le plafond s'ajoute à celle de la feuille
    // de route au lieu de l'écraser ou d'être perdu.
    if(deja){
      // Un plafond « tête » dit déjà, en plus précis, ce que disait l'effet
      // générique de la feuille de route : il le remplace au lieu de le répéter.
      // Sauf sur la carte de la priorité, qui dit d'abord qu'elle en est une.
      // Sur la carte d'une priorité, il garde la phrase qui dit qu'elle en est
      // une et remplace le reste ; « sa place en tête » est celle que le joueur
      // lui a donnée, le copilote n'a rien à en justifier.
      if(tete && deja.prio && deja.entete && deja.k === k) deja.why = deja.entete+' '+w;
      else deja.why = tete && !deja.prio ? w+' D\'où sa place en tête.' : (deja.why ? deja.why+' '+w : w);
      const at = list.indexOf(deja);
      if(tete && at > garde){ deja.crit = true; list.splice(at, 1); list.splice(garde, 0, deja); }
      continue;
    }
    // Derrière ce que la feuille de route juge critique, et devant le reste
    // seulement quand les expéditions sont la stratégie choisie.
    const i = tete ? garde : (FOCUS_FLOTTE[S.day.focus] ? list.findIndex(x=>!x.crit) : -1);
    list.splice(i<0 ? list.length : i, 0, {k:r.k, lvl:r.lvl, crit:!!tete, why:tete && r.k === k ? w+' D\'où sa place en tête.' : w});
  }
  /* Les recherches mises de côté sortent de la liste, jamais une priorité du
     joueur : `tryResearch` ne regarde que `list[0]`, donc une recherche écartée
     laisse la place à la suivante au lieu de taire la file entière. */
  for(let i=list.length-1; i>=0; i--) if(!list[i].prio && refused(cardKey('t', '', list[i].k))) list.splice(i, 1);
  if(researchMode()==='first' && list[0]) list[0].crit = true;
  return {list, labNeed, prioLab, k:list[0]&&list[0].k, lvl:list[0]&&list[0].lvl};
}
/**
 * Une colonie qui déborde et n'a aucun transporteur doit pouvoir en construire.
 * Sinon chaque rapatriement commence par un vol à vide depuis la planète
 * d'accueil. Ne s'emploie que sur les planètes simulées, qui portent `st`.
 * @param {object} p planète simulée
 * @param {object} hub planète d'accueil
 * @returns {boolean}
 */
function needsOwnCargo(p, hub){
  if(!hub || p === hub) return false;
  if(((p.ships||{}).lc||0) + ((p.ships||{}).sc||0) > 0) return false;
  // `transferAt` est posé dès qu'un rapatriement part de cette planète : c'est
  // le fait durable. Le stock, lui, vient d'être vidé par ce rapatriement —
  // le tester seul ne renverrait jamais vrai.
  if(p.transferAt) return true;
  const cap = production(p).cap;
  return [0,1,2].some(j => p.st[j] > cap[j]*0.7);
}
/**
 * Un chantier qui a sorti un lot que le copilote n'a pas relu : il ne connaît
 * plus ni la flotte au sol, ni la défense, ni les satellites de cette planète,
 * et la file peut encore tourner derrière le lot qu'il a vu — le jeu n'annonce
 * que le premier. Tant que la page ne l'a pas redit, on ne propose rien à ce
 * chantier plutôt que de doubler ce qui existe déjà.
 * Une planète dont aucun lot n'a jamais été vu reste claire : le compte peut
 * être vieux, rien ne dit qu'il est faux.
 * @param {object} p planète
 * @returns {boolean}
 */
export function chantierFlou(p){
  if(!p || (p.b||{}).shipyard < 1) return false;
  return floueSans(p, 'ships') || floueSans(p, 'defs');
}
/* Un lot vu au minuteur après la dernière lecture du sol, que la file lue
   dans l'encadré du chantier ne permet pas de compter (ISS-246). */
function floueSans(p, cat){
  const floue = cat === 'ships' ? (p.flotteFloue||0) > (p.shipsAt||0) : (p.defFloue||0) > (p.defsAt||0);
  return floue && !sortisDepuisSol(p, cat);
}
/**
 * Ce chantier flou vaut-il qu'on aille relire sa page, maintenant ?
 * Non tant que son lot est en route : la page dirait le même compte qu'avant,
 * le copilote resterait aveugle, et la carte reviendrait au prochain tour —
 * on demandait au joueur un geste qui ne pouvait rien changer. Oui dès que le
 * lot est au sol et que la page ne l'a pas encore redit.
 * @param {object} p planète
 * @returns {boolean}
 */
export function chantierARelire(p){
  if(!chantierFlou(p)) return false;
  const now = Date.now();
  return (floueSans(p, 'ships') && (p.flotteFloue||0) <= now)
      || (floueSans(p, 'defs') && (p.defFloue||0) <= now);
}
/* ---------- ce qu'une priorité demande à une planète ---------- */
/* Le copilote obéit, et il chiffre. Une priorité que rien n'empêche devient un
   objectif ; une priorité qui ne peut rien faire doit le dire, parce qu'une
   priorité muette est exactement ce qui a tué le plan manuel. Ces trois
   fonctions sont les trois phrases qu'elle a le droit de prononcer. */
/**
 * Les prérequis qui manquent, mis en mots. Résoudre la chaîne n'est pas le
 * travail d'une priorité : « Nanites 1 » demande Robots 10, elle le dit et
 * elle attend, elle ne décide pas de monter Robots pour autant.
 * Ne lit que `p.b` et `S.tech` : elle sert aussi bien sur une planète réelle
 * que sur une copie de simulateDay, et les deux ne portent pas le stock sous
 * le même nom.
 * @param {object} p planète, réelle ou simulée
 * @param {string} k bâtiment visé
 * @returns {string} la phrase, ou '' quand la priorité est jouable
 */
function prioBloque(p, k){
  const miss = reqOk((B[k]||{}).req, p);
  return miss.length ? `${B[k].n} demande ${miss.join(' et ')} : ta priorité attend que ce soit là.` : '';
}
/**
 * Le bâtiment à monter avant celui-là, quand un prérequis manque.
 * Un prérequis bâtiment n'est pas une impasse, c'est le pas à faire : « Nanites 1 »
 * demande Robots 10, et c'est Robots que la priorité doit monter. La chaîne se
 * remonte — Terraformeur demande Nanites 1, qui demande Robots 10 — pour rendre
 * le premier niveau réellement constructible, jamais un palier intermédiaire
 * que le jeu refuserait encore.
 * Les prérequis de recherche ne sortent pas d'ici : une recherche ne se monte
 * pas sur une planète, et c'est `prioBloque` qui continue de les dire.
 * @param {object} p planète, réelle ou simulée
 * @param {string} k bâtiment visé
 * @param {number} [depth] profondeur, garde-fou contre une table abîmée
 * @returns {{k:string, lvl:number}|null} null quand aucun bâtiment ne manque
 */
function prioAvant(p, k, depth){
  const req = (B[k]||{}).req;
  if(!req || !req.b || (depth||0) > 6) return null;
  for(const [rk, rl] of Object.entries(req.b)){
    if((p.b[rk]||0) >= rl) continue;
    return prioAvant(p, rk, (depth||0)+1) || {k:rk, lvl:rl};
  }
  return null;
}
/**
 * Ce qu'il faut construire sur `p` maintenant pour cette priorité.
 * Le coût du prochain niveau peut dépasser ce qu'un hangar de la planète peut
 * loger : la production s'y arrête, l'attente devient infinie et `setGoal`
 * rendrait `null` — la priorité disparaîtrait sans un mot. Elle ne disparaît
 * pas, elle fait un pas de côté et commence par le hangar.
 * Le test ne peut pas passer par `waitFor`, qui lit `p.stock` : les copies de
 * `simulateDay` portent `st`. Il se fait donc sur `production(p).cap`, et le
 * `{small:[…]}` qu'attend `storageNote` se reconstruit avec `storageLevelFor`.
 * Une recherche y passe aussi : Plasma 12 coûte 8,2 M de cristal, soit un
 * Hangar C 11, et le silence de `setGoal` serait le même. Son pas, lui, n'est
 * pas « le niveau suivant du bâtiment » mais celui que `resolveTech` a choisi,
 * donc son coût est donné de l'extérieur.
 * @param {object} p planète simulée
 * @param {{kind:string, k:string, lvl:number}} pr la priorité du joueur ; `lvl`
 *   est le niveau visé, celui qui se dit sur la carte
 * @param {number[]} [cost] coût du pas à payer, quand ce n'est pas celui du
 *   niveau suivant du bâtiment visé
 * @param {number} [enChantier] 1 quand le niveau suivant du bâtiment visé est
 *   déjà dans la file : le pas part du niveau d'après (ISS-443)
 * @param {boolean} [livrable] un convoi peut venir : le hangar n'est pas un
 *   préalable
 * @param {(k:string)=>boolean} [refuse] ce bâtiment est-il mis de côté sur
 *   cette planète ?
 * @returns {{k?:string, lvl?:number, livre?:number[], why:string}|null} null
 *   pour une recherche qui tient dans les hangars : elle suit alors son propre
 *   chemin, la feuille de route, et n'a rien à construire ici. Sans `k`, une
 *   recherche qu'un convoi doit compléter.
 */
function prioStep(p, pr, cost, enChantier, livrable, refuse){
  const cap = production(p).cap, sk = ['smetal','scrystal','sdeut'], bat = pr.kind === 'b';
  const suivant = (p.b[pr.k]||0)+1+(enChantier||0), c = bat ? levelCost(B[pr.k], suivant) : cost;
  /* `pr.vise` : la phrase toute faite d'un pas qui n'est pas la cible elle-même
     — un prérequis. Sans elle, la carte annonçait « Tu as mis Robots 10 en
     priorité » sur une priorité que le joueur avait posée sur les Nanites. */
  const vise = pr.vise || `Tu as mis ${bat ? B_SHORT[pr.k] : T[pr.k].n} ${pr.lvl} en priorité.`;
  /* Choix de Wilfried (2026-12-09) : une livraison n'est pas plafonnée. Quand
     un convoi peut venir, le bâtiment visé reste le pas : le convoi apporte ce
     que le hangar ne loge pas, et on perd seulement quelques heures de
     production de cette ressource. Le hangar devient une carte du soir. */
  /* ISS-693 : la même règle vaut pour une recherche. Et un hangar que le joueur
     a mis de côté n'est plus un pas : il ne reste que la livraison, même si
     aucun convoi ne peut partir maintenant. */
  const trop = [0,1,2].filter(j => c[j] > cap[j]), nonDits = trop.filter(j => refuse && refuse(sk[j]));
  const dessus = livrable || nonDits.length === trop.length ? trop : [];
  const nom = bat ? `${B_SHORT[pr.k]} ${suivant}` : `${T[pr.k].n} ${pr.lvl}`;
  if(dessus.length && !livrable){
    const why = `${vise} ${nom} demande ${dessus.map(j => `${fmt(c[j])} de ${NOM_RES[j]}`).join(' et ')} d'un coup, plus que le hangar n'en loge, et tu as mis ce hangar de côté : seule une livraison par transport peut le compléter.`;
    return bat ? {k:pr.k, lvl:suivant, livre:dessus, why} : {livre:dessus, why};
  }
  if(dessus.length){
    const noms = dessus.map(j => `${fmt(c[j])} de ${NOM_RES[j]}`).join(' et ');
    const why = `${vise} ${nom} demande ${noms} d'un coup, plus que le hangar n'en loge : un convoi l'apporte, une livraison n'est pas plafonnée.`;
    return bat ? {k:pr.k, lvl:suivant, livre:dessus, why} : {livre:dessus, why};
  }
  for(const j of trop){
    if(nonDits.includes(j)) continue;
    /* Le niveau qui logerait le coût est la destination, pas le pas : le jeu ne
       construit un hangar qu'un niveau à la fois, et viser le niveau 8 depuis le
       3 émettait une carte impossible, payait un seul niveau pour en poser
       trois, et surtout coûtait plus que le plafond du moment — `setGoal`
       rendait alors `null`, et la priorité n'épargnait jamais. Un niveau par
       session : la cible est atteignable, et les suivantes le deviennent. */
    const but = storageLevelFor(c[j]), L = Math.min(but, (p.b[sk[j]]||0)+1);
    /* ISS-197 : « Hangar trop petit : Hangar M 7 » laissait croire que le 7
       logeait le coût. Le montant, la capacité et le niveau qui suffit se
       disent, sinon le joueur ne voit pas pourquoi ce hangar-là. */
    const loin = but > L ? ` Il faudra monter jusqu'au ${B_SHORT[sk[j]]} ${but}, un niveau à la fois.` : '';
    return {k:sk[j], lvl:L, why:`${vise} ${nom} demande ${fmt(c[j])} de ${NOM_RES[j]} d'un coup, le hangar n'en loge que ${fmt(cap[j])}.${loin} Ou fais arriver le transport juste avant de lancer : une livraison n'est pas plafonnée.`};
  }
  return bat ? {k:pr.k, lvl:suivant, why:vise} : null;
}
/**
 * Laquelle des trois ressources n'arrivera jamais ici, et pourquoi. C'est ce
 * que `setGoal` tait quand il rend `null` : soit la planète ne produit pas
 * cette ressource et n'en a pas en réserve, soit le montant est plus grand que
 * ce que ses hangars peuvent loger — et un hangar ne se remplit pas au-delà de
 * son plafond, seule une livraison n'est pas plafonnée.
 * @param {object} p planète simulée
 * @param {number[]} cost le coût que personne ne pourra réunir
 * @returns {string}
 */
function prioRien(p, cost){
  const pr = production(p), r = [pr.m, pr.c, pr.d], noms = ['métal','cristal','deutérium'];
  for(let j=0;j<3;j++){
    if(cost[j] <= p.st[j]) continue;
    if(cost[j] > pr.cap[j]) return `Il en faut ${fmt(cost[j])} de ${noms[j]} d'un seul coup, plus que ${planetRef(p)} ne peut en loger : seule une livraison par transport, calée juste avant, les y amènera.`;
    if(r[j] <= 0) return `${planetRef(p)} ne produit pas de ${noms[j]} et n'en a pas en réserve : rien ne l'y amènera tout seul.`;
  }
  return '';
}

/**
 * Ce qui met cette mine-là devant, au-delà de son amortissement : le mélange de
 * l'empire, et ce que le sol de cette planète donne de mieux.
 *
 * Les deux entrent déjà dans le calcul — le besoin par `besoinEmpire`, le sol
 * par le bonus de position dans `production`. Ici ils se disent seulement, parce
 * qu'une carte dont la raison ne se lit pas se fait ignorer, et c'est ce qui
 * arrivait : « amorti en 567 h » sur une mine de métal ne dit pas pourquoi le
 * métal, et surtout pas pourquoi pas le cristal.
 * @param {object} p la planète
 * @param {string} k 'metal', 'crystal' ou 'deut'
 * @returns {string} un bout de phrase à coller derrière l'amortissement, ou ''
 */
function mineWhy(p, k){
  const i = VOC_KEYS.indexOf(k);
  if(i < 0) return '';
  const w = besoinEmpire(), bouts = [];
  /* Dire aussi le cas gênant — « tu en produis déjà trop, et c'est quand même
     le meilleur pas » — est le seul moyen que le joueur distingue un classement
     qui a vu son mélange d'un classement qui l'ignore. */
  if(w[i] >= 1.05) bouts.push(`ton empire manque de ${NOM_RES[i]}`);
  else if(w[i] <= .95) bouts.push(`tu produis déjà plus que ta part de ${NOM_RES[i]}`);
  const v = vocations()[p.id], vi = v ? v.keys.indexOf(k) : -1;
  if(vi >= 0){
    /* `why` est le `join(' · ')` des raisons dans l'ordre de `keys` : on reprend
       celle de CETTE ressource. Citer tout `why` collait la température de la
       vocation deutérium derrière une mine de cristal. */
    const sienne = String(v.why || '').split(' · ')[vi];
    bouts.push(`c'est ta planète à ${VOC_NOM[k].toLowerCase()}${sienne ? ` (${sienne})` : ''}`);
  }
  return bouts.length ? ` — ${bouts.join(', et ')}` : '';
}

/** Building candidates for a simulated planet, most urgent first. */
/**
 * Les bâtiments que le joueur a mis « Pas avant ma cible » sur cette planète,
 * tant qu'une cible de bâtiment y reste à atteindre. La cible atteinte ou
 * retirée, la liste ne retient plus rien : rien à nettoyer à la main.
 * @param {object} p planète (réelle ou simulée, même `id`)
 * @returns {Set<string>}
 */
export function pasAvantDe(p){
  const l = ((S.pasAvant || {})[p.id]) || [];
  if(!l.length) return new Set();
  const vise = prios().some(x => x.kind === 'b' && x.pid === p.id && (p.b[x.k]||0) < x.lvl);
  return vise ? new Set(l) : new Set();
}
/**
 * Le silo sous son niveau visé (ENH-621), sur une planète qui veut une
 * défense et que le profil ne coupe pas de la défense.
 * @param {object} p planète (réelle ou simulée)
 * @returns {{niveau:number, vise:number}|null}
 */
export function siloAMonter(p){
  if(!p || sansDefense(p) || poidsCat('def') === 0 || reqOk(B.silo.req, p).length) return null;
  const niveau = num(p.b.silo, 0), vise = siloVise(p);
  return niveau < vise ? {niveau, vise} : null;
}
function pickBuildings(p, ctx){ return sousTenue(() => pickBuildingsTenu(p, ctx)); }
function pickBuildingsTenu(p, ctx){
  /* Planète pleine : le jeu refuse tout, y compris la montée d'une mine — un
     niveau de plus est un emplacement de plus. Proposer quand même serait la
     même faute que la case de forme de vie que la population bloque. Sans
     relevé des emplacements, `casesLibres` rend null et rien ne change. */
  if(casesLibres(p) === 0) return [];
  const pr = production(p), iv = ctx.iv, rates=[pr.m,pr.c,pr.d], sk=['smetal','scrystal','sdeut'], out=[];
  /* `libre` : ce candidat-là ne se voit pas opposer la réserve de la priorité.
     Les deux chantiers de secours protègent la production qui paie la
     priorité, et la priorité ne peut pas s'interdire à elle-même de dépenser
     ce qu'elle a mis de côté. */
  /* Un « Non » se pose ici, avant le choix : écarté de la liste des candidats,
     le bâtiment laisse la place au pas suivant au lieu de laisser un trou — ce
     que le joueur attend quand il met le hangar de côté pour monter son usine.
     La priorité du joueur, plus bas, ne passe pas par `add` : elle ne peut pas
     s'écarter elle-même. */
  /* `fam` : la famille du candidat. La cible passe d'abord, puis ce qu'un
     but posé réclame ; les autres familles se rangent par le poids que le
     profil donne à leur catégorie (`poidsCat`), et à poids égal dans l'ordre
     de `ordreChantiers` (rules.json). Sans profil, tous les poids sont égaux :
     reste l'ordre de rules.json.
     Un même bâtiment ajouté par deux familles garde la phrase de la première
     et la place de la mieux rangée. « Pas avant ma cible » écarte un
     bâtiment tant que la planète a une cible de bâtiment à atteindre, sauf
     le secours d'énergie : une planète bridée paie sa cible plus tard. */
  const ordre = ordreChantiers(), apres = pasAvantDe(p);
  const rangDe = fam => CAT_FAMILLE[fam] ? (3 - poidsCat(CAT_FAMILLE[fam])) * 100 + ordre.indexOf(fam) : ordre.indexOf(fam) - 100;
  /* ENH-467 : une catégorie que le profil met à « Non » ne sort plus. Le
     secours d'énergie, le stock au plafond, la cible et ses besoins restent. */
  const coupe = fam => CAT_FAMILLE[fam] && fam !== 'energie' && fam !== 'plafond' && poidsCat(CAT_FAMILLE[fam]) === 0;
  const add = (k, why, libre, fam)=>{
    if(coupe(fam || 'installation')) return;
    const r = rangDe(fam || 'installation'), deja = out.find(o=>o.k===k);
    if(deja){ deja.rang = Math.min(deja.rang, r); return; }
    if(apres.has(k) && !(fam === 'energie' && libre)) return;
    if(!refused(cardKey('b', p.id, k)) && !chantierOccupe(p, k, ctx.T) && !lfOccupe(p, k, ctx.T)) out.push({k, lvl:p.b[k]+1, why, libre:!!libre, rang:r});
  };
  /* ENH-245 : satellites refusés, ceux qui sont au sol ne justifient plus une
     mine. Le plan travaille comme si le prochain raid les emportait ; la
     production affichée, elle, reste celle du jeu (choix de Wilfried). */
  /* ENH-352 : sauf quand le deutérium retient les priorités. Le synthétiseur
     attendait alors une centrale payée en deutérium : les satellites au sol
     comptent le temps du goulot, et la carte du soir rappelle le risque. */
  const ranked = rankUpgrades(satsOk(p) || goulotDeut() ? p : Object.assign({}, p, {sats:0})).filter(u=>u.payback<Infinity && B[u.key]);
  const satsSoon = p.satPending && p.satPending > ctx.T;
  /* ISS-672 : pendant un boosteur, la mine passe et sa centrale suit. Quand la
     centrale doit passer d'abord, la carte dit pourquoi : à côté d'une grosse
     énergie libre, elle passerait pour une erreur. */
  const horsBoost = pr.eBoost > 0 ? ` : ton boosteur d'énergie s'arrête ${formatTime(p.boostE.fin)}, elle doit être prête avant` : '';
  const boostDit = sb => `Ton boosteur d'énergie porte cette mine jusqu'à ${formatTime(sb.fin)}. Monte ensuite ${B.solar.n} ${sb.solar}, avant sa fin`;
  /* ISS-672 : boosteur fini, ce sont ses foreuses qui bloquent : leur réglage
     se baisse sur la page de production, gratuitement. */
  if(pr.factor<1 && !satsSoon && !foreusesFin(p) && regleActive('RES_ENERGY_NEGATIVE')) add('solar', regleTexte('RES_ENERGY_NEGATIVE', 'plan', 'Énergie négative : tes mines tournent au ralenti'), true, 'energie');
  const plafond = regleParam('RES_STORAGE_FULL', 'seuil', .98), plafondOn = regleActive('RES_STORAGE_FULL'), bientotOn = regleActive('RES_STORAGE_SOON');
  /* Deux régimes, deux gestes. Avant la saturation, le hangar — mais assez tôt
     pour être MONTÉ avant le plafond : son propre temps de construction fait
     partie du délai, sinon la carte sortait le jour où il était déjà trop tard.
     Au plafond, le hangar n'y peut plus rien (voir depensesPayables) : on
     dépense, et le plus gros chantier payable passe devant. */
  /* Ce qu'un convoi a livré pour une cible n'est pas un trop-plein : il
     dépasse souvent le hangar, puisque le niveau visé coûte plus que le
     hangar ne loge. Le dépenser au plafond renvoyait un convoi à la session
     suivante, et le métal tournait sans que la cible monte (Nanites 3 sur
     C 88 1, save du 2026-12-11). */
  const livre = ctx.livre || [0,0,0], libreSt = p.st.map((x,i)=>Math.max(0, x-livre[i]));
  for(let j=0;j<3;j++){
    if(!(rates[j]>0)) continue;
    if(plafondOn && libreSt[j] >= pr.cap[j]*plafond){
      /* Le plan ne pose ici que des chantiers : une recherche ou une case de
         forme de vie suit sa propre file, et l'alerte de la planète, elle, les
         nomme toutes.
         Et il ne pose qu'une montée productive — une mine, la centrale : elle
         vide le stock ET produit davantage, donc le plafond met plus longtemps
         à revenir. Les puits de `PUITS` sont écartés ici, même quand ils sont
         plus chers. Deux raisons, et la seconde est la vraie :
           — classer sur le seul prix faisait monter « Chantier spatial 8 » tous
             les deux tours sur une planète sans vaisseaux à construire, et la
             défense n'avait plus rien ;
           — quand aucune mine n'est payable, c'est que le hangar plafonne le
             stock SOUS le prix du niveau suivant. Le hangar est alors la bonne
             réponse, et la seule : il relève le plafond jusqu'à ce que la mine
             devienne payable. Un puits payé à sa place reporte le problème d'un
             tour. On laisse donc le hangar sortir — l'alerte de la planète, qui
             conseille et ne pose rien, nomme le puits et la recherche en plus. */
      const d = depensesPayables(p, j, libreSt).find(x => x.kind === 'b' && !x.puits);
      /* Même garde que le secours d'énergie juste au-dessus : des satellites
         déjà en chantier apportent l'énergie, et une centrale de plus serait
         payée pour rien — même pour vider un hangar. */
      if(d && d.k && !(d.k === 'solar' && satsSoon)){ add(d.k, `Le ${NOM_RES[j]} est au plafond : ta production est arrêtée, et c'est le plus gros chantier payable tout de suite`, true, 'plafond'); continue; }
    }
    /* Le hangar ne passe qu'en dernier, et seulement quand le débordement
       revient (RES_STORAGE_FULL.recurrence fois en sept jours) ou que la mine
       suivante ne tient plus dedans : une livraison ponctuelle qui remplit le
       hangar une fois ne justifie pas des heures de chantier et des millions
       de métal. Le reste du temps, la carte Ressources en trop dit où dépenser
       ou envoyer l'excédent. */
    const mont = buildTime(sk[j], (p.b[sk[j]]||0)+1, p), lead = horizonPlein(p, j)/3600;
    /* ISS-197 : un stock déjà au plafond — une livraison peut le pousser bien
       au-dessus — ne se dit pas « plein dans moins de 8 h ». */
    const deja = p.st[j] >= pr.cap[j]*plafond;
    /* Choix de Wilfried (2026-12-09) : un hangar qui n'est pas encore plein
       se monte le soir, avec ce qui reste, pour la nuit qui va remplir le
       stock. Le jour, les convois et les dépenses suffisent. */
    const soir = deja || isNight(ctx.T + (ctx.iv||0)*3600e3);
    if(bientotOn && soir && p.st[j]+rates[j]*lead >= pr.cap[j]*plafond && hangarSiJustifie(p, j))
      add(sk[j], deja ? `Le ${NOM_RES[j]} est au plafond (${fmt(p.st[j])} pour ${fmt(pr.cap[j])}), et le hangar met ${dur(mont)} à sortir`
        : `Hangar plein dans moins de ${dur(lead*3600)}, et il met ${dur(mont)} à sortir`, true, 'hangar');
  }
  /* La priorité du joueur passe ici : derrière les deux secours — une mine au
     ralenti coûte de la production à chaque heure, une priorité repoussée ne
     coûte que du temps — et devant tout le classement par amortissement, qui
     est tout l'objet de la manœuvre. Le labo, lui, n'a aucun amortissement en
     production et n'entre dans aucun classement : un candidat forcé est le
     seul chemin par lequel « Labo 10 » peut sortir. */
  /* `ctx.prio` est le pas que la priorité a retenu, déjà calculé par
     `prioStep` : la boucle des priorités l'a choisi avant toute cette session,
     et pour une recherche l'appelant est le seul à connaître le coût du niveau
     à payer. */
  if(ctx.prio){
    /* Robots au-delà de 10, posés par le joueur : il est servi, et la carte
       chiffre ce que les nanites feraient à la place (INST_NANITES_OVER_ROBOTS). */
    const rn = ctx.prio.k === 'robot' && regleActive('INST_NANITES_OVER_ROBOTS') && robotsOuNanites(p, ctx.prio.lvl);
    const pas = rn ? Object.assign({}, ctx.prio, {why:`${ctx.prio.why} Usine de nanites ${rn.nanite} diviserait le temps des chantiers par 2, Robots ${rn.robots} le divise par ${rn.gain}.`}) : ctx.prio;
    const deja = out.find(o=>o.k===pas.k);
    // Un secours qui vise déjà ce bâtiment y va un niveau à la fois, et c'est
    // le même pas : les deux raisons sont vraies, elles s'ajoutent.
    /* La priorité parle en premier (ISS-197) : c'est la raison que le joueur
       a posée lui-même, et la carte n'affiche que la première phrase. */
    if(deja){ deja.why = deja.why ? `${pas.why} ${deja.why}.` : pas.why; deja.prio = true; }
    else out.push({k:pas.k, lvl:pas.lvl, why:pas.why, libre:true, prio:true, rang:rangDe('cible')});
    if(deja) deja.rang = rangDe('cible');
  }
  /* ENH-245 : satellites refusés, ceux qui sont au sol (un seuil franchi, un
     raid qui les a épargnés) sont un pont, pas une centrale. Celle qui couvre
     la consommation sans eux, marge comprise, passe avant le classement par
     amortissement ; la priorité du joueur reste devant. Autorisés, ils restent
     l'énergie de base que le joueur a choisie.
     ENH-352 : seulement quand l'énergie ne tient plus avec eux. Tant qu'elle
     tient, la centrale coûtait la file et du deutérium à des chantiers plus
     utiles ; la carte `satsRemplaceCartes` la propose le soir ou sur des
     ressources en trop. */
  const rs = satsOk(p) || satsTiennent(p) ? null : remplacementSats(p);
  if(rs) add(rs.k, `Remplace les ${fmt(p.sats)} satellites solaires : sans eux, il manquerait ${fmt(rs.manque)} d'énergie, marge de ${Math.round(satsReglages().margeEnergie * 100)} % comprise. ${B[rs.k].n} ${rs.vise} ${rs.couvre ? 'les couvre' : 'en comble ' + fmt(rs.gain)}, le moins cher par point d'énergie`, false, 'energie');
  /* ENH-352 : le deutérium retient les priorités du joueur. Le synthétiseur
     passe devant le classement : le seul chantier qui le rétablit sans en
     dépenser. Seulement s'il ne fait pas tomber l'énergie (extraSolar). */
  const gd = goulotDeut() ? goulot() : null, syn = gd && ranked.find(u => u.key === 'deut');
  if(syn && !syn.extraSolar)
    add('deut', `Le deutérium retient tes priorités : il en manque ${fmt(gd.manque)}, soit ${dur(gd.heures*3600)} de production. Le synthétiseur le rétablit sans en dépenser`, false, 'mine');
  const best = ranked[0];
  if(best){ const bc = best.extraSolar ? levelCost(B.solar,p.b.solar+1) : levelCost(B[best.key],best.lvl); for(let j=0;j<3;j++) if(bc[j]>pr.cap[j]) add(sk[j], regleTexte('RES_MINE_BLOCKED_BY_STORAGE', 'raison', 'Hangar trop petit pour la suite', {mine:upLabel(best)}), false, 'hangar'); }
  // Un objectif qu'un convoi livre n'a pas besoin du hangar : une livraison n'est pas plafonnée.
  for(const g of ctx.goals||[]) if(g.p===p && !g.livre) for(let j=0;j<3;j++) if(g.cost[j]>pr.cap[j]) add(sk[j], `Hangar trop petit pour ${g.label}`, false, 'hangar');
  if(ctx.wantColony && p===ctx.dep && p.b.shipyard<4){
    if(p.b.robot<2) add('robot', 'Prérequis du chantier spatial.' + centreNote(), false, 'besoin');
    else add('shipyard', 'Prérequis du vaisseau de colonisation.' + centreNote(), false, 'besoin');
  }
  if(ctx.labNeed && p===ctx.labP && p.b.lab<ctx.labNeed && !ctx.researchRunning) add('lab', POURQUOI_LABO + centreNote(), false, 'besoin');
  if(needsOwnCargo(p, ctx.hub) && p.b.shipyard < 2 && ctx.souteManque() > 0){
    if(p.b.robot < 2) add('robot', 'Prérequis du chantier spatial', false, 'besoin');
    else add('shipyard', 'Pour que cette colonie ait ses propres transporteurs', false, 'besoin');
  }
  /* Les règles d'installation et l'équilibre des mines entrent comme les robots
     juste en dessous : des candidats forcés, avant le classement par
     amortissement, mais bornés en prix par rapport à son meilleur pas — sans
     cette borne, une règle « conseil » réécrirait le classement que le
     copilote a construit pour juger. Le Terraformeur n'a pas de borne : une
     planète pleine refuse tout, et lui seul la rouvre. */
  const borne = (c, f) => !!best && mse(...c) <= f * mse(...best.cost);
  if(regleActive('INST_FIELDS_LOW') && !(p.regOff || {}).INST_FIELDS_LOW && casesBasses(p) != null && !reqOk(B.terra.req, p).length)
    add('terra', `Plus que ${casesBasses(p)} cases libres : le Terraformeur en ajoute`);
  const nr8 = regleActive('INST_NANITES_LAGGING') && naniteRetard(p);
  if(nr8 && borne(levelCost(B.nanite, nr8.n + 1), regleParam('INST_NANITES_LAGGING', 'facteurCout', 5)))
    add('nanite', regleTexte('INST_NANITES_LAGGING', 'plan', 'Nanites {n} ici, {max} ailleurs : chaque niveau divise par deux le temps des chantiers de la planète', nr8));
  /* ENH-227 : la règle du retard ne regarde que les autres planètes ; celle-ci
     regarde ce que la montée fait gagner ici. L'une ou l'autre suffit, et
     `add` n'en garde qu'une carte. */
  /* La borne de prix d'abord : elle ne lit que le niveau visé (le suivant), et
     naniteRentable, qui classe les mines trois fois, pesait le tiers d'une
     journée simulée pour une carte que la borne refusait le plus souvent. */
  const np = !nr8 && regleActive('INST_NANITES_PAYBACK')
    && borne(levelCost(B.nanite, (p.b.nanite || 0) + 1), regleParam('INST_NANITES_PAYBACK', 'facteurCout', 5)) && naniteRentable(p);
  if(np)
    add('nanite', regleTexte('INST_NANITES_PAYBACK', 'plan', 'Nanites {vise} : {tNan} de chantier, environ {gain} gagnées sur {mines}', nanitesVars(np)));
  const lr = regleActive('INST_LAB_NETWORK') && !ctx.researchRunning && laboEnRetard(p);
  if(lr && borne(levelCost(B.lab, lr.niveau + 1), regleParam('INST_LAB_NETWORK', 'facteurCout', 3)))
    add('lab', regleTexte('INST_LAB_NETWORK', 'plan', 'Laboratoire {niveau} pour {centre} au centre : avec le Réseau, ce labo compte dans la vitesse de tes recherches', lr));
  /* ENH-464 : la mine du groupe de la planète passe devant le classement et
     devant l'équilibre métal − cristal, sans borne de prix : la rentabilité
     pure la laisse toujours en arrière, c'est tout l'objet de la règle. Si
     elle demande de l'énergie, la centrale passe d'abord, comme pour une
     mine du classement. */
  const mg = regleActive('RES_MINE_GROUPE') && mineDuGroupeEnRetard(p);
  if(mg){
    const u = ranked.find(x => x.key === mg.k);
    const pourquoi = regleTexte('RES_MINE_GROUPE', 'plan', "Planète du groupe {groupe} : sa mine garde un niveau d'avance sur les autres (plus haute : {max}){pourquoi}",
      {groupe:VOC_NOM[mg.k].toLowerCase(), max:mg.max, niveau:mg.niveau, mine:B[mg.k].n, pourquoi:mineWhy(p, mg.k)});
    const sb = !satsSoon && mineSurBoost(p, u, ctx.T);
    if(sb) add(mg.k, `${boostDit(sb)}. ${pourquoi}`, false, 'mine');
    else if(u && u.extraSolar && !satsSoon) add('solar', `${regleTexte('RES_ENERGY_NEXT_MINE', 'raison', 'Énergie pour {mine}', {mine:`${B_SHORT[mg.k]} ${mg.niveau + 1}`})}${horsBoost}. ${pourquoi}`, false, 'mine');
    else add(mg.k, pourquoi, false, 'mine');
  }
  /* ENH-586 : tant que la mine du groupe pousse, les deux autres attendent.
     Le plan prend le premier candidat payable : une mine de métal payable
     passait devant le cristal qui attendait ses ressources, et la planète à
     cristal ne prenait jamais d'avance. */
  const autreMine = k => !!mg && k !== mg.k && ['metal', 'crystal', 'deut'].includes(k);
  const eq = regleActive('RES_MINE_BALANCE') && mineEnRetard(p);
  if(eq && !autreMine(eq.k) && !(ranked.find(u => u.key === eq.k) || {}).extraSolar && borne(levelCost(B[eq.k], p.b[eq.k] + 1), regleParam('RES_MINE_BALANCE', 'facteurCout', 2)))
    add(eq.k, regleTexte('RES_MINE_BALANCE', 'plan', 'Cible métal − cristal : {cible}, actuel : {actuel}{pourquoi}', {cible:signe(eq.cible), actuel:signe(eq.actuel), pourquoi:mineWhy(p, eq.k)}), false, 'mine');
  const rb = regleActive('INST_ROBOTS_TARGET') && robotsEnRetard(p);
  if(rb && borne(levelCost(B.robot, p.b.robot + 1), regleParam('INST_ROBOTS_TARGET', 'facteurCout', 3)))
    add('robot', regleTexte('INST_ROBOTS_TARGET', 'plan', 'Accélère toutes les constructions', rb));
  /* ENH-621 : le silo de missiles, pour des missiles d'interception, sur une
     planète qui garde une défense. Borné en prix comme les robots, et rangé
     derrière les hangars sauf si le profil pousse la défense. */
  const sv = siloAMonter(p);
  if(sv && borne(levelCost(B.silo, sv.niveau + 1), siloReglages().facteurCout))
    add('silo', `Silo de missiles ${sv.niveau + 1} sur ${sv.vise} visés : ${sv.vise * SILO_PLACES} missiles d'interception arrêtent autant de missiles interplanétaires avant qu'ils ne touchent la défense`, false, 'defense');
  /* Des satellites déjà en chantier apportent l'énergie : la centrale, même
     bien classée, serait payée en double (même garde que le secours). */
  for(const u of ranked.filter(u => !(u.key === 'solar' && satsSoon) && !autreMine(u.key)).slice(0,2)){
    const sb = !satsSoon && mineSurBoost(p, u, ctx.T);
    if(sb) add(u.key, boostDit(sb), false, 'mine');
    else if(u.extraSolar && satsSoon) add(u.key, `Meilleur rendement, énergie fournie par les satellites`, false, 'mine');
    else if(u.extraSolar) add('solar', regleTexte('RES_ENERGY_NEXT_MINE', 'raison', 'Énergie pour {mine}', {mine:`${B_SHORT[u.key]} ${u.lvl}`}) + horsBoost, false, 'mine');
    else add(u.key, `Meilleur rendement : amorti en ${dur(u.payback*3600)}${mineWhy(p, u.key)}`, false, 'mine');
  }
  /* Le premier candidat payable l'emporte : ranger la liste, c'est décider
     qui passe devant. Le tri est stable, l'ordre d'ajout départage. */
  out.sort((a, b) => a.rang - b.rang);
  /* ISS-209 : un niveau dont l'énergie dépasse ce que la planète produit, le
     jeu refuse de le lancer, priorité du joueur comprise. ISS-226 : c'est la
     production qui compte, pas le bilan — le jeu a lancé un Terraformeur 5 à
     16 000 avec 16 288 produits et un bilan de +3 886. */
  /* ENH-352 : sous le goulot du deutérium, un chantier hors priorité qui en
     coûte recule derrière ceux qui n'en coûtent pas ; l'ordre reste le même
     à l'intérieur des deux groupes. */
  if(gd){
    const sansDeut = o => o.prio || !(levelCost(B[o.k], o.lvl)[2] > 0);
    out.splice(0, out.length, ...out.filter(sansDeut), ...out.filter(o => !sansDeut(o)));
  }
  const permis = out.filter(o => { const e = energieRequise(B[o.k], o.lvl); return !e || e <= pr.eProd; });
  /* ISS-226 : la dernière case libre est celle du Terraformeur. Tout autre
     bâtiment la prendrait, et la planète resterait pleine pour de bon. Seule
     une priorité du joueur passe, et elle le dit. Sans l'énergie du niveau, le
     Terraformeur attend les satellites (simulateDay) et rien ne prend sa case. */
  const dc = derniereCase(p);
  if(dc && !refused(cardKey('b', p.id, 'terra'))){
    const garde = permis.filter(o => o.prio && o.k !== 'terra')
      .map(o => Object.assign(o, {why:`${o.why} Ce bâtiment prend la dernière case : plus de Terraformeur possible ensuite.`}));
    if(!dc.manque && !chantierOccupe(p, 'terra', ctx.T))
      garde.unshift(permis.find(o => o.k === 'terra') || {k:'terra', lvl:dc.lvl, libre:true,
        why:`Dernière case libre : le Terraformeur ${dc.lvl} en ajoute, tout autre bâtiment la prendrait pour de bon`});
    return garde;
  }
  return permis;
}
/** Les satellites solaires qui apportent `besoin` d'énergie sur cette planète, bonus compris. */
export function satsPourEnergie(p, besoin){
  if(!(besoin > 0)) return 0;
  const satE = satEnergy(p.tmax) * (1 + (S.settings.cls==='collector'?.1:0) + (S.settings.eng?.1:0));
  return Math.ceil(besoin / satE - 1e-9);
}
/**
 * ISS-226 : la planète n'a plus que sa dernière case (seuil `garde` de
 * INST_FIELDS_FULL) et le Terraformeur y est permis. Rend le niveau visé, son
 * énergie, ce qui manque à la production et les satellites qui le comblent ;
 * null sinon.
 */
export function derniereCase(p){
  const l = casesLibres(p), garde = regleParam('INST_FIELDS_FULL', 'garde', 1);
  if(l == null || l < 1 || l > garde) return null;
  if(!regleActive('INST_FIELDS_FULL') || (p.regOff || {}).INST_FIELDS_FULL) return null;
  if(reqOk(B.terra.req, p).length) return null;
  return seuilEnergie(p, B.terra, (p.b.terra || 0) + 1);
}
/**
 * ENH-245 : l'énergie qu'un niveau exige et ce qui manque à la production de la
 * planète pour l'atteindre, en satellites. La production, pas le bilan : c'est
 * elle que le jeu compare au lancement (ISS-226).
 */
export function seuilEnergie(p, def, lvl){
  const requis = energieRequise(def, lvl);
  const manque = Math.max(0, Math.ceil(requis - production(p).eProd));
  return {lvl, requis, manque, n:satsPourEnergie(p, manque)};
}
/**
 * ENH-245 : la planète d'où lancer une recherche qui exige de l'énergie (la
 * Graviton). Le jeu vérifie l'énergie de la planète qui la lance, pas celle de
 * l'empire : parmi celles dont le labo la permet, celle à qui il manque le
 * moins de satellites, en général la plus chaude. Null si aucun labo ne suffit.
 */
export function planeteEnergie(k, lvl, planets){
  let best = null;
  for(const p of planets || S.planets){
    if(!labOkPour(k, p)) continue;
    const s = seuilEnergie(p, T[k], lvl);
    if(!best || s.n < best.n || (s.n === best.n && s.manque < best.manque)) best = Object.assign({p}, s);
  }
  return best;
}
/**
 * ENH-245 : le seuil d'énergie ponctuel que vise cette planète, s'il y en a un.
 * La dernière case (ISS-226), un Terraformeur que le joueur a mis en priorité,
 * ou la Graviton en priorité quand cette planète est la mieux placée pour la
 * lancer. Le plan ne vise jamais de lui-même ni l'un ni l'autre.
 * @returns {{k:string, nom:string, lvl:number, requis:number, manque:number, n:number}|null}
 */
export function seuilPonctuel(p, planets){
  const dc = derniereCase(p);
  if(dc) return Object.assign({k:'terra', nom:B.terra.n}, dc);
  const pr = prios();
  if(pr.some(x => x.kind === 'b' && x.k === 'terra' && x.pid === p.id) && !reqOk(B.terra.req, p).length)
    return Object.assign({k:'terra', nom:B.terra.n}, seuilEnergie(p, B.terra, (p.b.terra || 0) + 1));
  if(pr.some(x => x.kind === 't' && x.k === 'graviton')){
    const g = planeteEnergie('graviton', (S.tech.graviton || 0) + 1, planets);
    if(g && g.p.id === p.id) return {k:'graviton', nom:T.graviton.n, lvl:g.lvl, requis:g.requis, manque:g.manque, n:g.n};
  }
  return null;
}
/** Les chiffres d'une montée de nanites rentable, tels que la carte les dit. */
export function nanitesVars(np){
  return {vise:np.vise, tNan:dur(np.tNan), gain:dur(np.gain),
    mines:np.mines.map(m => `${B_SHORT[m.k]} ${m.lvl}`).join(', ')};
}
/* Une journée simulée coûte 200 ms sur un empire de huit planètes, et chaque
   changement d'onglet en redemandait une, identique, faute de rien avoir
   changé. On garde donc la dernière tant que l'état, l'univers lu et
   l'horloge à `PLAN_TENU_MS` près n'ont pas bougé. La clé est l'état
   entier, sérialisé : un champ oublié dans une liste rendrait un plan faux,
   alors que sérialiser S coûte moins d'une milliseconde. */
const PLAN_TENU_MS = 15e3;
let planTenu = null;
/**
 * Le dernier plan calculé, sans en recalculer un : ce que le panneau montre.
 * @returns {object|null}
 */
export const dernierPlan = () => planTenu ? planTenu.plan : null;
/** Simulates the day: production, queues, and what to launch at each connection. */
export function simulateDay(){
  const now = Date.now();
  let cle = null;
  try{ cle = JSON.stringify(S); }catch(e){}
  if(cle !== null && planTenu && planTenu.cle === cle && planTenu.api === API
     && now >= planTenu.now && now - planTenu.now < PLAN_TENU_MS) return planTenu.plan;
  /* ISS-536 : dans le panneau, un dessin ne refait plus le plan d'un trait
     quand un plan existe. Un relevé toutes les cinq secondes lance un calcul
     découpé ; un clic qui tombait pendant ce calcul (la plupart du temps, sur
     un Mac chargé) trouvait un S sans plan et le refaisait d'un trait, en
     plus du découpé : deux à trois secondes de panneau figé. Il dessine
     désormais le dernier plan, de quelques secondes ; le calcul en cours le
     remplace et redessine, et un second part si le clic a changé l'état. Un
     plan qui a seulement vieilli se refait de même, en arrière-plan. */
  if(planDecoupable() && planTenu && planTenu.api === API && now >= planTenu.now){
    if(planEnCours){ if(planEnCours.cle !== cle) planEnCours.encore = true; return planTenu.plan; }
    /* Seulement vieilli : l'état est celui du plan. Un état changé hors d'un
       calcul (un clic du joueur, Fait, Non) garde son plan d'un trait : la
       carte doit changer sous son doigt, et un dessin qui écrirait dans S ne
       relancera pas de calcul sans fin. */
    if(planTenu.cle === cle){
      planPlusTard(() => { try{ quandNeuf(); }catch(e){ console.error('Copilote : dessin du plan neuf', e); } });
      return planTenu.plan;
    }
  }
  planGen++;
  const plan = journeeSimulee();
  /* Relue après coup : si la simulation laissait une trace dans S, une clé
     prise avant ne retomberait jamais juste. */
  try{ planTenu = {cle:JSON.stringify(S), api:API, now, plan}; }catch(e){ planTenu = null; }
  return plan;
}
/* ENH-517 : avec une dizaine de cibles, un plan tient le panneau une demi-
   seconde ou plus, et le relevé en redemande un toutes les cinq secondes : un
   clic tombé pendant ce temps attendait. Le calcul d'un relevé se déroule
   donc par tranches, chacune dans sa tâche ; un clic passe entre deux. Une
   tranche s'arrête après TRANCHE_MS : assez court pour qu'un clic ne se sente
   pas, assez long pour ne pas multiplier les tâches. Ce n'est pas un réglage
   du jeu, seulement de la mécanique du panneau. */
const TRANCHE_MS = 30;
/* MessageChannel plutôt que setTimeout : Chrome retarde un setTimeout
   imbriqué, pas un message. */
let canal = null;
const fileTaches = [];
function tacheSuivante(f){
  if(typeof MessageChannel !== 'function'){ setTimeout(f, 0); return; }
  /* Ouvert au premier usage : sous Node, un canal ouvert garde le processus
     en vie, d'où unref quand il existe. */
  if(!canal){
    canal = new MessageChannel();
    canal.port1.onmessage = () => { const g = fileTaches.shift(); if(g) g(); };
    if(typeof canal.port1.unref === 'function') canal.port1.unref();
  }
  fileTaches.push(f); canal.port2.postMessage(0);
}
/** Découper n'a de sens que dans une vraie page : sous Node, le harnais attend un rendu immédiat. */
export const planDecoupable = () => typeof requestAnimationFrame === 'function' && typeof performance !== 'undefined';
/**
 * Déroule `etapesJournee(o)` par tranches. Un changement de `S` ou de
 * l'univers entre deux tranches abandonne le calcul : il serait celui d'un
 * état qui n'est plus.
 * @param {object} o comme `journeeSimulee`
 * @param {(r: {plan:object, cle:string, api:object}|null) => void} fini null si abandonné
 * @returns {{abandon: () => void}}
 */
function deroule(o, fini, perime){
  const api = API, it = etapesJournee(o);
  let clos = false;
  const t = {abandon(){ if(clos) return; clos = true; try{ it.return(); }catch(e){ console.error('Copilote : calcul abandonné', e); } }};
  const pas = () => {
    if(clos) return;
    let r;
    try{
      if(API !== api || (perime && perime())){ t.abandon(); fini(null); return; }
      const t0 = performance.now();
      do r = it.next(); while(!r.done && performance.now() - t0 < TRANCHE_MS);
    }catch(e){ t.abandon(); console.error('Copilote : plan découpé', e); fini(null); return; }
    if(r.done){ clos = true; fini({plan:r.value, api}); return; }
    tacheSuivante(pas);
  };
  tacheSuivante(pas);
  return t;
}
/* Chaque plan d'un trait (`simulateDay` qui recalcule) avance ce compteur : un
   calcul découpé parti avant lui est plus vieux que lui, et ne le remplace pas. */
let planGen = 0;
let planEnCours = null;
/* Ce que le panneau redessine quand un plan refait en arrière-plan arrive :
   posé par app.js, rien sous Node. */
let quandNeuf = () => {};
/** @param {() => void} f le dessin à refaire quand un plan neuf arrive */
export function quandPlanNeuf(f){ quandNeuf = typeof f === 'function' ? f : () => {}; }
/**
 * Calcule le plan du jour sans bloquer le panneau, puis appelle `fini` :
 * `simulateDay()` le rend alors sans recalcul.
 *
 * ISS-524 : un relevé qui arrive pendant le calcul ne l'annule plus. Annuler
 * puis repartir, c'était ne jamais finir tant que les relevés se suivent (une
 * page qui charge, une actualisation) : l'écran ne bougeait plus, et un clic
 * finissait par tout recalculer d'un trait. Le calcul en cours va au bout, son
 * plan s'affiche — de quelques secondes plus vieux que le dernier stock lu —
 * et un second calcul part aussitôt sur l'état neuf.
 * Hors d'une vraie page, `fini` part tout de suite.
 * @param {() => void} fini
 */
export function planPlusTard(fini){
  if(!planDecoupable()){ fini(); return; }
  if(planEnCours){ planEnCours.finis.push(fini); planEnCours.encore = true; return; }
  const moi = planEnCours = {finis:[fini], encore:false, gen:planGen, cle:JSON.stringify(S)};
  deroule({}, r => {
    planEnCours = null;
    /* Le plan d'un état un peu plus vieux reste celui qu'on montre jusqu'au
       suivant : la clé posée est celle de l'état d'arrivée, sinon le premier
       dessin le recalculerait d'un trait. Pas si un plan d'un trait, plus
       neuf, est passé entre-temps. */
    if(r && planGen === moi.gen) planTenu = {cle:moi.encore ? JSON.stringify(S) : moi.cle, api:r.api, now:r.plan.now, plan:r.plan};
    /* ISS-539 : le même dessin demandé deux fois ne se fait qu'une fois. */
    for(const f of new Set(moi.finis)){ try{ f(); }catch(e){ console.error('Copilote : dessin après le plan', e); } }
    /* Le dernier dessin demandé repasse sur le plan de l'état neuf. */
    if(moi.encore) planPlusTard(moi.finis[moi.finis.length - 1]);
  });
}
/* ENH-444 : le prévisionnel est la même simulation, poussée sur plusieurs
   jours. Elle coûte trois fois le plan du jour : elle se garde donc tant que
   ce qui dessine le chemin — cibles, files, vols, niveaux — n'a pas bougé, et
   au plus `tenuMinutes`. Le stock qui avance à chaque relevé n'en fait pas
   partie : c'est ce qui empêche les dates du chemin de bouger à chaque
   seconde, la production étant de toute façon une estimation. */
let prevTenue = null;
/** La partie de l'état qui dessine le chemin d'une cible. */
function clePrevision(){
  try{
    return JSON.stringify([S.prio, S.pasAvant, S.timers, S.moves, S.tech, S.day, S.settings, S.colo,
      S.planets.map(p => [p.id, p.b, p.lf, p.ships, p.defs])]);
  }catch(e){ return null; }
}
/**
 * Le plan poussé jusqu'à l'horizon du prévisionnel (`previsionnelReglages`),
 * gardé tant que la clé et la durée le permettent. Ne touche pas au plan du
 * jour : `dernierPlan` et `simulateDay` gardent le leur.
 * @returns {object} même forme que `simulateDay()`
 */
export function simulePrevision(){
  const now = Date.now(), {heures} = previsionnelReglages(), cle = clePrevision();
  if(previsionPrete()) return prevTenue.plan;
  const plan = journeeSimulee(optionsPrevision(heures));
  prevTenue = cle === null ? null : {cle, api:API, now, heures, plan};
  return plan;
}
const optionsPrevision = heures => { const step = Math.max(15, +S.day.interval||90); return {heures, max:Math.ceil(heures*60/step) + 2}; };
/** Le prévisionnel gardé vaut-il encore ? Sans calcul. */
export function previsionPrete(){
  const now = Date.now(), {heures, tenuMinutes} = previsionnelReglages(), cle = clePrevision();
  return cle !== null && !!prevTenue && prevTenue.cle === cle && prevTenue.api === API && prevTenue.heures === heures
     && now >= prevTenue.now && now - prevTenue.now < tenuMinutes*60e3;
}
let prevEnCours = null;
/**
 * ENH-517 : le prévisionnel sans bloquer le panneau, puis `fini` ; le
 * prochain `simulePrevision()` le rend sans recalcul. Un calcul déjà en
 * route n'est pas relancé ; abandonné, il repart (trois fois au plus).
 * @param {() => void} fini
 */
export function previsionPlusTard(fini){
  if(prevEnCours) return;
  if(!planDecoupable()){ fini(); return; }
  const lance = essais => {
    const now = Date.now(), {heures} = previsionnelReglages(), cle = clePrevision();
    /* Le stock qui avance n'est pas dans la clé du prévisionnel : un relevé ne
       l'abandonne pas, seul un changement de ce qui dessine le chemin. */
    prevEnCours = deroule(optionsPrevision(heures), r => {
      prevEnCours = null;
      if(r && cle !== null) prevTenue = {cle, api:r.api, now, heures, plan:r.plan};
      if(r || essais <= 1) fini(); else lance(essais - 1);
    }, () => clePrevision() !== cle);
  };
  lance(3);
}
/** Le jour d'une heure, à l'heure de la machine : la clé des groupes de « Ensuite ». */
const jourLocal = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
/**
 * Le prévisionnel des cibles (ENH-444) : le plan sur plusieurs jours, le
 * chemin de chaque priorité du joueur, et ce que le plan monte ensuite sans
 * cible. Ce que l'onglet Prévu affichera.
 * @returns {{plan:object, chemins:ReturnType<typeof cheminDe>, ensuite:ReturnType<typeof ensuiteDe>}}
 */
export function previsionnel(){
  const plan = simulePrevision();
  const cibles = [...prios(), ...priosLf().map(x => Object.assign({kind:'lf'}, x))];
  const chemins = cheminDe(plan, cibles, S.planets);
  // ENH-446 : chaque chemin contre son chemin engagé.
  const {suivi, change} = suisChemins(chemins, Date.now(), plan.now, plan.now + previsionnelReglages().heures * 3600e3);
  return {plan, chemins, ensuite:ensuiteDe(plan, chemins, jourLocal), suivi, change};
}
/**
 * ENH-589 : les chemins des cibles si l'empire les servait une à une, dans
 * l'ordre `cles` (`prioCle`), sur l'horizon du prévisionnel. `S.prio` est
 * remis tel quel en sortant : rien n'est réordonné tant que le joueur n'a pas
 * choisi. Deux appels coûtent plus d'une seconde : au clic ou à la pose
 * d'une cible seulement, jamais à chaque relevé.
 * @param {string[]} cles
 * @returns {object[]} les chemins (`cheminDe`)
 */
export function cheminsDansLOrdre(cles){
  const garde = S.prio;
  try{
    prioOrdonne(cles);
    const plan = journeeSimulee(Object.assign(optionsPrevision(previsionnelReglages().heures), {uneCible:true}));
    return cheminDe(plan, [...prios(), ...priosLf().map(x => Object.assign({kind:'lf'}, x))], S.planets);
  }finally{ S.prio = garde; }
}
/**
 * La journée elle-même, sans mémoire : `simulateDay` la garde quinze secondes.
 * @param {{heures?:number, max?:number}} [o] l'horizon et le plafond de
 *   connexions du prévisionnel ; rien pour le plan du jour.
 */
function journeeSimulee(o = {}){
  /* Appelée pendant un dessin, la simulation ne lit rien de ce qu'il garde :
     ses planètes changent sous elle. */
  return sansTenue(() => {
    const it = etapesJournee(o);
    for(;;){ const r = it.next(); if(r.done) return r.value; }
  });
}
/**
 * La même journée, qui rend la main avant chaque connexion simulée (ENH-517) :
 * `planPlusTard` la déroule par tranches, pour qu'un clic passe entre deux.
 * Entre deux tranches, `S` est l'état réel : la copie de la simulation ne
 * vit que pendant qu'elle avance.
 */
function* etapesJournee(o = {}){
  /* La copie porte l'id de sa planète : plus bas, `S.planets` est remplacé par
     cette liste, et sans id le centre choisi par le joueur devenait
     introuvable — `centreIndex()` retombait en silence sur le choix
     automatique pour tout le reste de la journée simulée. */
  const now = Date.now(), real = {tech:S.tech, planets:S.planets};
  /* ENH-589 : « Une cible à la fois », coupée par défaut. `o.uneCible` la
     force pour la comparaison d'ordres, qui simule l'option sans l'allumer. */
  const focus = o.uneCible != null ? !!o.uneCible : !!S.day.uneCible, focusSources = uneCibleReglages().sources;
  const target = coloTarget();
  /* ISS-144 : l'écart d'énergie lu dans le jeu (`eAdj`, la consommation des
     formes de vie entre autres) voyage avec la copie. Sans lui, la journée
     simulée recalculait un bilan positif sur une planète que le jeu montre en
     négatif, et proposait une mine au lieu de la centrale. */
  const P = S.planets.map((p,i)=>({i, id:p.id, name:p.name, coords:p.coords, tmax:p.tmax, cases:p.cases, sats:p.sats, eAdj:p.eAdj, boostE:p.boostE, foreusesAvant:p.foreusesAvant, energyAt:p.energyAt, b:Object.assign({},p.b), ships:flotteAuSol(p, now), st:projectResources(p, now), liv:livraisons(p).filter(l=>l.at>now), bq:now, bqKey:null, sq:now, flou:chantierFlou(p), lf:Object.assign({},p.lf||{}), lfq:{lfbuilding:now, lfresearch:now}, vie:p.vie, gid:p.gid, crawlers:p.crawlers, overload:p.overload, satsOk:p.satsOk, def:p.def, defs:p.defs ? Object.assign({},defsAuSol(p, now)) : p.defs, missiles:missilesAuSol(p, now) || undefined, defModele:p.defModele, defPalier:p.defPalier, regOff:p.regOff, race:p.race}));
  /* Les lunes qui ont du stock, comme sources des convois de palier
     (demande de Wilfried, 2026-12-21) : 40 M de butin d'expédition sur une
     lune, et des cibles qui attendaient ce qu'elle a. Une lune ne produit
     rien et ne reçoit pas de convoi ici : seuls son stock et ses
     transporteurs comptent. Son deutérium reste, carburant de ses
     expéditions (ENH-660), sauf celui du vol. */
  // ENH-680 : lunes coupées, leur stock redescend d'abord sur la planète.
  const LUNES = !luneAbrite() ? [] : S.planets.map((p, i) => {
    const L = p.lune, st = L && L.stock;
    if(!st || !p.coords || !L.gid) return null;
    const ships = {}; for(const k of ['lc', 'sc']) if(+(L.ships || {})[k] > 0) ships[k] = +L.ships[k];
    return {i, id:p.id + ':lune', lune:true, gid:String(L.gid), nom:luneNomDe(p), coords:p.coords, st:[+st.m || 0, +st.c || 0, +st.d || 0], ships, liv:[]};
  }).filter(Boolean);
  /* ISS-411 : le reste d'un lot de défense commencé, lu sur les vraies
     planètes avant que la copie ne les remplace. */
  const restesLot = S.planets.map(p => lotDefReste(p, now, lotDefenseHeures()));
  const expoBusy = [], expoDeja = {};
  const fleetReturns = (S.timers||[]).filter(t=>t.kind==='x' && (t.k==='fleet'||t.k==='expo') && !t.done && t.end>now).map(t=>t.end).sort((a,b)=>a-b);
  const sim = {tech:Object.assign({},S.tech), rq:now, ev:[], colShip:colBuilt(), colReady:colBuilt()?now:Infinity, colSent:colSentNow(), rSince:{}, away:{}, paliers:new Set(), vagues:new Set()};
  /* La file lue dans l'encadré du chantier (ISS-246) : le minuteur du jeu ne
     dit que la fin du lot en cours, la file va jusqu'au dernier. Chaque lot
     arrive au sol à sa fin ; le chantier reste occupé jusque-là. */
  S.planets.forEach((rp, i)=>{
    const p = P[i];
    if(!p || p.flou || !rp.fileChantier) return;
    p.fileLots = [];
    for(const lot of calendrier(rp, rp.fileChantier).lots){
      if(lot.fin <= now) continue;
      p.sq = Math.max(p.sq, lot.fin);
      if(!lot.piece) continue;
      const fait = now < lot.premiere ? 0 : Math.min(lot.n, 1 + Math.floor((now - lot.premiere) / Math.max(1, lot.u)));
      const reste = lot.n - fait;
      if(reste <= 0) continue;
      p.fileLots.push({cat:lot.piece.cat, k:lot.piece.k, n:reste, fin:lot.fin});
      sim.ev.push({at:lot.fin, fn:()=>addBuilt(p, {[lot.piece.k]:reste})});
    }
  });
  /* ISS-695 : ce qu'il manque de soute à l'empire entier. Le plan envoie
     lui-même les transporteurs d'une colonie, puis la voyait vide et lui en
     faisait construire dix de plus, à chaque convoi. Aucun vol simulé ne perd
     de vaisseau : le compte se fait une fois, ici, tant que S est encore
     l'état réel (la simulation y met ses planètes), et ne bouge ensuite que
     des lots que le plan commande. */
  const transp = transporteursReglages();
  const souteTransporteurs = ships => ['lc','sc'].reduce((a,k)=>a+((ships||{})[k]||0)*shipStats(k).cargoEff, 0);
  let souteEmpire = souteDesConvois(now);
  for(const p of P) for(const l of p.fileLots||[]) souteEmpire += souteTransporteurs({[l.k]:l.n});
  for(const t of S.timers||[]){
    const p = P[planetIndexById(t.pid)];
    if(p && t.kind==='x' && t.k==='shipyard' && t.manual && t.ships && !t.done && t.end>now && !(p.fileLots && dansFileLue(S.planets[p.i], t))) souteEmpire += souteTransporteurs(t.ships);
  }
  const souteManque = () => P.reduce((a,p)=>{ const r = production(p); return a + r.m + r.c + r.d; }, 0) * transp.heuresProd - souteEmpire;
  const busy = [];
  for(const t of S.timers||[]){
    if(t.done || t.end<=now) continue;
    const pi = planetIndexById(t.pid);
    if(t.kind==='t' && T[t.k]){ sim.rq=Math.max(sim.rq,t.end); busy.push({q:'Recherche · '+planetRef(labPlanet()), what:timerLabel(t), end:t.end, p:pi, kind:'t', k:t.k}); sim.ev.push({at:t.end, fn:()=>{ sim.tech[t.k]=Math.max(sim.tech[t.k],t.lvl); }}); }
    else if(t.kind==='b' && P[pi]){ const p=P[pi]; p.bq=Math.max(p.bq,t.end); p.bqKey=t.k; busy.push({q:'Bâtiment · '+planetRef(p), what:timerLabel(t), end:t.end, p:pi, kind:'b', k:t.k, nom:B[t.k] ? `${B[t.k].n} ${t.lvl}` : ''}); sim.ev.push({at:t.end, fn:()=>{ p.b[t.k]=Math.max(p.b[t.k],t.lvl); }}); }
    else if(t.kind==='x' && t.k==='expo'){ expoBusy.push(t.end); busy.push({q:'Flotte', what:timerLabel(t), end:t.end, p:pi}); if(t.manual && t.ships && P[pi]){ const p=P[pi]; for(const [k,n] of Object.entries(t.ships)) p.ships[k]=Math.max(0,(p.ships[k]||0)-n); sim.ev.push({at:t.end, fn:()=>{ for(const [k,n] of Object.entries(t.ships)) p.ships[k]=(p.ships[k]||0)+n; }}); } }
    else if(t.kind==='x' && t.k==='fleet'){ busy.push({q:'Flotte', what:timerLabel(t), end:t.end, p:pi}); if(t.manual && t.ships && P[pi]){ const p=P[pi]; for(const [k,n] of Object.entries(t.ships)) p.ships[k]=Math.max(0,(p.ships[k]||0)-n);
      /* ISS-174 : un Stationner laisse ses vaisseaux là où il va : les rendre
         au départ faisait reproposer l'envoi à vide sitôt lancé. Leur
         arrivée se crédite avec `stationnersEnRoute`, plus bas. */
      if(!(t.mission === 4 && t.dest)) sim.ev.push({at:t.end, fn:()=>{ for(const [k,n] of Object.entries(t.ships)) p.ships[k]=(p.ships[k]||0)+n; }}); } }
    else if(t.kind==='x' && t.k!=='sats' && (t.k==='shipyard' || t.queue==='shipyard') && P[pi]){ const p=P[pi]; p.sq=Math.max(p.sq,t.end); busy.push({q:'Chantier spatial · '+planetRef(p), what:timerLabel(t), end:t.end, p:pi, tuile:+t.techId || 0}); if(t.manual && t.ships && !(p.fileLots && dansFileLue(S.planets[pi], t))) sim.ev.push({at:t.end, fn:()=>addBuilt(p, t.ships)}); }
    else if(t.kind==='x' && (t.queue==='lfbuilding' || t.queue==='lfresearch') && P[pi]){ const p=P[pi]; p.lfq[t.queue]=Math.max(p.lfq[t.queue],t.end); busy.push({q:'Forme de vie · '+planetRef(p), what:timerLabel(t), end:t.end, p:pi, kind:'lf', queue:t.queue, id:+t.techId || lfCaseQuiMonte(S.planets[pi], t.queue)}); }
    else if(t.kind==='x' && t.k==='sats' && P[pi]){ const p=P[pi]; p.sq=Math.max(p.sq,t.end); p.satPending=t.end; busy.push({q:'Chantier spatial · '+planetRef(p), what:timerLabel(t), end:t.end, p:pi, kind:'sats'}); sim.ev.push({at:t.end, fn:()=>{ p.sats+=t.n||0; p.satPending=0; }}); }
    else if(t.kind==='x' && t.k==='colship'){ const p=P[planetIndexById(S.colo.fromId)]||P[0]; p.sq=t.end; sim.colShip=true; sim.colReady=t.end; busy.push({q:'Chantier spatial', what:'Vaisseau de colonisation', end:t.end, p:pi}); }
    /* Un chantier que le relevé n'a pas su nommer : le jeu n'écrit pas toujours
       l'identifiant de ce qu'il construit, et le minuteur arrive alors sans
       technologie. Il ne vaut plus que par sa file — et sa file suffit. Sans
       ces deux lignes il n'existait que pour les tuiles du jeu, qui se fient à
       `queue`, pendant que le plan, qui se fiait à `kind`, relançait sur une
       planète déjà prise. On ne sait pas ce qui monte : la file est occupée,
       aucun niveau ne s'ajoute à la fin. */
    else if(t.kind==='x' && t.queue==='building' && P[pi]){ const p=P[pi]; p.bq=Math.max(p.bq,t.end); busy.push({q:'Bâtiment · '+planetRef(p), what:timerLabel(t), end:t.end, p:pi}); }
    else if(t.kind==='x' && t.queue==='research'){ sim.rq=Math.max(sim.rq,t.end); busy.push({q:'Recherche · '+planetRef(labPlanet()), what:timerLabel(t), end:t.end, p:pi}); }
  }
  /* Les expéditions en vol, prises sur les mouvements de flotte du jeu
     (mission 15, trajet de retour). Les compter sur les seuls minuteurs les
     sous-comptait : un retour sans minuteur et le plan voyait un emplacement
     libre là où le jeu affichait « Expéditions 2/2 », donc proposait une
     expédition de plus qu'il n'en existe. Le minuteur du jeu porte l'heure
     d'arrivée du mouvement, d'où le dédoublonnage — après la boucle, pour que
     ce que les minuteurs ont posé soit déjà là. */
  for(const m of S.moves||[]){
    if(m.mission !== 15 || !m.ret) continue;
    const fin = m.arrival*1000;
    if(fin > now && !expoBusy.includes(fin)) expoBusy.push(fin);
  }
  /* Un rapatriement parti dans le jeu sans passer par « Lancé » : le plan n'en
     savait rien et reproposait la même carte à chaque passage, comme si le
     joueur n'avait rien fait. Les mouvements de flotte le disent — Transporter
     et Stationner, trajet aller ou retour — et la planète d'où partent les
     vaisseaux n'a plus de rapatriement à faire tant qu'ils volent.
     Les mouvements ne disent pas combien de vaisseaux partent : la flotte à
     quai reste donc comptée comme présente. C'est la carte qui cesse de
     revenir, pas la soute qui se déduit. */
  for(const m of S.moves||[]){
    if(m.mission !== 3 && m.mission !== 4) continue;
    const fin = m.arrival*1000; if(fin <= now) continue;
    const depart = m.ret ? m.dest : m.origin;
    const i = S.planets.findIndex(p => p.coords === depart);
    if(i >= 0 && P[i]){ P[i].transferAt = Math.max(P[i].transferAt||0, fin); P[i].volJeu = P[i].transferAt; }
  }
  /* ISS-174 : des transporteurs en Stationner vers une planète de l'empire y
     arrivent, et elle n'a plus à les attendre d'un nouvel envoi à vide. */
  for(const v of stationnersEnRoute(S.timers, S.moves, now)){
    const d = P[S.planets.findIndex(p => p.coords === v.dest)]; if(!d) continue;
    d.aVideAt = Math.max(d.aVideAt||0, v.at);
    sim.ev.push({at:v.at, fn:()=>{ for(const [k,n] of Object.entries(v.ships)) d.ships[k]=(d.ships[k]||0)+n; }});
  }
  /* Le chiffre que le jeu affiche lui-même — « Expéditions 2/2 » — complète ce
     que les minuteurs et les mouvements ont donné. Eux connaissent l'heure de
     retour, lui ne connaît qu'un nombre : il passe donc en dernier, et ses
     entrées expirent quand la lecture cesse d'être fiable. Sans ça, le plan
     proposait une expédition de plus que le jeu n'en accepte dès que le joueur
     n'ouvrait pas la page Mouvements de flotte. */
  const expoRead = expoInFlight();
  if(expoRead) while(expoBusy.length < expoRead.n) expoBusy.push(expoRead.at + EXPO_READ_TTL);
  /* Les cargaisons en vol se posent dans la journée simulée à leur heure
     d'arrivée, sans plafond : une livraison peut dépasser le hangar, seule la
     production s'y arrête (`accrue`). Une construction qu'un convoi finance
     tombe donc à la première connexion après son arrivée. */
  for(const q of P) for(const l of q.liv) sim.ev.push({at:l.at, fn:()=>{ l.cargo.forEach((x,j)=>{ q.st[j] += x; }); q.liv = q.liv.filter(e=>e!==l); }});
  const iv = Math.max(15,+S.day.interval||90)/60;
  // Les alertes se lisent sur l'état réel, avant que la simulation ne prenne
  // la place de S.planets : ce sont les ennuis d'aujourd'hui, pas ceux prévus.
  // Trié par sévérité, l'ordre des planètes conservé à sévérité égale : sans
  // cela un Urgent de la deuxième planète se lit sous un Attention de la
  // première, et le joueur à quatre planètes balaie la carte de travers.
  const alerts = S.planets.flatMap(p=>planetAlerts(p).map(a=>Object.assign({pid:p.id}, a))).sort((a,b)=>(a.sev==='bad'?0:1)-(b.sev==='bad'?0:1));
  /* Les constats des règles, sur le même état réel et pour la même raison. Ils
     marquent plus bas les cartes de la première connexion qui leur répondent. */
  const cs = constats();
  const lfSusp = new Map(S.planets.map(p => [p.id, lfSuspendu(p)]));
  S.tech = sim.tech; S.planets = P;
  try{
    const startV = P.reduce((a,p)=>{ const r=production(p); return a+mse(r.m,r.c,r.d); },0);
    const accrue = (a,b)=>{ if(b<=a) return; const h=(b-a)/36e5; for(const p of P){ const pr=production(p); [pr.m,pr.c,pr.d].forEach((r,j)=>{ if(r>0 && p.st[j]>=pr.cap[j]) return; p.st[j] = r>0 ? Math.min(pr.cap[j], p.st[j]+r*h) : Math.max(0, p.st[j]+r*h); }); } };
    let cur = now;
    const advance = to=>{ sim.ev.sort((x,y)=>x.at-y.at); while(sim.ev.length && sim.ev[0].at<=to){ const e=sim.ev.shift(); accrue(cur, Math.max(cur,e.at)); cur=Math.max(cur,e.at); e.fn(); } accrue(cur,to); cur=Math.max(cur,to); };
    const can = (p,c,res)=>c.every((x,j)=>p.st[j]-x >= (res?res[j]:0)-1e-6);
    const pay = (p,c)=>c.forEach((x,j)=>p.st[j]-=x);
    const missOf = (p,c)=>c.map((x,j)=>Math.max(0,Math.ceil(x-p.st[j])));
    /* Le délai compte les convois encore en vol vers la planète : ceux que la
       simulation n'a pas encore posés. Sans horizon ici — la borne des 24 h
       est celle de l'affichage, pas celle des objectifs. */
    const wait = (p,c)=>whenAffordable(p, c, {st:p.st, at:cur, evs:p.liv||[], horizon:1e7}).secs;
    const finance = (p,c)=>whenAffordable(p, c, {st:p.st, at:cur, evs:p.liv||[]});
    const sessions = [];
    let goals = [];
    /* Le rang de pose, par clé d'objectif : c'est lui qui arbitre où vont les
       rapatriements de l'empire. L'ordre du tableau `goals` ne pouvait pas le
       dire — la clé d'une priorité change dès que son pas avance, et le nouvel
       objectif part en fin de tableau, si bien que la destination tournait
       d'une session à l'autre. La boucle des priorités le réécrit à chaque
       session depuis la liste du joueur, qui en est la seule source — et un
       objectif le garde depuis sa pose : une priorité qui s'accomplit en cours
       de journée fait descendre les suivantes sans changer leur ordre. */
    let prioRang = new Map();
    const RES = ['métal','cristal','deutérium'];
    /* Un palier livré (ENH-70) se retient en entier sur la destination, et pas
       seulement le pas du moment : sans quoi, entre Robots 7 et Robots 8, le
       reste du convoi partait dans une mine et il fallait un second
       transport. La retenue s'arrête au stock présent : elle protège ce qui
       est arrivé, elle ne gèle pas ce qui n'est pas encore là. */
    /* ISS-555 : une priorité lointaine n'épargne pas encore ; elle commence
       quand son échéance entre dans l'horizon. Ce qu'un convoi lui a livré
       reste à elle. */
    const horizonEpargne = epargneHorizonH();
    /* ISS-625 : les heures qu'il faut à l'empire entier, stock et livraisons
       en route compris, pour réunir le prix d'une cible du joueur. Les
       rapatriements la servent depuis tout l'empire (ISS-596) : l'horizon
       d'ISS-555 se compte donc sur cette horloge, pas sur la seule
       production de sa planète. Astrophysique 16 sur M 79 8 (19/12) : 3 M de
       cristal y manquaient, plus de 24 h de production locale, et la cible ne
       gardait rien ; les cases de forme de vie mangeaient ce que les convois
       venaient d'apporter. Choix de Wilfried : garder dès que l'empire la
       réunit dans l'horizon. Lu une fois par session et par cible. */
    const heuresEmpire = (g, Tm)=>{
      if(g.empT === Tm) return g.empH;
      const st = [0,0,0], r = [0,0,0];
      for(const x of P){
        const px = production(x); r[0] += Math.max(0, px.m||0); r[1] += Math.max(0, px.c||0); r[2] += Math.max(0, px.d||0);
        for(let j = 0; j < 3; j++) st[j] += Math.max(0, x.st[j]) + (x.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0);
      }
      let h = 0;
      g.cost.forEach((c,j)=>{ const d = c-st[j]; if(d>0) h = Math.max(h, r[j]>0 ? d/r[j] : Infinity); });
      g.empT = Tm; g.empH = h;
      return h;
    };
    /* La part que chaque planète met de côté pour la vague d'une recherche
       longue (`poseVague`) : elle reste chez elle, mais rien ne la dépense. */
    const miseVague = new Map();
    const reserveOf = (p, Tm, skip, only)=>{ const pr=production(p), r=[pr.m,pr.c,pr.d], out=[0,0,0]; for(const g of goals){ if(g.p!==p || g===skip || (only && g!==only)) continue; let h=Math.max(0,(g.deadline-Tm)/3600e3); const livre = g.palier && sim.paliers.has(g.palier.id); if(g.lf && !livre) continue; if(h > horizonEpargne && !livre){ const he = isFinite(g.rang) ? heuresEmpire(g, Tm) : Infinity; if(!(he <= horizonEpargne)) continue; h = he; } g.cost.forEach((x,j)=>{ const pas = Math.max(0, x - r[j]*h); out[j] += livre ? Math.max(pas, Math.min(g.palier.cost[j], p.st[j])) : pas; }); } const mv = only ? null : miseVague.get(p); if(mv) mv.res.forEach((x,j)=>{ out[j] += x; }); return out; };
    /* Une priorité de forme de vie ne retient rien tant qu'aucun convoi ne
       l'a servie : les mines ne ralentissent pas pour une case en attente
       (choix d'ENH-143). Ce qu'un convoi lui a livré, en revanche, lui reste. */
    /* Les objectifs qui retiennent quelque chose sur la planète, nommés : le
       joueur qui voit une carte attendre doit pouvoir lire pour quoi la
       planète épargne. `skip` est celui que la carte sert elle-même, qui ne
       la retient pas. */
    /* Le stock qu'une cible a reçu par convoi, et qu'elle garde jusqu'à son lancement. */
    const livreDe = p=>{ const out=[0,0,0]; for(const g of goals){ if(g.p!==p || !g.palier || !sim.paliers.has(g.palier.id)) continue; g.palier.cost.forEach((x,j)=>{ out[j] += Math.min(x, Math.max(0, p.st[j])); }); } return out; };
    const heldByOf = (p, Tm, skip)=>goals.filter(g=>g.p===p && g!==skip && reserveOf(p,Tm,null,g).some(x=>x>0)).map(g=>g.label).concat(miseVague.has(p) ? [miseVague.get(p).label] : []).join(' et ');
    /* Le hangar de `q` est au seuil de « Stockage plein », ou y sera avant
       l'horizon de « bientôt plein ». */
    const debordeBientot = (q, j)=>{
      const pr = production(q), cap = pr.cap[j], r = Math.max(0, [pr.m, pr.c, pr.d][j]||0);
      return cap > 0 && (q.st[j] >= cap*regleParam('RES_STORAGE_FULL', 'seuil', .98) || (r > 0 && (cap-q.st[j])/r <= horizonPlein(q, j)/3600));
    };
    const setGoal = (key, label, cost, p, Tm, livre)=>{
      let g = goals.find(x=>x.key===key);
      if(g) return g;
      /* Un objectif livré par convoi n'attend pas que la planète le loge :
         son échéance est la session suivante, et la planète garde ce qu'elle
         a pour lui en attendant le convoi. */
      let w = wait(p, cost); if(!isFinite(w)){ if(!livre) return null; w = 0; }
      const pr=production(p), r=[pr.m,pr.c,pr.d];
      let bott=0, worst=-1; cost.forEach((x,j)=>{ const t = x>p.st[j] ? (x-p.st[j])/Math.max(r[j],1e-9) : 0; if(t>worst){ worst=t; bott=j; } });
      g = {key, label, cost, p, deadline: Tm + w*1000 + iv*3600e3, res:RES[bott], since:Tm,
        rang: prioRang.has(key) ? prioRang.get(key) : Infinity};
      goals.push(g); return g;
    };
    const dropGoal = key=>{ goals = goals.filter(g=>g.key!==key); };
    /* ISS-372 — ce qu'une planète qui livre garde pour elle : les chantiers
       que sa file de bâtiments enchaînera (`gardeSource` de rules.json), et
       l'épargne de ses objectifs. Seul le prochain était gardé : le deuxième
       chantier prévu partait dans un convoi, et la planète attendait ensuite
       sa propre production pour le lancer. Un chantier suivant ne retient que
       ce que la production n'aura pas couvert à son départ ; le premier se
       garde en entier, comme avant.
       La chaîne ne dépend que de la planète à cette session : on la garde,
       sauf si un paiement a changé son stock. L'épargne, elle, suit les
       objectifs et se relit à chaque appel. */
    const chaines = new Map();
    const dispo = {};
    /* `vague` : les ressources que la planète garde pour une recherche livrée
       en une seule vague. Le stock qui s'y entasse n'est pas à elle : sans ce
       masque, il rendait payables des chantiers qu'elle ne se serait jamais
       offerts sur sa production, et la recherche ne se réunissait plus
       (Indigo y mettait 17 M de cristal, save du 2026-12-26). */
    const chaineDe = (q, Tm, vague)=>{
      const c0 = chaines.get(q), cle = `${Tm}|${q.st.join(',')}|${q.bq}|${vague ? vague.map(x=>x>0 ? 1 : 0).join('') : ''}`;
      if(c0 && c0.cle === cle) return c0.pas;
      const {chantiers, heures} = gardeSourceReglages(), pas = [];
      /* Le chantier en cours monte déjà : la copie le compte acquis, sans quoi
         `pickBuildings` le reproposait et la garde payait deux fois le même. */
      const b = Object.assign({}, q.b);
      if(q.bq > Tm && q.bqKey && B[q.bqKey]) b[q.bqKey] = (b[q.bqKey]||0) + 1;
      let t = Math.max(Tm, q.bq||Tm);
      const pr = production(q), r = [pr.m,pr.c,pr.d];
      for(let n=0; n<chantiers; n++){
        if(n > 0 && t - Tm > heures*3600e3) break;
        const copie = Object.assign({}, q, {b});
        const c = pickBuildings(copie, {T:Tm, iv, goals:[]})[0];
        if(!c) break;
        /* Un premier chantier que la planète ne se paie pas dans l'horizon
           n'est pas « prévu » : HQ 88 4 gelait 5 M de métal pour une Centrale
           solaire 31 à 14,4 M, payable dans trois jours, et l'encart de
           livraison n'offrait plus que son deutérium (constaté par Wilfried
           le 2026-12-08). Ce qu'elle donne ne la retarde que d'autant.
           La chaîne garde ensuite ses heures d'avant : seul ce seuil change. */
        if(n === 0){
          const cout = levelCost(B[c.k], c.lvl);
          const h = Math.max(0, ...cout.map((x,j)=>{ const a = vague && vague[j] > 0 ? 0 : q.st[j]; return x > a ? (x - a) / Math.max(r[j], 1e-9) : 0; }));
          if(Math.max(t, Tm + h*3600e3) - Tm > heures*3600e3) break;
        }
        pas.push({cost:levelCost(B[c.k], c.lvl), h:(t-Tm)/3600e3, premier:n === 0});
        t += buildTime(c.k, c.lvl, copie)*1000;
        b[c.k] = c.lvl;
      }
      chaines.set(q, {cle, pas});
      return pas;
    };
    /* `seul` : le secours d'une planète bridée ne laisse à la source que son
       prochain chantier. La bridée perd de la production à chaque heure, un
       chantier suivant de la source ne perd que du temps. */
    const gardeSource = (q, Tm, seul, vague)=>{
      const pr = production(q), r = [pr.m,pr.c,pr.d].map(x=>Math.max(0, x||0)), mise = reserveOf(q, Tm);
      const keep = [0,0,0], cumul = [0,0,0];
      for(const x of chaineDe(q, Tm, vague).slice(0, seul ? 1 : Infinity)) x.cost.forEach((c,j)=>{ cumul[j] += c; keep[j] = Math.max(keep[j], x.premier ? cumul[j] : cumul[j] - r[j]*x.h); });
      return keep.map((x,j)=>x+mise[j]);
    };
    /* `reserveOf` somme les objectifs d'une même planète : deux réserves la
       gèlent entière, jusqu'à ce que les deux soient payables. Tant qu'une
       priorité du joueur épargne ici, le moteur ne s'en donne donc pas un
       second de son propre chef — la recherche critique et le vaisseau de
       colonisation attendent leur tour, et leur ligne d'attente le dit. */
    const epargnePrio = p => goals.some(g=>g.p===p && g.key.startsWith('prio:'));
    /* Lu une fois : les priorités ne changent pas pendant la journée simulée. */
    const laisser = laisseProduire();
    for(const Tm of sessionTimes(now, o.heures, o.max)){
      if(sessions.length){ S.tech = real.tech; S.planets = real.planets; yield; S.tech = sim.tech; S.planets = P; }
      advance(Tm);
      const acts=[], waits=[], soft=[];
      /* ENH-562 : les kits des expéditions que cette session peut lancer, sur
         les planètes que le lancement plus bas choisira, au même classement.
         Ailleurs, les transporteurs servent les convois : garder un kit
         partout bloquait tous les convois dès que le boosteur grossissait les
         kits (Nanites 4, 2026-12-13 : 0 GT libre sur neuf planètes). */
      const kits = new Map();
      {
        const reste = new Map(P.map(p=>[p, Object.assign({}, p.ships)])), deja = Object.assign({}, expoDeja);
        const n = Math.max(0, expoCap(sim.tech.astro, Tm) - expoBusy.filter(e=>e>Tm).length);
        for(let k=0; k<n; k++){
          const x = P.map(p=>{ const f = expoFleet(reste.get(p), p), c = f ? expoCible(p, Tm, deja, f.ships) : null; return {p, f, cible:c}; })
            .filter(x=>x.f && x.cible && x.cible.tgt)
            .map(x=>Object.assign(x, expoScore(x.f, x.p.coords, Tm, deja, x.cible)))
            .sort((a,b)=>b.score-a.score || b.f.cargo-a.f.cargo)[0];
          if(!x) break;
          const kit = kits.get(x.p) || {}, sol = reste.get(x.p);
          for(const [j, m] of Object.entries(x.f.ships)){ kit[j] = (kit[j]||0) + m; sol[j] = Math.max(0, (sol[j]||0) - m); }
          kits.set(x.p, kit);
          deja[x.cible.sys] = (deja[x.cible.sys]||0) + 1;
        }
      }
      const libreDe = q => flotteLibre(q, kits.get(q) || null);
      /* Tout ce qu'un bâtiment de cette planète est en train de réunir, sans
         limite de délai : ce que la production n'aura pas couvert d'ici là. */
      const softAll = p=>{ const pr=production(p), r=[pr.m,pr.c,pr.d], out=[0,0,0]; for(const x of soft){ if(x.p!==p) continue; x.cost.forEach((c,j)=>out[j]+=Math.max(0, c - r[j]*(x.eta/3600+iv))); } return out; };
      const softRes = p=>{ const pr=production(p), r=[pr.m,pr.c,pr.d], out=[0,0,0]; for(const x of soft){ if(x.p!==p || !(x.eta<=3*3600)) continue; x.cost.forEach((c,j)=>out[j]+=Math.max(0, c - r[j]*(x.eta/3600+iv))); } return out; };
      const labP = P[centreIndex()] || P.reduce((a,p)=>p.b.lab>a.b.lab?p:a, P[0]);
      /* D'où part la colonie : un vaisseau déjà à quai est un fait et passe
         devant tout ; sinon c'est le centre, parce que c'est lui qui porte le
         chantier de l'empire. `S.colo.fromId` garde ses autres usages — le
         classement des positions part toujours de là — mais il ne décide plus
         où le vaisseau se construit : le centre est désormais le seul levier,
         au lieu de deux qui pouvaient se contredire. */
      const dep = P[colShipAt()>=0 ? colShipAt() : centreIndex()] || P[planetIndexById(S.colo.fromId)] || P[0];
      const wantColony = S.day.focus!=='eco' && P.length < maxPlanets() && !sim.colSent;
      const nr = nextResearch();
      if(nr.labNeed && labP.b.lab<nr.labNeed && labP.bq<=Tm && sim.rq<=Tm){
        const c = levelCost(B.lab, labP.b.lab+1);
        if(can(labP,c,reserveOf(labP,Tm))){ pay(labP,c); const d=buildTime('lab',labP.b.lab+1,labP), L=labP.b.lab+1, pp=labP, fin=Tm+d*1000; pp.bq=fin; pp.bqKey='lab'; sim.ev.push({at:fin, fn:()=>{ pp.b.lab=Math.max(pp.b.lab,L); }}); acts.push({q:'Bâtiment · '+planetRef(pp), what:`${B.lab.n} ${L}`, why:POURQUOI_LABO + centreNote(), cost:c, dur:d, end:fin, kind:'b', k:'lab', lvl:L, p:pp.i}); }
      }
      const labBusy = labP.bq>Tm && labP.bqKey==='lab';
      /* « Devant, seule » : rien ne s'empile sur une planète où une priorité du
         joueur épargne. L'objectif d'une priorité de recherche porte la clé
         `t:`, comme n'importe quelle recherche, donc `epargnePrio` ne le
         reconnaît pas à sa clé — et un labo occupé peut retarder sa pose d'une
         session ou deux, le temps qu'un objectif spontané s'installe et n'en
         reparte plus, puisque rien ne le lâche avant qu'il soit payé. La
         question se pose donc à la priorité elle-même. `tryResearch`, lui,
         continue de n'interroger que `epargnePrio` : c'est lui qui pose
         l'objectif de cette priorité, il ne peut pas se l'interdire. */
      const prioDevant = p => epargnePrio(p) || (p === labP && !!(nr.list[0] || {}).prio);
      const launchR = (R, why, payeur)=>{ const pp = payeur || labP, c=levelCost(T[R.k],R.lvl); pay(pp,c); const d=researchTime(R.k,R.lvl), k=R.k, L=R.lvl, fin=Tm+d*1000; sim.rq=fin; sim.ev.push({at:fin, fn:()=>{ sim.tech[k]=Math.max(sim.tech[k],L); }}); acts.push({q:'Recherche · '+planetRef(pp), what:`${T[k].n} ${L}`, why: [why, R.why].filter(Boolean).join(' '), cost:c, dur:d, end:fin, kind:'t', k, lvl:L, p:pp.i}); };
      /* La recherche en priorité qu'un convoi doit compléter, faute de place au
         hangar (ISS-693) : posée par la boucle des priorités, lue ici. */
      let rechLivre = null;
      const tryResearch = phase=>{
        if(sim.rq>Tm || !nr.k || labBusy) return;
        const R = nr.list[0], key='t:'+R.k+R.lvl, c = levelCost(T[R.k],R.lvl), mine = goals.find(g=>g.key===key);
        if(phase==='pre' && !R.crit && !mine) return;
        /* ENH-245 : une recherche qui exige de l'énergie (la Graviton) ne coûte
           rien, elle part de la planète dont la production couvre le seuil.
           Tant qu'aucune ne le couvre, les satellites passent d'abord
           (`seuilPonctuel`) et le labo sert à une autre recherche. */
        const eReq = energieRequise(T[R.k], R.lvl);
        if(eReq){
          if(phase==='pre') return;
          const q = P.find(x => labOkPour(R.k, x) && !(x.bq>Tm && x.bqKey==='lab') && production(x).eProd >= eReq && can(x, c, reserveOf(x,Tm)));
          if(q){ launchR(R, `Depuis ${q.name} : sa production d'énergie couvre les ${fmt(eReq)} exigés.`, q); dropGoal(key); delete sim.rSince[key]; return; }
          for(const F of nr.list.slice(1))
            if(!energieRequise(T[F.k], F.lvl) && can(labP, levelCost(T[F.k],F.lvl), reserveOf(labP,Tm))){ launchR(F, `En attendant l'énergie de ${T[R.k].n} ${R.lvl}`); break; }
          return;
        }
        const sr = phase==='post' ? softRes(labP) : [0,0,0], rr = reserveOf(labP,Tm,mine).map((x,j)=>x+sr[j]);
        if(can(labP,c,rr)){ launchR(R, mine ? `Économisée depuis ${formatTime(mine.since)}` : ''); dropGoal(key); delete sim.rSince[key]; return; }
        /* RECH_FUND_ELSEWHERE : le centre ne peut pas, une autre planète le
           peut, avec un labo qui remplit le prérequis et qui n'est pas en
           chantier. Elle paie ; la durée reste celle du centre, à défaut de
           mieux, et la carte le dit. */
        if(phase==='post' && regleActive('RECH_FUND_ELSEWHERE')){
          const q = P.find(x => x !== labP && !(x.bq>Tm && x.bqKey==='lab') && labOkPour(R.k, x) && can(x, c, reserveOf(x,Tm)));
          if(q){ launchR(R, `Depuis ${q.name} : le centre ne peut pas la payer maintenant, ${q.name} le peut. Durée estimée sur le labo du centre, celui de ${q.name} peut la changer.`, q); dropGoal(key); delete sim.rSince[key]; return; }
        }
        if(!sim.rSince[key]) sim.rSince[key] = Tm;
        const starving = Tm - sim.rSince[key] >= Math.max(4, 4*iv)*3600e3;
        /* `mine` d'abord : un objectif déjà posé se retrouve, même sous une
           priorité — et c'est lui que pose une priorité de recherche, qu'une
           règle lue trop largement tuerait. */
        const livree = rechLivre && rechLivre.key === key ? rechLivre : null;
        const g = (mine || ((R.crit || starving) && !epargnePrio(labP) && !laisser)) ? setGoal(key, `${T[R.k].n} ${R.lvl}`, c, labP, Tm, !!livree) : null;
        // Relu à chaque session : le hangar a pu grandir, ou être remis.
        if(g) g.livre = livree ? livree.livre : null;
        if(phase==='pre') return;
        const held = heldByOf(labP, Tm, g);
        // `R.why` porte le « tu l'as mise en priorité » quand c'est le joueur
        // qui a posé cette recherche : sans lui, la seule ligne de sa journée
        // ne dit que l'heure à laquelle les ressources seront réunies.
        waits.push({q:'Recherche · '+planetRef(labP), what:`${T[R.k].n} ${R.lvl}`, why:livree ? livree.why : R.why, eta:wait(labP,c), cost:c, held:!!held, heldBy:held, miss:missOf(labP,c), kind:'t', k:R.k, lvl:R.lvl, p:labP.i});
        for(const F of nr.list.slice(1)){
          const fd = researchTime(F.k,F.lvl);
          if(g && Tm+fd*1000 > g.deadline) continue;
          if(can(labP, levelCost(T[F.k],F.lvl), reserveOf(labP,Tm).map((x,j)=>x+sr[j]))){ launchR(F, `En attendant ${T[R.k].n} ${R.lvl}`); break; }
        }
      };
      /* Les priorités du joueur, avant tout le reste de la session. Avant,
         parce que `reserveOf` fait ensuite le travail tout seul : la recherche
         et le chantier ne partiront que s'il reste de quoi les payer au-delà
         de ce que la priorité met de côté.
         Dans l'ordre de pose, et pas dans celui de `P` : cet ordre décide qui,
         de deux planètes qui épargnent, reçoit les rapatriements de l'empire.
         Il était sans conséquence tant que les deux seuls objectifs vivaient au
         même endroit ; il devient l'arbitre, et c'est `prioRang` qui le porte.
         `prios()` lit ici l'empire simulé — S.planets est P : une priorité que
         la journée a déjà atteinte cesse d'elle-même d'épargner, au lieu de
         geler la planète jusqu'au bout de l'horizon. */
      /* `prioPas` : le pas que la boucle a retenu, par planète, pour que la
         boucle des bâtiments en fasse un candidat forcé sans le recalculer —
         elle n'a pas de quoi le faire pour une recherche, dont le coût ne se
         lit pas dans `B`. Rien ne bouge entre les deux : `prioStep` ne lit que
         les niveaux de la planète, et aucun chantier n'aboutit d'ici là. */
      /* `prioEtat` : ce que le plan fait de chaque priorité à cette session, et
         rien d'autre. Le bloc du panneau le lit au lieu de déduire l'état du
         rang dans la liste : dire « elle passe en premier » d'une priorité que
         rien ne sert est pire que le silence, c'est le contraire du vrai.
         L'identité d'une ligne est le trio genre/planète/cible, celui que
         `prios()` rend au rendu. */
      const prioVus = new Map(), prioClefs = new Set(), prioPas = new Map(), prioEtat = [];
      prioRang = new Map();
      /* Le rang est la place dans la liste du joueur, toutes files confondues :
         une priorité de forme de vie se range ainsi entre les bâtiments, là
         où il l'a posée. L'index dans `prios()` suit le même ordre. */
      const rangPose = (kind, pid, k)=>{ const i = (Array.isArray(S.prio) ? S.prio : []).findIndex(e=>e && e.kind===kind && (kind==='t' || e.pid===pid) && String(e.k)===String(k)); return i < 0 ? Infinity : i; };
      for(const pr of prios()){
        const rang = rangPose(pr.kind, pr.pid, pr.k);
        const id = `${pr.kind}:${pr.pid}:${pr.k}`;
        const cible = `${pr.kind === 'b' ? B_SHORT[pr.k] : T[pr.k].n} ${pr.lvl}`;
        // La première posée sur la planète agit, les suivantes attendent leur
        // tour : deux réserves sur une planète ne s'ajouteraient que pour la
        // geler deux fois plus longtemps. La règle ignore les `kind`.
        if(prioVus.has(pr.pid)){ prioEtat.push({id, etat:`Elle attend son tour, derrière ${prioVus.get(pr.pid)}.`}); continue; }
        prioVus.set(pr.pid, cible);
        const pp = P.find(x=>x.id===pr.pid); if(!pp) continue;
        /* Une priorité de recherche part par la feuille de route, et ne vient ici
           que pour le hangar : son coût peut dépasser ce que le centre loge, et
           alors `setGoal` rendrait null — l'épargne ne commencerait jamais et
           rien ne le dirait. Le pas qu'elle paie est celui que `nextResearch` a
           résolu, prérequis compris, et pas le niveau que le joueur a visé :
           épargner pour Plasma 12 quand il reste Laser 1 à faire demanderait un
           hangar des mois trop tôt. */
        const R = pr.kind === 't' ? nr.list[0] : null;
        if(pr.kind === 't' && !(R && R.prio)){
          /* La recherche n'est entrée dans aucune liste : son labo manque, et
             `nextResearch` est le seul à l'avoir su. Sans cette ligne, la seule
             carte du jour est le laboratoire, que rien ne relie à la priorité —
             pendant que le bloc, lui, affirmait qu'elle passait en premier. */
          const dit = nr.prioLab
            ? `${B.lab.n} ${nr.prioLab} manque : ta priorité attend que ce soit là.`
            : `Le plan ne trouve aucun palier à lancer pour elle.`;
          waits.push({q:'Recherche · '+planetRef(pp), what:cible, why:`Tu as mis ${cible} en priorité. ${dit}`, eta:Infinity, miss:[0,0,0], kind:'t', k:pr.k, lvl:pr.lvl, p:pp.i});
          prioEtat.push({id, etat:dit});
          continue;
        }
        // Les prérequis d'une recherche ne sont pas une impasse : `resolveTech`
        // les remonte et le pas lançable est l'un d'eux.
        /* Un prérequis bâtiment non plus : la priorité vise alors ce prérequis.
           Elle épargne pour lui, sort ses cartes et reçoit les rapatriements de
           l'empire comme n'importe quel objectif — au lieu d'attendre, muette,
           un niveau que personne ne construisait. La cible du joueur ne bouge
           pas : c'est le pas du moment qui change, et la phrase le dit. */
        const avant = pr.kind === 'b' ? prioAvant(pp, pr.k) : null;
        const but = avant ? {kind:'b', pid:pr.pid, k:avant.k, lvl:avant.lvl,
          vise:`Tu as mis ${cible} en priorité : ${B[pr.k].n} demande ${reqOk(B[pr.k].req, pp).join(' et ')}. On commence par ${B_SHORT[avant.k]} ${avant.lvl}.`} : pr;
        /* ISS-693 : un prérequis mis de côté ne se repropose pas. La priorité
           attend, et la planète construit autre chose. */
        if(avant && refused(cardKey('b', pr.pid, avant.k))){
          prioVus.delete(pr.pid);
          prioEtat.push({id, etat:`${B[pr.k].n} demande ${reqOk(B[pr.k].req, pp).join(' et ')}, et tu as mis ${B[avant.k].n} de côté : elle attend que tu remettes cette carte.`});
          continue;
        }
        // Ce qui reste bloquant après ce détour est une recherche ou un labo :
        // rien que cette planète puisse construire, donc elle attend vraiment.
        const bloque = but.kind === 'b' ? prioBloque(pp, but.k) : '';
        if(bloque){
          waits.push({q:'Bâtiment · '+planetRef(pp), what:`${B[but.k].n} ${(pp.b[but.k]||0)+1}`, why:avant ? `${but.vise} ${bloque}` : bloque, eta:Infinity, miss:[0,0,0], kind:'b', k:but.k, lvl:(pp.b[but.k]||0)+1, p:pp.i});
          prioEtat.push({id, etat:avant ? `${but.vise} ${bloque}` : bloque});
          continue;
        }
        /* ISS-443 : le niveau qui monte est payé. Sans ce test, `prioStep`
           repartait du niveau construit et rouvrait un objectif pour celui
           qui est dans la file : la planète épargnait, et l'empire lui
           rapatriait, une seconde fois le prix d'un chantier lancé. */
        const enChantier = but.kind === 'b' && pp.bq > Tm && pp.bqKey === but.k ? 1 : 0;
        if(enChantier && (pp.b[but.k]||0) + 1 >= but.lvl){
          prioEtat.push({id, etat:`${avant ? but.vise + ' ' : ''}Elle avance : ${B[but.k].n} ${(pp.b[but.k]||0) + 1} en construction, fin à ${formatTime(pp.bq)}.`});
          continue;
        }
        /* Un convoi peut venir quand une autre planète a des transporteurs à
           quai : c'est la condition pour que la cible passe avant le hangar.
           ENH-562 : une soute sous le minimum de convoi ne compte pas. Le kit
           n'étant plus gardé partout, un petit transporteur posé sur une
           colonie suffisait à arrêter le hangar pour un convoi qui ne part
           jamais (`convoiVaut`). */
        const souteLibre = q => { const f = libreDe(q); return (f.lc||0)*shipStats('lc').cargoEff + (f.sc||0)*shipStats('sc').cargoEff; };
        const livrable = P.some(q => q !== pp && q.coords && souteLibre(q) >= Math.max(1, convoiSeuils().min));
        const pas = prioStep(pp, but, R ? levelCost(T[R.k], R.lvl) : null, enChantier, livrable, k => refused(cardKey('b', pr.pid, k)));
        if(!pas || !pas.k){
          /* Une recherche qui tient dans les hangars n'a rien à construire ici :
             c'est `tryResearch` qui posera son objectif, sous la clé de la
             recherche. Son rang de pose la suit quand même — le joueur l'a mise
             devant une autre planète, pas devant une autre file. */
          const sien = `t:${R.k}${R.lvl}`;
          if(pas) rechLivre = {key:sien, livre:pas.livre, why:pas.why};
          prioRang.set(sien, rang);
          prioEtat.push({id, key:sien, pi:pp.i, tk:R.k});
          continue;
        }
        /* Une seule file de recherche pour tout l'empire, et le jeu refuse de
           monter un laboratoire — n'importe lequel, pas seulement celui d'où
           l'on cherche — tant qu'elle tourne : la tuile affiche « Une
           recherche est en cours ! ». Le plan ne connaissait cette règle que
           du labo qu'il choisit lui-même (`researchRunning`, plus bas dans
           `pickBuildings`). Depuis qu'une priorité se pose sur toutes les
           planètes d'un coup, il envoyait le joueur se heurter au jeu, planète
           après planète. C'est le pas qu'on retient, pas la priorité : quand
           `prioStep` a fait un détour par un hangar, le hangar part. */
        if(pas.k === 'lab' && sim.rq > Tm){
          const dit = `Le jeu ne monte aucun laboratoire tant qu'une recherche tourne : celle-ci finit à ${formatTime(sim.rq)}.`;
          waits.push({q:'Bâtiment · '+planetRef(pp), what:`${B.lab.n} ${pas.lvl}`, why:`${pas.why} ${dit}`,
            eta:(sim.rq-Tm)/1000, miss:[0,0,0], kind:'b', k:'lab', lvl:pas.lvl, p:pp.i});
          prioEtat.push({id, etat:dit});
          continue;
        }
        /* ISS-191 : le pendant d'ISS-140. Le jeu refuse de monter l'Usine de
           nanites ou le Chantier spatial tant que le chantier spatial produit
           vaisseaux, défense ou satellites. Sans ce test, le palier des nanites
           partait vers une planète dont le chantier tournait pour des jours : la
           cargaison restait à quai, exposée, pour un bâtiment impossible à
           lancer. Un détour par un hangar, lui, reste permis. */
        if(chantierOccupe(pp, pas.k, Tm)){
          const dit = `Le jeu ne monte pas ${B[pas.k].n} tant que le chantier spatial produit : il finit à ${formatTime(pp.sq)}.`;
          waits.push({q:'Bâtiment · '+planetRef(pp), what:`${B[pas.k].n} ${pas.lvl}`, why:`${pas.why} ${dit}`,
            eta:(pp.sq-Tm)/1000, miss:[0,0,0], kind:'b', k:pas.k, lvl:pas.lvl, p:pp.i});
          prioEtat.push({id, etat:dit});
          continue;
        }
        /* ISS-367 : un bâtiment de forme de vie qui monte tient Robots et
           Nanites. La zone Bâtiment du jeu se dit vide, la carte « Lancé »
           envoyait le joueur se heurter au refus, et le palier serait parti
           attendre à quai pendant toute la montée. */
        if(lfOccupe(pp, pas.k, Tm)){
          const dit = `Le jeu ne monte pas ${B[pas.k].n} tant qu'un bâtiment de forme de vie monte : il finit à ${formatTime(pp.lfq.lfbuilding)}.`;
          waits.push({q:'Bâtiment · '+planetRef(pp), what:`${B[pas.k].n} ${pas.lvl}`, why:`${pas.why} ${dit}`,
            eta:(pp.lfq.lfbuilding-Tm)/1000, miss:[0,0,0], kind:'b', k:pas.k, lvl:pas.lvl, p:pp.i});
          prioEtat.push({id, etat:dit});
          continue;
        }
        prioPas.set(pp.id, pas);
        const c = levelCost(B[pas.k], pas.lvl);
        /* La clé porte le pas, comme celle d'une recherche porte son niveau :
           quand la cible du moment avance, l'objectif d'hier est remplacé au
           lieu de tenir une réserve calculée pour un prix qui n'est plus. */
        const key = `prio:${pr.pid}:${pas.k}${pas.lvl}`;
        prioRang.set(key, rang);
        const g = setGoal(key, `${B_SHORT[pas.k]} ${pas.lvl}`, c, pp, Tm, !!pas.livre);
        if(g){
          g.livre = pas.livre || null;
          prioClefs.add(key);
          const etat = {id, key, pi:pp.i, bk:pas.k};
          prioEtat.push(etat);
          /* ENH-70 : le palier jusqu'au niveau visé, que la boucle des
             rapatriements livrera d'un convoi. Seulement quand le pas est le
             bâtiment visé : un détour par un hangar se paie sur place. À la
             dernière connexion avant la nuit, le niveau suivant seulement :
             un palier entier resterait des heures à quai, exposé. */
          const veut = livraisonMode(S.day), avantNuit = veut === 'palier' && isNight(Tm + iv*3600e3);
          /* ISS-154 : un pas de côté par le hangar qui logera la cible ne la
             reporte pas. Le hangar se monte en minutes, un convoi met plus à
             arriver : il part pendant, et se chiffre sur la place du hangar
             d'après. Attendre la fin du hangar laissait la priorité sans
             carte de livraison, quand la bannière du jeu en proposait une. */
          const sk = ['smetal','scrystal','sdeut'], jh = pas.k !== but.k && but.kind === 'b' ? sk.indexOf(pas.k) : -1;
          const pal = pas.k === but.k || jh >= 0 ? palierDe(pp.b[but.k], pp.bq > Tm && pp.bqKey === but.k, but.k, but.lvl, avantNuit ? 'niveau' : veut) : null;
          g.palier = pal ? Object.assign(pal, {id:`${pr.pid}:${but.k}:${but.lvl}`, avantNuit, etat, hangar: jh >= 0 ? {j:jh, cap:storageCap(pas.lvl)} : null}) : null;
          if(pal && (pp.liv||[]).length) sim.paliers.add(g.palier.id);
          /* Une échéance dit « quand on pense pouvoir payer », et `setGoal` ne
             la calcule qu'à la première pose. Une priorité vit des jours : la
             nuit passe, l'échéance expire, `h` retombe à zéro et `reserveOf`
             retient d'un coup le coût entier, pour tout le reste de l'horizon.
             La planète gèle alors pour une cible qui n'a pas bougé. L'échéance
             se recalcule donc à chaque session, comme au premier passage.
             `since`, lui, ne bouge pas : c'est depuis là qu'on économise.
             Les autres genres d'objectifs vivent une session ou deux et sont
             lâchés au lancement : ils gardent leur échéance d'origine. */
          const w = wait(pp, c);
          if(isFinite(w)) g.deadline = Tm + w*1000 + iv*3600e3;
        }
        else {
          waits.push({q:'Bâtiment · '+planetRef(pp), what:`${B[pas.k].n} ${pas.lvl}`, why:prioRien(pp, c), eta:Infinity, miss:missOf(pp,c), kind:'b', k:pas.k, lvl:pas.lvl, p:pp.i});
          prioEtat.push({id, etat:prioRien(pp, c)});
        }
      }
      /* Une priorité de forme de vie épargne et se fait livrer comme un
         bâtiment. Avant, elle ne faisait que choisir la case : la Raffinerie
         de cristaux 6 de Wilfried attendait sa production seule, sans
         convoi, pendant que la bannière du jeu montrait l'empire plein
         (2026-12-07). Elle passe après une priorité de bâtiment ou de
         recherche de la même planète, pour la même raison : deux épargnes
         sur une planète la gèleraient deux fois plus longtemps. */
      for(const pr of priosLf()){
        const id = `lf:${pr.pid}:${pr.k}`, pp = P.find(x=>x.id===pr.pid);
        if(!pp || !pp.coords) continue;
        if(prioVus.has(pr.pid)){ prioEtat.push({id, etat:`Elle attend son tour, derrière ${prioVus.get(pr.pid)}.`}); continue; }
        // pas chiffrée ou verrouillée : `lfCandidates` ne la sert pas non plus, la suivante passe
        const q = lfQueue(pr.k), ch = lfCandidates(pp, q).find(c=>c.id===pr.k);
        if(!ch) continue;
        prioVus.set(pr.pid, `${ch.nom} ${pr.lvl}`);
        /* Un niveau lancé par ce plan est payé : le palier repart du suivant.
           Une file que le jeu dit occupée sans dire par quoi peut monter
           cette case : rien ne part avant qu'elle se libère, sans quoi un
           convoi porterait un niveau déjà payé. */
        const monte = (pp.lfMonte||{})[pr.k] > Tm;
        if(pp.lfq[q] > Tm && !monte && !(pp.lfMonte && Object.values(pp.lfMonte).some(t=>t===pp.lfq[q]))){
          prioEtat.push({id, etat:`Elle attend que la file de forme de vie se libère, à ${formatTime(pp.lfq[q])}.`});
          continue;
        }
        // ISS-752 : la case Technologies attend la fin de la recherche de la planète
        if(lfTechno(pr.k) && pp.lfq.lfresearch > Tm){
          prioEtat.push({id, etat:`Elle attend la fin de la recherche de forme de vie, à ${formatTime(pp.lfq.lfresearch)}.`});
          continue;
        }
        const v = (pp.lf||{})[pr.k] || {}, de = (+v.lvl||0) + (monte ? 1 : 0);
        if(!(pr.lvl > de)) continue;
        const pas = monte ? lfCost(v, de+1) : {cost:ch.cost};
        if(!pas) continue;
        const key = `prio:lf:${pr.pid}:${pr.k}:${de+1}`;
        prioRang.set(key, rangPose('lf', pr.pid, pr.k));
        const g = setGoal(key, `${ch.nom} ${de+1}`, pas.cost, pp, Tm);
        if(!g){ prioEtat.push({id, etat:prioRien(pp, pas.cost)}); continue; }
        prioClefs.add(key);
        g.lf = pr.k;
        const etat = {id, key, pi:pp.i, lk:pr.k};
        prioEtat.push(etat);
        const veut = livraisonMode(S.day), avantNuit = veut === 'palier' && isNight(Tm + iv*3600e3);
        /* Le palier se chiffre niveau par niveau sur les prix lus ou estimés ;
           un niveau qu'on ne sait pas chiffrer arrête le palier avant lui. */
        let a = de, cost = [0,0,0];
        const jusqu = avantNuit || veut === 'niveau' ? de+1 : pr.lvl;
        for(let n = de+1; n <= jusqu; n++){ const c = lfCost(v, n); if(!c) break; cost = cost.map((x,j)=>x+c.cost[j]); a = n; }
        g.palier = a > de ? {k:pr.k, nom:ch.nom, de, a, vise:pr.lvl, cost, id:`${pr.pid}:lf${pr.k}:${pr.lvl}`, avantNuit, etat, hangar:null} : null;
        if(g.palier && (pp.liv||[]).length) sim.paliers.add(g.palier.id);
        const w = wait(pp, pas.cost);
        if(isFinite(w)) g.deadline = Tm + w*1000 + iv*3600e3;
      }
      // Ce que le joueur a retiré, ou que la journée a atteint, ne doit plus
      // rien retenir : sans ce ménage la réserve survivrait à sa cible.
      for(const g of goals.slice()) if(g.key.startsWith('prio:') && !prioClefs.has(g.key)) dropGoal(g.key);
      tryResearch('pre');
      /* ENH-750 : une recherche que l'empire met longtemps à réunir part en une seule
         vague (choix de Wilfried, 2026-12-28) : Astrophysique 18 demande des
         jours, et chaque connexion envoyait un petit convoi vers Echo, dont le
         réservoir se remplissait pour rien et arrêtait son synthétiseur. Chaque
         planète garde sa part chez elle, hors de portée de ses propres
         chantiers, et tout part quand le compte y est. */
      miseVague.clear();
      let vague = null;
      const poseVague = () => {
        const g = goals.filter(x=>x.key.startsWith('t:') && isFinite(x.rang) && x.p.coords).sort((a,b)=>a.rang-b.rang)[0];
        if(!g || P.length < 2) return;
        const dst = g.p, r = [0,0,0];
        for(const x of P){ const px = production(x); [px.m,px.c,px.d].forEach((v,j)=>{ r[j] += Math.max(0, v||0); }); }
        const effort = Math.max(...g.cost.map((c,j)=>c > 0 ? (r[j] > 0 ? c/r[j] : Infinity) : 0));
        if(!(effort > vagueHeures()) || !isFinite(effort)) return;
        const pr = production(dst), h = heuresEmpire(g, Tm), local = [pr.m,pr.c,pr.d].map(x=>Math.max(0, x||0));
        const enRoute = [0,1,2].map(j=>(dst.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0));
        // Même décompte qu'un rapatriement (ISS-596) : ce que la planète du labo produira d'ici là ne voyage pas.
        const reste = g.cost.map((c,j)=>Math.max(0, c - dst.st[j] - enRoute[j] - Math.min(local[j]*Math.max(0, h-iv), Math.max(0, pr.cap[j]-dst.st[j]))));
        const rangDst = Math.min(...goals.filter(x=>x.p===dst).map(x=>x.rang));
        const sources = P.filter(q=>q!==dst && q.coords && !(Math.min(Infinity, ...goals.filter(x=>x.p===q).map(x=>x.rang)) < rangDst)
          && !refused(cardKey('transfer', (real.planets[q.i]||{}).id, dst.coords)));
        vague = {g, dst, reste, manque:reste.slice(), h, ouverte:sim.vagues.has(g.key)};
        const libre = new Map();
        const donne = q => { if(!libre.has(q)){ const k = gardeSource(q, Tm, false, reste); libre.set(q, q.st.map((x,j)=>Math.max(0, x-k[j]))); } return libre.get(q); };
        /* Le compte se fait sur ce que les planètes donnent vraiment, une fois
           gardés leurs chantiers prévus, et pas sur le stock brut. */
        if(!vague.ouverte) vague.ouverte = g.cost.every((c,j)=>dst.st[j] + enRoute[j] + sources.reduce((t,q)=>t+donne(q)[j], 0) >= c);
        if(vague.ouverte) sim.vagues.add(g.key);
        if(vague.ouverte){
          /* Le dernier reste se complète jusqu'au minimum d'un convoi : au-dessus
             de son hangar, la planète du labo ne produit plus, et un manque trop
             petit pour valoir un vol retenait la recherche pour toujours. */
          const min = convoiSeuils().min;
          vague.reste = reste.map((x,j)=>x > 0 ? Math.max(x, Math.ceil(min/mse(...[0,1,2].map(i=>i===j ? 1 : 0)))) : 0);
        }
        // Vague partie, ce qui attend encore un transporteur reste gardé.
        const aMettre = vague.reste.slice();
        for(const q of sources){
          const res = donne(q).map((x,j)=>Math.min(x, aMettre[j]));
          res.forEach((x,j)=>{ aMettre[j] -= x; });
          if(res.some(x=>x>0)) miseVague.set(q, {res, label:g.label, key:g.key, h});
        }
        const e = prioEtat.find(x=>x.key === g.key);
        if(e) e.convoi = vague.ouverte ? `L'empire a tout réuni : la vague part vers ${planetRef(dst)}.`
          : `Chaque planète garde sa part, puis tout part en une seule vague${h > 0 && isFinite(h) ? `, au plus tôt vers ${formatTime(Tm + h*3600e3)}` : ''}. Un hangar presque plein envoie la sienne avant.`;
      };
      poseVague();
      if(wantColony && !sim.colShip && sim.tech.impulse>=3 && dep.b.shipyard>=4 && dep.sq<=Tm && !chantierBloque(dep, Tm)){
        const c = COL_SHIP_COST, key='ship:col', mine = goals.find(g=>g.key===key);
        if(can(dep,c,reserveOf(dep,Tm,mine))){ pay(dep,c); dropGoal(key); const d=(c[0]+c[1])/(2500*(1+dep.b.shipyard)*Math.pow(2,dep.b.nanite)*ecoSpeed())*3600, fin=Tm+d*1000; dep.sq=fin; sim.colShip=true; sim.colReady=fin; acts.push({q:'Chantier spatial · '+planetRef(dep), what:'1 Vaisseau de colonisation', why:'Sans lui, pas de planète de plus : il porte la colonie choisie dans Outils › Colonie.', cost:c, dur:d, end:fin, kind:'ship', p:dep.i}); }
        else {
          /* La carte que la priorité écarte le plus souvent : sans `heldBy`,
             le vaisseau n'était jamais construit et sa ligne ne disait pas un
             mot de l'épargne qui le repoussait — un chantier gelé toute la
             journée en silence. */
          const g = prioDevant(dep) || laisser ? null : setGoal(key, 'le vaisseau de colonisation', c, dep, Tm);
          const held = heldByOf(dep, Tm, g || mine);
          waits.push({q:'Chantier spatial', what:'Vaisseau de colonisation', eta:wait(dep,c), cost:c, held:!!held, heldBy:held, miss:missOf(dep,c), kind:'ship', p:dep.i});
        }
      }
      if(wantColony && sim.colShip && sim.colReady<=Tm && !refused(cardKey('fleet', (real.planets[dep.i]||{}).id, target))){
        sim.colSent = true;
        const v = coloEnvoi(dep.coords, target, dep.ships || {}, dep.st), kitNom = KITS[S.colo.kit] ? KITS[S.colo.kit].n.toLowerCase() : '';
        const {col, ...tr} = v.ships, avec = Object.keys(tr).length > 0, charge = v.res.some(x=>x>0);
        const noms = r => r.map((x,j)=>x>0 ? `${fmt(x)} ${['métal','cristal','deutérium'][j]}` : '').filter(Boolean).join(', ');
        const kitTxt = v.manque.some(x=>x>0) ? `Le kit ${kitNom} n'est pas chargé : il manque ${noms(v.manque)} en stock. Attends de les avoir pour tout envoyer en un vol, ou livre le kit ensuite en Transporter.`
          : v.reste.some(x=>x>0) ? `Le kit ${kitNom} part en partie, faute de transporteurs à quai : il restera ${noms(v.reste)} à livrer ensuite en Transporter.`
          : charge ? `Le kit ${kitNom} part dans le même vol : il se dépose sur la colonie${avec ? ' et les transporteurs rentrent à vide' : ''}.`
          : 'Sans kit de démarrage.';
        // Ce qui part ne sert plus à une autre carte de la journée.
        pay(dep, [v.res[0], v.res[1], Math.min(Math.max(0, dep.st[2]), v.res[2] + v.fuel)]);
        for(const [k,n] of Object.entries(v.ships)) dep.ships[k] = Math.max(0, (dep.ships[k]||0) - n);
        if(avec) sim.ev.push({at:Tm+2*v.secs*1000, fn:()=>{ for(const [k,n] of Object.entries(tr)) dep.ships[k] = (dep.ships[k]||0) + n; }});
        acts.push({q:'Flotte · '+planetRef(dep), what:`Envoyer le vaisseau de colonisation${avec ? ` et ${shipList(tr)}` : ''} vers ${target}`, why:`${kitTxt} Détail dans Outils › Colonie.`, dur:v.secs, end:Tm+v.secs*1000, kind:'fleet', p:dep.i, dest:target, mission:7, ships:v.ships, ...(charge ? {res:v.res} : {})});
      }
      const hubP = P[centreIndex()] || P[Math.min(hubIndex(), P.length-1)];
      /* Ce qu'il manque à chaque planète pour son prochain chantier, relevé une
         fois avant le premier envoi : c'est ce manque qui fait d'elle une
         destination. */
      /* Seule une planète bridée s'en sert : choisir le prochain chantier de
         toutes, à chaque session, coûtait une part sensible du plan. */
      /* ENH-761 : la centrale que le secours vient payer, pour que la carte la
         pose en priorité. Un autre chantier n'est pas ce que la carte annonce. */
      const centraleDe = new Map();
      const manqueDe = new Map(P.filter(d=>production(d).factor<secoursEnergieMax()).map(d=>{ const c = pickBuildings(d, {T:Tm, iv, goals:[]})[0]; if(c && (c.k === 'solar' || c.k === 'fusion')) centraleDe.set(d, c); return [d, c ? levelCost(B[c.k],c.lvl).map((x,j)=>Math.max(0, x-d.st[j])) : [0,0,0]]; }));
      /* Une planète bridée faute d'énergie et sans de quoi payer sa centrale
         perd de la production à chaque heure, et rien ne l'en sortait : les
         objectifs ne naissent que de la recherche et du vaisseau de
         colonisation, tous deux sur la principale, donc tout transport
         remontait vers elle. Une colonie qui vient de perdre ses centrales
         n'attirait rien et le joueur devait y penser seul. Elle passe devant
         un objectif d'épargne : une recherche repoussée ne coûte que du temps,
         une mine au ralenti coûte de la production à chaque heure. Pas de
         manque, pas de livraison — une planète bridée qui a le cristal
         reconstruit toute seule. Et pas de secours pour une planète à peine
         bridée : elle perd peu, et le secours passe outre le minimum d'un
         rapatriement (choix de Wilfried, une mère à 82 % attirait 7 000 deut). */
      const bridees = P.filter(d=>manqueDe.has(d) && mse(...manqueDe.get(d))>0)
        .sort((a,b)=>mse(...manqueDe.get(b))-mse(...manqueDe.get(a)));
      /* Un transport va sinon vers la planète qui attend : celle qui porte un
         objectif, le hub seulement à défaut. Viser le hub en dur laissait la
         planète du meilleur labo épargner pour une recherche sans jamais rien
         recevoir dès qu'elle n'était pas aussi celle du meilleur chantier :
         `hubIndex` classe sur labo + chantier, la recherche se paie sur le
         labo seul. */
      /* Et entre deux priorités, c'est l'ordre de pose qui tranche. Sans cela
         deux planètes qui épargnent chacune pour la sienne devenaient la
         destination l'une de l'autre : des vols croisés dans la même session,
         deux emplacements de flotte, du deutérium brûlé, et l'épargne des deux
         vidée. Le rang de pose est un ordre strict, donc une seule direction
         survit : la première posée reçoit, les suivantes ne nourrissent que
         celles d'avant elles et n'avancent, pour le reste, que sur leur
         production locale. Ce qui part est leur surplus — `keep` leur garde
         leur propre réserve. Le secours d'une planète bridée, lui, garde sa
         précédence : elle perd de la production à chaque heure. */
      /* Une priorité dont la file est occupée ne peut rien lancer avant que
         le chantier en cours finisse : Nanites 3 qui monte pour 3 h 30 tient
         Nanites 4, comme tout autre bâtiment de la planète. Lui livrer tout
         de suite laissait 7,5 M de métal à quai, exposés, pendant que
         d'autres cibles attendaient ce métal (Wilfried, 2026-12-10). On rend
         l'heure où la file se libère, 0 si elle l'est. */
      const finFile = g => !g.key.startsWith('prio:') ? 0 : g.lf ? +((g.p.lfq||{})[lfQueue(g.lf)]||0) : +(g.p.bq||0);
      /* Elle dort tant qu'un convoi parti à la session suivante arriverait
         encore avant la fin : l'intervalle des connexions sert de marge. */
      const dort = (g, heures) => finFile(g) > Tm + ((heures||0) + iv)*3600e3;
      const rangDe = p => Math.min(Infinity, ...goals.filter(g=>g.p===p).map(g=>g.rang));
      const croise = (q, d) => isFinite(rangDe(q)) && rangDe(d) > rangDe(q);
      /* ENH-589 : la cible que l'empire sert seule à cette session, quand
         l'option est allumée ; les autres cibles ne reçoivent ni palier ni
         rapatriement tant qu'elle manque de quelque chose. */
      let teteFocus = null;
      const destOf = q => {
        const secours = bridees.find(d=>d!==q);
        if(secours) return secours;
        const g = goals.filter(x=>x.p!==q && !croise(q, x.p) && !dort(x) && (!teteFocus || x === teteFocus || !x.key.startsWith('prio:'))).sort((a,b)=>a.rang-b.rang)[0];
        return g ? g.p : (croise(q, hubP) ? null : hubP);
      };
      /* Un rapatriement occupe un emplacement de flotte, exactement comme une
         expédition : les deux puisent dans le même compte. Le laisser hors du
         compte faisait proposer un envoi que le jeu refuse d'un « Nombre
         maximal de flottes atteint », alors que le copilote connaît les
         flottes déjà en vol. Les retours connus rendent la place le moment
         venu ; emplacements inconnus, on en suppose assez, comme avant. */
      const fsl = fleetSlots();
      let libres = fsl ? Math.max(0, fsl[1]-fsl[0]) + fleetReturns.filter(e=>e<=Tm).length : 3;
      const maxExpo = expoCap(sim.tech.astro, Tm);
      /* Une expédition rapporte plus qu'un rapatriement, qui ne fait que
         déplacer ce qu'on a déjà : tant qu'une expédition est possible, le
         dernier emplacement lui revient. */
      const garde = expoBusy.filter(e=>e>Tm).length < maxExpo && P.some(p=>expoFleet(p.ships)) ? 1 : 0;
      /* ENH-70 : chaque destination qui porte un palier choisit ses sources,
         au lieu que chaque source envoie sa part vers `destOf` : un convoi
         quand une planète a tout, deux au plus sinon, et les autres
         n'envoient rien vers elle à cette session. Dans l'ordre de pose. Le
         secours d'une planète bridée garde un emplacement : elle perd de la
         production à chaque heure. Rend les destinations servies. */
      /* Les planètes qu'un convoi de palier fait recevoir ou envoyer à cette
         session : le convoi d'une file vide (ISS-166) passe après et les laisse. */
      const palRecoit = new Set(), palEnvoie = new Set();
      const livrePaliers = () => {
        const servies = new Set(), lcC = shipStats('lc').cargoEff, scC = shipStats('sc').cargoEff;
        const somme = x => x[0]+x[1]+x[2];
        /* ISS-154 : chaque priorité qui porte un palier, dans l'ordre de pose.
           Servir la seule tête laissait sans convoi une cible posée en second,
           même quand la tête n'avait besoin de rien : le joueur voyait la
           bannière du jeu proposer la livraison et le panneau se taire. Les
           vols croisés que la tête seule évitait (voir `croise`) le sont ici
           autrement : une planète qui reçoit un palier n'en envoie pas dans la
           même session, et une qui en envoie n'en reçoit pas. Chaque source ne
           donne que ce qui dépasse sa propre épargne (`reserveOf`). */
        const recoit = palRecoit, envoie = palEnvoie;
        const aPalier = goals.filter(x=>isFinite(x.rang) && x.palier && x.p.coords).sort((a,b)=>a.rang-b.rang);
        for(const g of aPalier){
          if(teteFocus) break;
          if(envoie.has(g.p) || recoit.has(g.p)) continue;
          const dst = g.p, pal = g.palier, nomPal = pal.nom || B_SHORT[pal.k], cible = `${pal.nom || B[pal.k].n} ${pal.de} → ${pal.a}`;
          const resD = reserveOf(dst, Tm, g), libreD = dst.st.map((x,j)=>x-resD[j]);
          const enRoute = [0,1,2].map(j=>(dst.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0));
          /* Le vol se chiffre avec les vaisseaux qu'il faudra, pas avec toute la
             flotte libre : un petit transporteur de trop ralentit le convoi. */
          const estime = somme(pal.cost.map((x,j)=>Math.max(0, x-libreD[j]-enRoute[j])));
          const cands = [];
          for(const q of P.concat(LUNES)){
            /* Un vol lu dans le jeu (`volJeu`) ne retient pas la source : ce
               qu'il porte vers la destination est déjà dans `enRoute`, et un
               Stationner de chasseurs ailleurs ne dit rien de ses
               transporteurs à quai (ISS-154). Seul un convoi que ce plan a
               lui-même fait partir l'occupe. */
            if(q===dst || !q.coords || ((q.transferAt||0)>Tm && q.transferAt !== q.volJeu) || recoit.has(q)) continue;
            if(refused(cardKey('transfer', q.lune ? q.id : (real.planets[q.i]||{}).id, dst.coords))) continue;
            const fl0 = q.lune ? q.ships : libreDe(q), soute = (fl0.lc||0)*lcC + (fl0.sc||0)*scC;
            const ships = soutePour(fl0, Math.min(soute, estime)), fl = Object.keys(ships).length ? flight(q.coords, dst.coords, ships, 100) : null;
            /* Une lune ne paie son vol qu'avec le deutérium qu'elle a. */
            if(q.lune && (!fl || fl.fuel > q.st[2])) continue;
            cands.push({q, soute:fl ? soute : 0, dist:fl ? fl.secs : Infinity, fuel:fl ? fl.fuel : 0, fl0, secs:fl ? fl.secs : 0});
          }
          const avecSoute = cands.filter(c=>c.soute>0);
          const heures = avecSoute.length ? Math.min(...avecSoute.map(c=>c.secs))/3600 : 0;
          if(dort(g, heures)){
            const fin = finFile(g), k = dst.bqKey;
            const quoi = g.lf ? 'la file de forme de vie' : B[k] ? `${B[k].n} ${(dst.b[k]||0)+1}` : 'le chantier en cours';
            pal.etat.convoi = `Pas de convoi tout de suite : rien ne se lance sur ${planetRef(dst)} avant la fin de ${quoi}, à ${formatTime(fin)}. Le transport partira vers ${formatTime(fin - heures*3600e3)} pour arriver à la fin ; d'ici là, les ressources servent tes autres cibles.`;
            continue;
          }
          /* Ce que chaque source garde (`gardeSource`) : ses chantiers prévus,
             que la planète choisit au prix d'un classement complet. Il ne se
             calcule que pour les sources qu'on interroge vraiment : une
             priorité qui dort, ou à qui il ne manque rien, ne lit pas ce
             qu'elles donnent, et une source sans transporteur n'est lue que
             si aucune autre ne peut partir. Le tout calculé d'avance coûtait
             plus de la moitié du plan avec une dizaine de cibles. */
          /* ENH-589 : en focus, une source donne tout son stock à la cible de
             tête, moins le carburant du vol : ses propres chantiers et
             cibles attendent que la tête soit payée. C'est le prix de
             l'option, que le joueur allume en connaissance de cause. */
          /* En focus, une source garde quand même ce qu'attendent ses propres
             cibles mieux placées que celle-ci, moins ce qui est en route pour
             elles : une tête qui n'a plus besoin de convoi (file occupée,
             livraison déjà partie) laisse servir la suivante, mais pas avec
             son propre stock (D 92 11, 2026-12-14). */
          const devant = q => { const out = [0,0,0], route = [0,1,2].map(j=>(q.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0));
            for(const x of goals) if(x.p===q && x!==g && x.key.startsWith('prio:') && x.rang < g.rang) x.cost.forEach((v,j)=>{ out[j] += v; });
            return out.map((v,j)=>Math.max(0, Math.min(v - route[j], q.st[j]))); };
          const donne = liste => { for(const c of liste) if(!c.libre){ const keep = c.q.lune ? [0, 0, c.q.st[2]] : focus ? devant(c.q).map((x,j)=>x+((miseVague.get(c.q)||{res:[0,0,0]}).res[j])) : gardeSource(c.q, Tm); if(vague && g.rang < vague.g.rang && miseVague.has(c.q)) miseVague.get(c.q).res.forEach((x,j)=>{ keep[j] -= x; }); c.libre = c.q.st.map((x,j)=>Math.max(0, x-keep[j] - (j===2 ? c.fuel : 0))); } return liste; };
          const prD = production(dst), capD = prD.cap.slice();
          if(pal.hangar) capD[pal.hangar.j] = Math.max(capD[pal.hangar.j], pal.hangar.cap);
          // Au-dessus du hangar, voulu : le convoi n'est pas plafonné (choix de Wilfried).
          for(const j of g.livre || []) capD[j] = Infinity;
          const {besoin, plafond} = besoinPalier(pal.cost, libreD, enRoute, [prD.m,prD.c,prD.d], heures, livraisonMode(S.day) === 'palier' ? placePalier(capD) : null);
          /* Servie même sans convoi à poser quand ce qui est en route couvre le
             palier : la boucle par source enverrait le pas une seconde fois. */
          if(somme(besoin) < surplusMin()){ if(somme(enRoute) > 0) servies.add(dst); continue; }
          const valeur = x=>mse(...x);
          /* ENH-341 : chaque convoi doit valoir le vol, comme un rapatriement.
             Seul le secours d'une planète bridée passe dessous. */
          const vaut = x => bridees.includes(dst) || convoiVaut(x.charge, (cands.find(c=>c.q===x.q)||{}).fuel || 0);
          const choix = choisirSources(besoin, donne(avecSoute), valeur, focus ? focusSources : 2).filter(x=>somme(x.charge) >= surplusMin());
          const picks = choix.filter(vaut);
          const attente = why => { waits.push({q:'Flotte · '+planetRef(dst), what:`Transport pour ${nomPal} ${pal.a}`, why, eta:Infinity, miss:besoin, kind:'transfer', p:dst.i}); pal.etat.convoi = why; };
          /* La tête manque de plus qu'un minimum de convoi : en focus, les
             cibles suivantes l'attendent, qu'un convoi parte ou non. */
          if(focus && (picks.length || !choix.length)) teteFocus = g;
          if(!picks.length && choix.length){
            pal.etat.convoi = `Pas de convoi : ce qui manque reste sous ton minimum de convoi (${fmt(convoiSeuils().min)} éq. métal), ${planetRef(dst)} le paiera sur sa production.`;
            continue;
          }
          if(!picks.length){
            if(choisirSources(besoin, donne(cands).map(c=>Object.assign({}, c, {soute:Infinity, dist:0})), valeur).some(x=>somme(x.charge) >= surplusMin()))
              attente(`Transport pour ${nomPal} ${pal.a} prêt, mais aucun transporteur libre sur les planètes qui ont les ressources : ni kit d'expédition, ni réserve de GT ne partent.`);
            /* Sans cette phrase, la priorité se taisait et le joueur cherchait
               pourquoi rien ne partait (Raffinerie de cristaux 6, 2026-12-07 :
               tout le métal de l'empire gardé pour les chantiers de chacun). */
            else pal.etat.convoi = `Pas de convoi : aucune planète n'a de quoi donner au-delà de ses propres chantiers.`;
            continue;
          }
          const secours = bridees.length ? 1 : 0;
          if(libres - garde - secours <= 0){
            const retour = fleetReturns.find(e=>e>Tm);
            attente(`Transport pour ${nomPal} ${pal.a} prêt, mais aucun emplacement de flotte libre${retour ? ` avant ${formatTime(retour)}` : ''}.`);
            continue;
          }
          const parts = [], noms = ['métal','cristal','deutérium'];
          let livre = [0,0,0];
          for(const [n, pk] of picks.entries()){
            if(libres - garde - secours <= 0) break;
            const q = pk.q, ships = soutePour(cands.find(c=>c.q===q).fl0, somme(pk.charge));
            const fl = flight(q.coords, dst.coords, ships, 100); if(!fl) continue;
            const k = Math.min(1, fl.cargo/somme(pk.charge)), sent = pk.charge.map(x=>Math.floor(x*k));
            const arrive = Tm + fl.secs*1000, back = arrive + fl.secs*1000;
            sent.forEach((x,j)=>q.st[j]-=x); q.st[2] = Math.max(0, q.st[2]-fl.fuel); q.transferAt = back;
            for(const [kk,nn] of Object.entries(ships)) q.ships[kk]-=nn;
            /* La cargaison s'inscrit dans les livraisons de la destination :
               `wait` la compte pour son épargne, et la session suivante la
               voit en route au lieu de renvoyer un convoi. */
            const l = {at:arrive, cargo:sent}; (dst.liv = dst.liv || []).push(l);
            sim.ev.push({at:arrive, fn:()=>{ sent.forEach((x,j)=>dst.st[j]+=x); dst.liv = dst.liv.filter(e=>e!==l); }});
            sim.ev.push({at:back, fn:()=>{ for(const [kk,nn] of Object.entries(ships)) q.ships[kk]=(q.ships[kk]||0)+nn; }});
            livre = livre.map((x,j)=>x+sent[j]);
            const dernier = n === picks.length-1;
            const reste = besoin.map((x,j)=>Math.max(0, x-livre[j]));
            const avis = (pal.avantNuit ? ` La nuit approche : seul le niveau suivant part, pour ne pas laisser tout le palier à quai sur ${planetRef(dst)} pendant la nuit.` : '')
              + (plafond.length ? ` Le palier dépasse ce que les hangars de ${planetRef(dst)} logent en ${plafond.map(j=>noms[j]).join(' et ')} : la livraison s'arrête à leur capacité, le reste suivra.` : '')
              + (dernier && somme(reste) >= surplusMin() ? ` Il restera ${fmt(reste[0])} M, ${fmt(reste[1])} C, ${fmt(reste[2])} D à réunir par la production de ${planetRef(dst)}.` : '');
            const nomQ = q.lune ? q.nom : planetRef(q);
            acts.push({q:'Flotte · '+nomQ, what:`Transporter ${fmt(sent[0])} M, ${fmt(sent[1])} C, ${fmt(sent[2])} D ${q.lune ? `de ${nomQ} ` : ''}vers ${planetRef(dst)}`,
              why:`De quoi monter ${cible}${pal.a < pal.vise ? `, vers ta cible ${pal.vise}` : ''}. ${q.lune ? `Depuis ${nomQ} : ` : ''}${shipList(ships)} · mission Transporter · arrivée vers ${formatTime(arrive)}.${q.lune ? ' La flotte revient se poser sur la lune.' : ''}${avis}`,
              dur:fl.secs, end:arrive, kind:'transfer', ships, p:q.i, dest:dst.coords, res:sent, mission:3, titre:q.lune ? 'Livrer le palier depuis la lune · Transporter' : 'Livrer le palier · Transporter',
              but:`Pour ${pal.nom || B[pal.k].n} ${pal.a}${q.lune ? ', depuis la lune' : ''}`, detail:pal.a < pal.vise ? [['Ta cible', `Niveau ${pal.vise}`]] : [], note:avis.trim(), livrePrio:true, pour:[g.key],
              /* Le lien part de la lune (`gid`, ENH-400). */
              ...(q.lune ? {gid:q.gid, depuisLune:true, actId:q.id} : {})});
            parts.push(nomQ); envoie.add(q);
            libres--;
          }
          if(parts.length){ servies.add(dst); recoit.add(dst); sim.paliers.add(pal.id); pal.etat.convoi = `Transport depuis ${parts.join(' et ')} : de quoi monter ${cible}.`; }
        }
        return servies;
      };
      /* ISS-166 : une file vide dont le chantier attend ses ressources, alors
         que d'autres planètes les ont en trop. Le constat disait « Lancer » un
         chantier impayable ; le plan fait ici venir ce qui manque, d'une ou
         deux planètes, pour le chantier que les ressources financent le plus
         tôt. Un vol plus lent que la production seule ne sert à rien. Les
         priorités passent d'abord (`palRecoit`, `palEnvoie`) ; chaque source
         garde son prochain chantier et son épargne, comme pour un palier.
         Appelée après les chantiers : c'est là que la file se sait vide. */
      const chantiersDAttente = Tm => {
        const seuilMs = Math.max(0, regleParam('INST_QUEUE_EMPTY', 'retardMaxMin', 30)) * 60e3;
        /* Ce que les objectifs de l'empire attendent encore, ressource par
           ressource, et l'heure où le plus lent serait réuni : un chantier
           d'attente peut puiser dans une ressource tant que l'heure où elle
           serait réunie ne dépasse pas celle-là. */
        const st = [0,0,0], prod = [0,0,0], besoin = [0,0,0];
        for(const x of P){
          const px = production(x); prod[0] += Math.max(0, px.m||0); prod[1] += Math.max(0, px.c||0); prod[2] += Math.max(0, px.d||0);
          for(let j = 0; j < 3; j++) st[j] += Math.max(0, x.st[j]) + (x.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0);
        }
        for(const g of goals) if(!dort(g)) g.cost.forEach((x,j)=>{ besoin[j] += x||0; });
        const manque = besoin.map((b,j)=>b-st[j]);
        const heuresDe = (x, j) => x > 0 ? (prod[j] > 0 ? x/prod[j] : Infinity) : 0;
        const hMax = Math.max(0, ...manque.map(heuresDe));
        const neRetardePas = c => c.every((x,j)=>!(x > 0) || heuresDe(manque[j]+x, j) <= hMax + seuilMs/3600e3);
        const ordre = ordreChantiers();
        const familles = ['mine', 'installation', 'hangar'].filter(f=>poidsCat(CAT_FAMILLE[f]) > 0)
          .sort((a,b)=>((3-poidsCat(CAT_FAMILLE[a]))*100 + ordre.indexOf(a)) - ((3-poidsCat(CAT_FAMILLE[b]))*100 + ordre.indexOf(b)));
        const POURQUOI = {mine:'la mine la plus rentable que tu peux payer tout de suite', nanite:'chaque niveau divise par deux le temps des chantiers de la planète',
          robot:'elle accélère tous les chantiers de la planète', shipyard:'il accélère le chantier spatial', lab:'il accélère la recherche',
          smetal:'plus de place pour le métal', scrystal:'plus de place pour le cristal', sdeut:'plus de place pour le deutérium'};
        for(const p of P){
          if(p.bq > Tm || p.flou || acts.some(a=>a.kind==='b' && a.p===p.i)) continue;
          // Un convoi qui remplit la file y lance déjà le chantier prévu.
          if(acts.some(a=>a.kind==='transfer' && a.remplit===p.i && a.remplitKind==='b')) continue;
          const libres = casesLibres(p);
          if(libres != null && libres <= 1) continue;
          const w = waits.filter(x=>x.kind==='b' && x.p===p.i && x.cost && isFinite(x.eta)).sort((a,b)=>a.eta-b.eta)[0];
          /* Un chantier retenu par l'épargne de la planète ne part pas avant
             que l'objectif qui la tient soit payé : c'est de là qu'il repart. */
          const mv = miseVague.get(p), tient = w && w.held ? Math.max(Tm, ...goals.filter(g=>g.p===p).map(g=>g.deadline), mv && isFinite(mv.h) ? Tm + mv.h*3600e3 : Tm) : Tm;
          const t0 = w ? Math.max(Tm + w.eta*1000, tient) : Infinity, res = reserveOf(p, Tm);
          const cands = [];
          for(const f of familles){
            if(f === 'mine') for(const u of rankUpgrades(p)) if(u.payback < Infinity && !u.extraSolar && B[u.key]) cands.push({k:u.key, lvl:u.lvl, why:POURQUOI.mine});
            if(f === 'installation') for(const k of ['nanite', 'robot', 'shipyard', 'lab']) cands.push({k, lvl:(p.b[k]||0)+1, why:POURQUOI[k]});
            if(f === 'hangar') for(const k of ['smetal', 'scrystal', 'sdeut']) cands.push({k, lvl:(p.b[k]||0)+1, why:POURQUOI[k]});
          }
          for(const x of cands){
            if(w && x.k === w.k) continue;
            if(reqOk(B[x.k].req, p).length || refused(cardKey('b', p.id, x.k)) || chantierOccupe(p, x.k, Tm) || lfOccupe(p, x.k, Tm)) continue;
            /* Le jeu refuse toute montée de labo pendant une recherche, où que
               soit le labo, et un labo hors du Réseau n'accélère rien (ISS-613). */
            if(x.k === 'lab' && (sim.rq > Tm || !laboAccelere(p.id, x.lvl))) continue;
            const c = levelCost(B[x.k], x.lvl);
            if(!can(p, c, res) || !neRetardePas(c)) continue;
            const d = buildTime(x.k, x.lvl, p), fin = Tm + d*1000;
            if(w){
              // Le chantier attendu part quand ses ressources sont là ET la file libre.
              c.forEach((v,j)=>{ p.st[j] -= v; }); const w2 = wait(p, w.cost); c.forEach((v,j)=>{ p.st[j] += v; });
              if(Math.max(fin, Tm + w2*1000, tient) - t0 > seuilMs) continue;
            }
            pay(p, c); p.bq = fin; p.bqKey = x.k;
            const k = x.k, L = x.lvl; sim.ev.push({at:fin, fn:()=>{ p.b[k] = Math.max(p.b[k], L); }});
            const pourquoi = w ? `File vide en attendant ${w.what} (vers ${formatTime(t0)}) : ${B[k].n} ${L} se paie avec ce que rien n'attend, sans retarder ${w.what} ni tes cibles. ${x.why[0].toUpperCase() + x.why.slice(1)}.`
              : `File vide, et le plan n'avait rien à y mettre : ${B[k].n} ${L} se paie avec ce que rien n'attend, sans retarder tes cibles. ${x.why[0].toUpperCase() + x.why.slice(1)}.`;
            acts.push({q:'Bâtiment · '+planetRef(p), what:`${B[k].n} ${L}`, why:pourquoi, cost:c, dur:d, end:fin, kind:'b', k, lvl:L, p:p.i, attente:true});
            c.forEach((v,j)=>{ manque[j] += v; });
            break;
          }
        }
      };
      const livreFiles = () => {
        const somme = x => x[0]+x[1]+x[2], lcC = shipStats('lc').cargoEff, scC = shipStats('sc').cargoEff;
        const vides = [];
        for(const dst of P){
          if(!dst.coords || palRecoit.has(dst) || palEnvoie.has(dst)) continue;
          const bVide = dst.bq<=Tm && !acts.some(a=>a.kind==='b' && a.p===dst.i);
          const tVide = dst===labP && sim.rq<=Tm && !acts.some(a=>a.kind==='t');
          /* ISS-368 : les deux files de forme de vie se vident comme les autres,
             et leur case attend ses ressources de la même façon. */
          const lfVide = q => dst.lfq[q]<=Tm && !acts.some(a=>a.kind==='lf' && a.p===dst.i && lfQueue(a.id)===q);
          for(const [kind, vide] of [['b', bVide], ['t', tVide], ['lfbuilding', lfVide('lfbuilding')], ['lfresearch', lfVide('lfresearch')]]){
            if(!vide) continue;
            const lf = kind.startsWith('lf');
            const w = waits.filter(x=>(lf ? x.kind==='lf' && lfQueue(x.id)===kind : x.kind===kind) && x.p===dst.i && x.cost && !x.held && x.eta>0).sort((a,b)=>a.eta-b.eta)[0];
            if(w) vides.push({dst, w, kind});
          }
        }
        /* Une priorité qui épargne garde la main sur le surplus de l'empire :
           les rapatriements le lui portent, et une file vide ailleurs ne le lui
           prend pas (choix de Wilfried, ISS-154). La ligne d'attente le dira. */
        const prioG = goals.filter(g=>g.key.startsWith('prio:') && isFinite(g.rang)).sort((a,b)=>a.rang-b.rang)[0];
        if(prioG){ for(const v of vides) v.w.pourPrio = prioG.label; return; }
        for(const {dst, w, kind} of vides){
          /* Un rapatriement de cette session qui apporte de quoi payer le
             chantier remplit déjà la file : c'est lui qui répond au constat. */
          const vers = acts.filter(a=>a.kind==='transfer' && a.dest===dst.coords && a.res && a.remplit == null);
          const apport = vers.reduce((t,a)=>t.map((x,j)=>x+(a.res[j]||0)), dst.st.slice());
          if(vers.length && w.cost.every((x,j)=>apport[j] >= x)){ Object.assign(vers[0], {remplit:dst.i, remplitKind:kind}); continue; }
          /* L'emplacement gardé au secours d'une planète bridée ne se garde pas
             contre elle : c'est elle qu'on remplit. */
          const place = () => libres - garde - (bridees.some(b=>b!==dst) ? 1 : 0);
          if(place() <= 0) continue;
          if((dst.liv||[]).length) continue;
          const cands = [];
          for(const q of P.concat(LUNES)){
            if(q===dst || !q.coords || palRecoit.has(q) || (q.transferAt||0)>Tm || (q.liv||[]).length) continue;
            if(refused(cardKey('transfer', q.lune ? q.id : (real.planets[q.i]||{}).id, dst.coords))) continue;
            const fl0 = q.lune ? q.ships : libreDe(q), soute = (fl0.lc||0)*lcC + (fl0.sc||0)*scC;
            const ships = soutePour(fl0, Math.min(soute, somme(w.cost))), fl = Object.keys(ships).length ? flight(q.coords, dst.coords, ships, 100) : null;
            if(!fl || (q.lune && fl.fuel > q.st[2])) continue;
            const keep = q.lune ? [0, 0, q.st[2]] : gardeSource(q, Tm);
            cands.push({q, fl0, soute, dist:fl.secs, fuel:fl.fuel, secs:fl.secs, libre:q.st.map((x,j)=>Math.max(0, x-keep[j]-(j===2 ? fl.fuel : 0)))});
          }
          /* Le vol le plus lent des deux décide de l'arrivée : il doit battre
             d'au moins `gainMin` minutes l'heure à laquelle la planète paierait
             seule, sinon le vol ne rapproche presque rien. */
          const gain = regleParam(GAIN_REGLE[kind] || 'INST_QUEUE_EMPTY', 'gainMin', 15) * 60;
          const vite = cands.filter(c=>c.secs + gain <= w.eta);
          if(!vite.length) continue;
          const heures = Math.max(...vite.map(c=>c.secs))/3600, pr = production(dst);
          const {besoin, plafond} = besoinPalier(w.cost, dst.st, [0,0,0], [pr.m,pr.c,pr.d], heures, pr.cap);
          /* Le tonnage minimal se juge sur chaque convoi choisi, plus bas (ENH-341). */
          if(plafond.length || !(somme(besoin) > 0)) continue;
          const picks = choisirSources(besoin, vite, x=>mse(...x));
          /* ENH-341 : le temps de file racheté ne justifie pas un petit convoi ;
             seule une planète bridée qu'on secourt passe dessous. */
          if(!bridees.includes(dst) && picks.some(pk=>!convoiVaut(pk.charge, (vite.find(c=>c.q===pk.q)||{}).fuel || 0))) continue;
          const apporte = picks.reduce((t,x)=>t.map((v,j)=>v+x.charge[j]), [0,0,0]);
          /* Tout ou rien : un convoi qui laisse la file vide n'a rien rempli. */
          if(!picks.length || besoin.some((x,j)=>apporte[j] < x) || picks.length > place()) continue;
          for(const pk of picks){
            const q = pk.q, c = vite.find(x=>x.q===q), ships = soutePour(c.fl0, somme(pk.charge));
            const fl = flight(q.coords, dst.coords, ships, 100);
            const sent = pk.charge.slice(), arrive = Tm + fl.secs*1000, back = arrive + fl.secs*1000;
            sent.forEach((x,j)=>q.st[j]-=x); q.st[2] = Math.max(0, q.st[2]-fl.fuel); q.transferAt = back;
            for(const [kk,nn] of Object.entries(ships)) q.ships[kk]-=nn;
            const l = {at:arrive, cargo:sent}; (dst.liv = dst.liv || []).push(l);
            sim.ev.push({at:arrive, fn:()=>{ sent.forEach((x,j)=>dst.st[j]+=x); dst.liv = dst.liv.filter(e=>e!==l); }});
            sim.ev.push({at:back, fn:()=>{ for(const [kk,nn] of Object.entries(ships)) q.ships[kk]=(q.ships[kk]||0)+nn; }});
            acts.push({q:'Flotte · '+(q.lune ? q.nom : planetRef(q)), what:`Transporter ${fmt(sent[0])} M, ${fmt(sent[1])} C, ${fmt(sent[2])} D ${q.lune ? `de ${q.nom} ` : ''}vers ${planetRef(dst)}`,
              ...(q.lune ? {gid:q.gid, depuisLune:true, actId:q.id} : {}),
              why:`De quoi lancer ${w.what} sur ${planetRef(dst)}, ${kind === 't' ? 'dont le labo' : kind === 'lfresearch' ? 'dont la recherche de forme de vie' : kind === 'lfbuilding' ? 'dont la file de forme de vie' : 'dont la file'} est vide : seule, la planète le paierait vers ${formatTime(Tm + w.eta*1000)}. ${shipList(ships)} · mission Transporter · arrivée vers ${formatTime(arrive)}.`,
              dur:fl.secs, end:arrive, kind:'transfer', ships, p:q.i, dest:dst.coords, res:sent, mission:3, titre:q.lune ? 'Remplir la file depuis la lune · Transporter' : 'Remplir la file · Transporter',
              but:`Pour ${w.what.replace(/\s*\(prix et durée estimés\)$/, '')}${q.lune ? ', depuis la lune' : ''}`, detail:isFinite(w.eta) ? [['Payable sans envoi', jourEnClair(Tm + w.eta*1000)]] : [], remplit:dst.i, remplitKind:kind,
              paie:{kind:w.kind, k:w.k, id:w.id, lvl:w.lvl, p:dst.i}});
            libres--;
          }
        }
      };
      /* Les heures qu'il faut à l'empire, stock et livraisons en route
         compris, pour réunir chaque ressource d'un prix : la plus longue. */
      const attenteEmpire = cost => {
        const st = [0,0,0], r = [0,0,0];
        for(const x of P){
          const px = production(x); r[0] += px.m||0; r[1] += px.c||0; r[2] += px.d||0;
          for(let j = 0; j < 3; j++) st[j] += Math.max(0, x.st[j]) + (x.liv||[]).reduce((t,l)=>t+((l.cargo||[])[j]||0), 0);
        }
        let h = 0;
        cost.forEach((c,j)=>{ const d = c-st[j]; if(d>0) h = Math.max(h, r[j]>0 ? d/r[j] : Infinity); });
        return h;
      };
      const servies = P.length > 1 ? livrePaliers() : new Set();
      if(P.length>1) for(const q of P){
        const dst = destOf(q);
        if(libres-garde<=0) break;
        if(!dst || q===dst || (q.transferAt||0)>Tm || servies.has(dst)) continue;
        /* ISS-137 : deux raisons de faire partir une ressource, tenues à
           part pour que chacune ne parte que pour ce qui la concerne. Le
           besoin de la destination (ses objectifs, ou le secours d'une
           planète bridée) ; et le vidage d'un hangar qui déborde ici. Mêlées,
           une source pleine de deutérium l'envoyait à l'autre bout de
           l'univers vers une planète qui n'en manquait pas, sous le motif de
           l'objectif. */
        const pr = production(q), besoin = [0,0,0], pourRes = [[],[],[]], pourCle = [[],[],[]];
        /* ISS-596 : la cible ne se paie qu'une fois réunie sa ressource la
           plus lente, à l'échelle de l'empire. D'ici là, la destination
           produit elle-même une part du reste : la faire venir privait les
           sources de leurs chantiers (le métal d'Astrophysique 16, retenue
           des jours par le cristal). Elle s'arrête à son hangar : ce qui le
           dépasse ne peut venir que d'un convoi (ISS-693). L'intervalle des
           connexions sert de marge : ce qui manquera encore partira à temps,
           plus tard. */
        const prD = production(dst), rD = [prD.m, prD.c, prD.d].map(x=>Math.max(0, x||0));
        for(const g of goals) if(g.p===dst && !dort(g)){
          /* Une recherche en vague n'appelle rien avant l'heure, sauf d'un
             hangar qui va déborder : garder y arrêterait la mine. */
          if(vague && vague.g === g){
            vague.reste.forEach((d,j)=>{ if(d>0 && (vague.ouverte || debordeBientot(q, j))){ besoin[j]=Math.max(besoin[j], d); pourRes[j].push(g.label); pourCle[j].push(g.key); } });
            continue;
          }
          const h = Math.max(0, attenteEmpire(g.cost) - iv), rh = isFinite(h) ? rD.map((x,j)=>Math.min(x*h, Math.max(0, prD.cap[j]-dst.st[j]))) : [0,0,0];
          g.cost.forEach((x,j)=>{ const d = x-dst.st[j]-rh[j]; if(d>0){ besoin[j]=Math.max(besoin[j], d); pourRes[j].push(g.label); pourCle[j].push(g.key); } });
        }
        /* Le manque d'une planète bridée est un besoin comme un objectif : sans
           lui ici, la destination changeait et rien ne partait. */
        const secours = bridees.includes(dst);
        if(secours) manqueDe.get(dst).forEach((x,j)=>besoin[j]=Math.max(besoin[j], x));
        /* Le vidage suit les seuils de « Stockage plein » et « bientôt plein » :
           le hangar est au seuil, ou y sera avant l'horizon de la règle. Il
           ramène la source sous `vise`, et assez bas pour tenir l'horizon. Il
           ne rejoint ce convoi que si la destination manque de la ressource,
           ou, dans la même galaxie, si elle garde la place de la loger ; sinon
           les ressources en trop (#44) s'en chargent : dépenser sur place,
           ou la planète la plus proche qui en a besoin. */
        const seuilP = regleParam('RES_STORAGE_FULL', 'seuil', .98), viseP = regleParam('RES_STORAGE_FULL', 'vise', .9);
        const capD0 = production(dst).cap, seuils = convoiSeuils();
        const memeGal = (parseC(q.coords)||[])[0] === (parseC(dst.coords)||[])[0];
        const rate = [pr.m, pr.c, pr.d], vidage = [0,0,0], pleinA = ['','',''];
        pr.cap.forEach((cap,j)=>{
          const h = horizonPlein(q, j)/3600, r = Math.max(0, rate[j]||0);
          if(!debordeBientot(q, j)) return;
          const v = Math.max(0, q.st[j] - Math.max(0, Math.min(cap*viseP, cap - r*h)));
          if(besoin[j] > 0) vidage[j] = v;
          else if(memeGal) vidage[j] = Math.max(0, Math.min(v, Math.floor(capD0[j]*seuils.place - dst.st[j])));
          if(vidage[j] > 0) pleinA[j] = q.st[j] >= cap*seuilP ? `${q.st[j] >= cap ? 'plein' : 'presque plein'} (${Math.round(q.st[j]/cap*100)} %)`
            : `plein vers ${formatTime(Tm + (cap-q.st[j])/r*3600e3)}`;
        });
        const want = besoin.map((b,j)=>Math.max(b, vidage[j]));
        const pour = [...new Set(pourRes.flat())];
        /* Ce que la planète garde : ses chantiers prévus, et ce qu'elle met
           elle-même de côté. `pickBuildings` est appelé sans les objectifs,
           donc il ignore l'épargne — un rapatriement vidait la réserve de la
           priorité qu'il était censé servir. */
        /* Rien à porter : pas la peine de classer les chantiers de la source
           pour savoir ce qu'elle garde (la moitié du plan, avec dix cibles). */
        if(want[0]+want[1]+want[2] < surplusMin()) continue;
        const keep = gardeSource(q, Tm, secours, vague && vague.dst === dst && !secours ? vague.manque : null);
        /* La part mise de côté part avec la vague ; et une planète à l'arrêt
           passe devant elle : elle perd de la production à chaque heure. */
        if((secours || (vague && vague.dst === dst)) && miseVague.has(q)) miseVague.get(q).res.forEach((x,j)=>{ keep[j] -= x; });
        const amt = want.map((w,j)=>Math.max(0, Math.min(w, q.st[j]-keep[j])));
        const sum = amt[0]+amt[1]+amt[2]; if(sum < surplusMin()) continue;
        const lcC = shipStats('lc').cargoEff, scC = shipStats('sc').cargoEff, soute = x => (x.ships.lc||0)*lcC + (x.ships.sc||0)*scC;
        /* Pour une vague, 25 transporteurs devant 8 M en feraient huit tours :
           la planète à qui il reste le plus de soute, sa propre part servie,
           vient alors charger. Pas toujours le centre : ses transporteurs
           restent là où ils ont chargé, et une planète sans flotte gardait sa
           part jusqu'au bout. */
        const deTrop = x => soute(x) - ((miseVague.get(x)||{res:[]}).res.reduce((a,b)=>a+b, 0));
        const porte = vague && vague.dst === dst && !secours ? P.filter(x=>x!==q && x.coords).sort((a,b)=>deTrop(b)-deTrop(a))[0] : null;
        const petite = porte && soute(q) < sum && deTrop(porte) > soute(q);
        const own = soute(q) > 0 && !petite, src = own ? q : porte || hubP;
        if(refused(cardKey('transfer', (real.planets[src.i]||{}).id, (own?dst:q).coords))) continue;
        // ISS-174 : des transporteurs sont déjà en route vers elle.
        if(!own && (q.aVideAt||0) > Tm) continue;
        let left = sum; const lc = Math.min(src.ships.lc||0, Math.ceil(left/lcC)); left -= lc*lcC; const sc = left>0 ? Math.min(src.ships.sc||0, Math.ceil(left/scC)) : 0;
        if(!lc && !sc) continue;
        const ships = {}; if(lc) ships.lc=lc; if(sc) ships.sc=sc;
        const fl = flight(q.coords, dst.coords, ships, 100); if(!fl) continue;
        // L'aller à vide part du chantier, pas de la destination : les deux
        // trajets cessent d'être symétriques dès que la cible n'est pas le hub.
        const flOut = own ? null : flight(src.coords, q.coords, ships, 100);
        if(!own && !flOut) continue;
        const cap = lc*lcC + sc*scC, k = Math.min(1, cap/sum), sent = amt.map(x=>Math.floor(x*k));
        /* Un convoi doit valoir le vol : assez de cargaison, et un carburant
           qui n'en mange pas une part trop grosse. Sinon il prend un
           emplacement de flotte et l'attention du joueur pour presque rien.
           Le secours d'une planète bridée passe outre : elle perd de la
           production à chaque heure. */
        const valeur = mse(...sent), carbu = fl.fuel + (flOut ? flOut.fuel : 0);
        if(!secours && (valeur < seuils.min || carbu > seuils.carburant*valeur)) continue;
        // Un Transporter revient toujours à son point de départ, donc un trajet
        // de plus que l'aller chargé — et après un Stationner ce point de départ
        // est la colonie : les vaisseaux y restent, la principale ne les revoit pas.
        const aller = Tm + (own ? 0 : flOut.secs*1000);
        const arrive = aller + fl.secs*1000, back = arrive + fl.secs*1000;
        sent.forEach((x,j)=>q.st[j]-=x); q.st[2] = Math.max(0, q.st[2]-fl.fuel); q.transferAt = back;
        for(const [kk,n] of Object.entries(ships)) src.ships[kk]-=n;
        /* Une vague se compte : ce qui vole déjà vers elle n'est pas renvoyé
           par la planète suivante, ni à la connexion d'après. */
        const l = vague && vague.dst === dst ? {at:arrive, cargo:sent} : null;
        if(l){ (dst.liv = dst.liv || []).push(l); sent.forEach((x,j)=>{ vague.reste[j] = Math.max(0, vague.reste[j]-x); }); if(miseVague.has(q)){ const m = miseVague.get(q).res; sent.forEach((x,j)=>{ m[j] = Math.max(0, m[j]-x); }); if(!m.some(x=>x>0)) miseVague.delete(q); } }
        sim.ev.push({at:arrive, fn:()=>{ sent.forEach((x,j)=>dst.st[j]+=x); if(l) dst.liv = dst.liv.filter(e=>e!==l); }});
        sim.ev.push({at:back, fn:()=>{ for(const [kk,n] of Object.entries(ships)) q.ships[kk]=(q.ships[kk]||0)+n; }});
        // Une mission part toujours de la planète où est la flotte. Sans
        // transporteur sur la colonie, il faut d'abord l'y amener À VIDE — en
        // Stationner, pas en Transporter : Transporter repartirait tout seul
        // et les vaisseaux ne seraient plus là pour charger. C'est ce premier
        // trajet qu'on annonce, et le minuteur prévient quand ils se posent.
        const charge = `${fmt(sent[0])} M, ${fmt(sent[1])} C, ${fmt(sent[2])} D`;
        /* Une livraison n'est pas plafonnée, la production si : une cargaison
           qui fait déborder la destination y arrête la mine. La carte le dit
           avant l'envoi, et nomme une planète qui a la place quand il y en a. */
        const capD = production(dst).cap, trop = [0,1,2].filter(j=>sent[j]>0 && dst.st[j]+sent[j] > capD[j]);
        const alt = trop.length ? P.find(x=>x!==dst && x!==q && x.coords && [0,1,2].every(j=>!(sent[j]>0) || x.st[j]+sent[j] <= production(x).cap[j]*.95)) : null;
        const avert = trop.length ? ' ' + debordeTexte(planetRef(dst), trop) + (alt ? ` Autre cible avec la place : ${planetRef(alt)}.` : '') : '';
        /* Un motif par ressource, dans l'ordre où elles priment : le secours
           d'une planète à l'arrêt, un objectif qui épargne à destination, et
           sinon le hangar qui déborde ici. Les ressources qui partent pour la
           même raison se disent ensemble. */
        /* ENH-444 : les objectifs qu'une cargaison sert, par leur clé : le
           prévisionnel rattache ainsi un rapatriement au chemin d'une cible. */
        const pourDe = (sent, besoin, cles) => { const k = [...new Set([0,1,2].filter(j=>sent[j]>0 && besoin[j]>0).flatMap(j=>cles[j]))]; return k.length ? k : undefined; };
        const raisonDe = j => besoin[j] > 0 && secours && manqueDe.get(dst)[j] > 0 ? `${planetRef(dst)} tourne au ralenti faute d'énergie et n'a pas de quoi payer sa centrale`
          : besoin[j] > 0 && pourRes[j].length ? `pour ${[...new Set(pourRes[j])].join(' et ')} sur ${planetRef(dst)}`
          : `${j === 2 ? 'réservoir' : 'hangar'} de ${planetRef(q)} ${pleinA[j]}`;
        const groupes = [];
        [0,1,2].filter(j=>sent[j]>0).forEach(j=>{ const r = raisonDe(j), g = groupes.find(x=>x.r===r); if(g) g.js.push(j); else groupes.push({r, js:[j]}); });
        const liste = js => js.map(j=>NOM_RES[j]).join(', ').replace(/, ([^,]*)$/, ' et $1');
        const motif = groupes.map(g=>`${majus(liste(g.js))} : ${g.r}.`).join(' ') + ' ';
        /* La carte ne dit qu'un but, en deux mots : le premier motif. Plusieurs
           ressources parties pour des raisons différentes se détaillent. */
        const j0 = [0,1,2].find(j=>sent[j]>0), pourCentrale = besoin[j0] > 0 && secours && manqueDe.get(dst)[j0] > 0, centrale = pourCentrale && centraleDe.get(dst),
          but = pourCentrale ? 'Pour sa centrale, énergie en déficit'
          : besoin[j0] > 0 && pourRes[j0].length ? `Pour ${[...new Set(pourRes[j0])].join(' et ')}` : `${j0 === 2 ? 'Réservoir' : 'Hangar'} ${pleinA[j0]}`.trim();
        const note = [groupes.length > 1 ? motif.trim() : '', avert.trim()].filter(Boolean).join(' ');
        acts.push(own
          ? {q:'Flotte · '+planetRef(q), what:`Rapatrier vers ${planetRef(dst)} : ${charge}`,
             why:`${motif}${shipList(ships)} déjà sur place · mission Transporter · arrivée vers ${formatTime(arrive)}${avert}`,
             dur:(arrive-Tm)/1000, end:arrive, kind:'transfer', ships, p:src.i, dest:dst.coords, res:sent, mission:3, titre:'Rapatrier · Transporter', but, note,
             pour:pourDe(sent, besoin, pourCle), ...(centrale ? {paie:{kind:'b', k:centrale.k, lvl:centrale.lvl, p:dst.i}} : {})}
          : {q:'Flotte · '+planetRef(src), what:`Envoie ${shipList(ships)} vers ${planetRef(q)}`,
             why:`${motif}À vide : il n'y a aucun transporteur sur ${planetRef(q)}. Mission Stationner, arrivée vers ${formatTime(aller)}. Tu lances ensuite depuis ${planetRef(q)} un Transporter chargé de ${charge} vers ${planetRef(dst)}, arrivée vers ${formatTime(arrive)} — il repart à vide, ces vaisseaux restent basés sur ${planetRef(q)}.${avert}`,
             dur:(aller-Tm)/1000, end:aller, kind:'transfer', ships, p:src.i, dest:q.coords, mission:4, titre:'Envoyer à vide · Stationner', but:'À vide, pour charger là-bas', note:[motif.trim(), avert.trim()].filter(Boolean).join(' '),
             suite:`Puis, depuis ${planetRef(q)} : Transporter ${charge} vers ${planetRef(dst)}, arrivée vers ${formatTime(arrive)}.`});
        libres--;
      }
      for(let lance=0; lance<Math.min(3, libres) && expoBusy.filter(e=>e>Tm).length < maxExpo; lance++){
        /* Le même classement que le bloc Expéditions, sur les planètes
           simulées : `expoCandidats` lit S.planets, qui n'est pas encore à
           jour ici. `expoDeja` fait que deux lancements du même passage ne
           visent pas deux fois le même système. */
        /* Plus de filtre sur un refus : la carte d'expédition ne se dessine
           plus dans le panneau, donc plus personne ne peut poser ce « Non ».
           Un vieux refus en stockage écartait une planète ici pendant que le
           bloc la proposait à côté, sans que rien ne le dise. */
        /* ENH-210 : la même cible que le bloc, déplacée au voisin libre quand
           le système de la planète a déjà reçu une expédition. */
        const cands = P.map(p=>{ const f = expoFleet(p.ships, p), c = f ? expoCible(p, Tm, expoDeja, f.ships) : null;
            return {p, f, tgt:c && c.tgt, cible:c}; })
          .filter(x=>x.f && x.tgt)
          .map(x=>Object.assign(x, expoScore(x.f, x.p.coords, Tm, expoDeja, x.cible)))
          .sort((a,b)=>b.score-a.score || b.f.cargo-a.f.cargo);
        if(!cands.length) break;
        const {p, f, tgt, cible} = cands[0];
        const fl = flight(p.coords, tgt, f.ships, 100); if(!fl) break;
        expoDeja[cible.sys] = (expoDeja[cible.sys]||0) + 1;
        const total = 2*fl.secs + expoDuree(fl.secs, Tm)*3600, fuel = fl.fuel*2, c=[0,0,fuel];
        const dRate = Math.max(1, production(p).d), smallFuel = p.st[2] >= fuel && fuel/dRate*3600 <= 15*60;
        if(!smallFuel && !can(p,c,reserveOf(p,Tm))){ waits.push({q:'Flotte · '+planetRef(p), what:'Expédition', eta:wait(p,c), cost:c, miss:missOf(p,c), kind:'expo', p:p.i}); break; }
        pay(p,c);
        for(const [k,n] of Object.entries(f.ships)){ p.ships[k]-=n; sim.away[k]=(sim.away[k]||0)+n; }
        const ret = Tm + total*1000, out = Object.assign({}, f.ships);
        expoBusy.push(ret);
        sim.ev.push({at:ret, fn:()=>{ for(const [k,n] of Object.entries(out)){ p.ships[k]=(p.ships[k]||0)+n; sim.away[k]-=n; } }});
        acts.push({q:'Flotte · '+planetRef(p), what:'Expédition : '+shipList(f.ships), why:`Ramène des ressources, parfois des vaisseaux, pour ${fmt(fuel)} deut de carburant · vers ${tgt}, retour vers ${formatTime(ret)} · soute ${fmt(f.cargo)} pour ${fmt(f.cap)} max`, cost:c, dur:total, end:ret, kind:'expo', ships:out, p:p.i, dest:tgt, mission:15});
      }
      for(const p of P){
        if(p.b.shipyard<1 || p.sq>Tm || chantierBloque(p, Tm)) continue;
        /* Un lot sorti du chantier sans être relu : on ne sait plus combien de
           satellites tournent, donc on n'en propose pas d'autres. */
        if(p.flou) continue;
        /* Le prix n'est pas le seul critère : un satellite ne se répare pas, il
           part en débris au premier raid et l'énergie retombe le jour où on en a
           le plus besoin. Ce risque-là ne se calcule pas — il se choisit, dans
           les Réglages. planetAlerts dit pourquoi quand le choix est non. */
        if(refused(cardKey('sats', p.id, ''))) continue;
        if(wantColony && p===dep && !sim.colShip && sim.tech.impulse>=3 && p.b.shipyard>=4) continue;
        /* ISS-226, ENH-245 : un seuil ponctuel (le Terraformeur à la dernière
           case ou en priorité, la Graviton en priorité) que la production ne
           couvre pas. Des satellites le débloquent sans prendre de case, et le
           jeu ne vérifie l'énergie qu'au lancement : ce cas passe donc avant le
           refus des satellites, qui vaut pour l'énergie de base. */
        const dc = seuilPonctuel(p, P);
        if(dc && dc.manque > 0 && dc.n > 0 && !refused(cardKey(dc.k === 'terra' ? 'b' : 't', dc.k === 'terra' ? p.id : '', dc.k))){
          const n = dc.n, c = SAT_COST.map(x=>x*n), what = `${n} Satellites solaires, puis ${dc.k === 'terra' ? 'Terraformeur' : dc.nom} ${dc.lvl}`;
          const pour = dc.k === 'graviton' ? `sur ${p.name}, la planète au labo suffisant à qui il en manque le moins : lance-la depuis là`
            : casesLibres(p) === 1 ? 'pour la dernière case libre' : 'que tu as mis en priorité';
          const exception = satsOk(p) ? '' : 'Exception : seuil ponctuel. Les satellites sont refusés comme énergie de base, mais utiles ici le temps du lancement. ';
          const why = `${exception}Il manque ${fmt(dc.manque)} d'énergie ${dc.k === 'terra' ? 'au Terraformeur' : 'à la ' + dc.nom} ${dc.lvl} (${fmt(dc.requis)} exigés) ${pour}. L'énergie n'est vérifiée qu'au lancement : des satellites détruits plus tard n'annulent rien.`;
          if(can(p,c,reserveOf(p,Tm))){
            pay(p,c); const d = n*2000/(2500*(1+p.b.shipyard)*Math.pow(2,p.b.nanite)*ecoSpeed())*3600, pp=p, fin=Tm+d*1000;
            pp.sq=fin; pp.satPending=fin; sim.ev.push({at:fin, fn:()=>{ pp.sats+=n; pp.satPending=0; }});
            acts.push({q:'Chantier spatial · '+planetRef(p), what, why, cost:c, dur:d, end:fin, kind:'sats', n, p:p.i});
          } else { const e=wait(p,c); soft.push({p, cost:c, eta:e}); waits.push({q:'Chantier spatial · '+planetRef(p), what, why, eta:e, cost:c, miss:missOf(p,c), kind:'sats', p:p.i}); }
          continue;
        }
        /* Le prix n'est pas le seul critère (plus haut) : sans l'accord du
           joueur, pas de satellites comme énergie de base. */
        if(!satsOk(p)) continue;
        const pr = production(p), best = rankUpgrades(p).find(u=>u.payback<Infinity);
        const satE = satEnergy(p.tmax) * (1 + (S.settings.cls==='collector'?.1:0) + (S.settings.eng?.1:0));
        let need = pr.factor<1 ? pr.eCons-pr.eProd : 0;
        if(best && best.extraSolar){ const after = production(planeteDurable(p),{[best.key]:best.lvl}); need = Math.max(need, after.eCons-after.eProd); }
        if(need<=0) continue;
        const n = Math.ceil(need/satE) + 1, c = SAT_COST.map(x=>x*n);
        const solarAlt = rangeCost(B.solar, p.b.solar, p.b.solar + Math.max(1, best ? best.extraSolar : 1));
        if(mse(...c) >= mse(...solarAlt)) continue;
        if(can(p,c,reserveOf(p,Tm))){
          pay(p,c); const d = n*2000/(2500*(1+p.b.shipyard)*Math.pow(2,p.b.nanite)*ecoSpeed())*3600, pp=p, fin=Tm+d*1000;
          pp.sq=fin; pp.satPending=fin; sim.ev.push({at:fin, fn:()=>{ pp.sats+=n; pp.satPending=0; }});
          acts.push({q:'Chantier spatial · '+planetRef(p), what:`${n} Satellites solaires`, why:`+${Math.round(n*satE)} énergie, ${Math.round(mse(...solarAlt)/Math.max(1,mse(...c)))}x moins cher que la centrale${p.def ? '' : ' · aucune défense vue ici : un raid les emporte tous'}`, cost:c, dur:d, end:fin, kind:'sats', n, p:p.i});
        } else { const e=wait(p,c); soft.push({p, cost:c, eta:e}); waits.push({q:'Chantier spatial · '+planetRef(p), what:`${n} Satellites solaires`, eta:e, cost:c, miss:missOf(p,c), kind:'sats', p:p.i}); }
      }
      // Les deux files de forme de vie sont indépendantes de la file des
      // bâtiments : elles tournent en parallèle, mais puisent au même stock.
      // Passées avant, elles servent les premières et ignorent ce qu'un
      // bâtiment épargne ; passées après, elles s'effacent devant lui.
      /* ENH-718 : le retour de la meilleure mine, à qui se mesure un bâtiment
         de forme de vie qui voudrait passer devant elle. */
      const retourMine = p => Math.min(Infinity, ...rankUpgrades(p).filter(u=>['metal','crystal','deut'].includes(u.key)).map(u=>u.payback));
      const lfPass = (devant, seules)=>{
        const lentes = new Set();
        /* ponytail: le coût en énergie d'une case non encore construite n'est pas
           lu sur la page du jeu ; on se contente du bilan actuel. À remplacer par
           la consommation lue dans l'infobulle quand le lecteur la relèvera. */
        if(lfMode()==='off') return lentes;
        for(const p of P) for(const q of ['lfbuilding','lfresearch']){
          if(seules && !(q==='lfbuilding' && seules.has(p.id))) continue;
          if(p.lfq[q]>Tm) continue;
          /* FDV_DATA_MISSING : une planète sans race ne reçoit rien, une case
             sans nom ni niveau lisible non plus — pas de conseil à l'aveugle. */
          const susp = lfSusp.get(p.id); if(susp && susp.tout) continue;
          const liste = lfCandidates(p, q).filter(c=>!refused(cardKey('lf', p.id, c.id)) && !(susp && susp.ids.has(c.id))); if(!liste.length) continue;
          /* ISS-309 : le jeu refuse toute case de forme de vie tant que l'Usine
             de nanites de la planète monte (« L'usine de nanites est en
             chantier »). La case attend la fin de la montée : ce n'est pas un
             mur, elle redevient possible d'elle-même. La recherche n'est pas
             touchée tant que le jeu ne l'a pas montrée bloquée elle aussi. */
          if(q === 'lfbuilding' && naniteBloqueLf(p, Tm)){
            const ch = liste[0], t = formatTime(p.bq);
            waits.push({q:'Forme de vie · '+planetRef(p), what:`${ch.nom} ${ch.next} : nanites en chantier jusqu'à ${t}`, src:ch.src,
              why:`${ch.why ? ch.why + ' — ' : ''}disponible à ${t} (nanites en chantier)`,
              eta: Math.max((p.bq - Tm)/1000, wait(p, ch.cost)), cost:ch.cost, miss:missOf(p, ch.cost), kind:'lf', id:ch.id, lvl:ch.next, p:p.i});
            continue;
          }
          /* ISS-752 : pendant une recherche de forme de vie, le jeu refuse la
             case Technologies de la planète (« Une recherche est en cours ! »).
             Elle attend la fin de la recherche ; une autre case prend sa place. */
          if(q === 'lfbuilding' && p.lfq.lfresearch > Tm){
            const iT = liste.findIndex(c => lfTechno(c.id));
            if(iT === 0){
              const ch = liste[0], t = formatTime(p.lfq.lfresearch);
              waits.push({q:'Forme de vie · '+planetRef(p), what:`${ch.nom} ${ch.next} : recherche de forme de vie en cours jusqu'à ${t}`, src:ch.src,
                why:`${ch.why ? ch.why + ' — ' : ''}disponible à ${t} (recherche de forme de vie en cours)`,
                eta: Math.max((p.lfq.lfresearch - Tm)/1000, wait(p, ch.cost)), cost:ch.cost, miss:missOf(p, ch.cost), kind:'lf', id:ch.id, lvl:ch.next, p:p.i});
            }
            if(iT >= 0) liste.splice(iT, 1);
            if(!liste.length) continue;
          }
          /* Au plafond, cette file sert à vider le stock : la case la plus
             chère qu'on peut payer tout de suite y fait plus que la moins
             chère, qui laisse le plafond en place. Hors plafond, le tri de
             lfCandidates garde la main. */
          const prLf = production(p), plein = [0,1,2].find(j => [prLf.m,prLf.c,prLf.d][j] > 0 && p.st[j] >= prLf.cap[j]*.98);
          const ch = plein == null ? liste[0]
            : (liste.filter(c => c.cost[plein] > 0 && can(p, c.cost, null)).sort((a,b)=>b.cost[plein]-a.cost[plein])[0] || liste[0]);
          /* ENH-718 : « avant les bâtiments » ne vaut pas pour un niveau qui se
             rembourse bien plus lentement que la mine d'à côté : il repasse
             après elle. Une priorité, la population et un stock plein ne se
             jugent pas au rendement. */
          if(devant && q==='lfbuilding' && plein==null && !ch.voulue && !lfPousseePop(p, q, ch.id) && Number.isFinite(ch.retour) && lfTropLent(ch, retourMine(p))){ lentes.add(p.id); continue; }
          // softRes ne retient que les chantiers de moins de trois heures : c'est
          // le bon arbitrage pour la flotte, qui part et revient. Pour les
          // formes de vie, « après les bâtiments » doit valoir aussi pour une
          // centrale à six heures, sinon le réglage ne protège presque rien.
          /* La case qu'une priorité finance ne bute pas sur sa propre épargne. */
          const gLf = goals.find(g=>g.p===p && g.lf===ch.id);
          /* ISS-607 : la case qui débloque la population (refus du jeu,
             affamés, logement plein) ne bute pas sur l'épargne des bâtiments
             à venir ; celle d'une priorité, si. */
          const res = devant || lfPousseePop(p, q, ch.id) ? reserveOf(p,Tm,gLf)
            : reserveOf(p,Tm,gLf).map((x,j)=>x+softAll(p)[j]);
          if(can(p, ch.cost, res)){
            pay(p, ch.cost); p.lfq[q] = Tm + ch.secs*1000;
            const id = ch.id, lvl = ch.next;
            // ce que la file monte : le palier d'une priorité repart du niveau suivant
            p.lfMonte = Object.assign({}, p.lfMonte, {[id]: p.lfq[q]});
            sim.ev.push({at:Tm + ch.secs*1000, fn:()=>{ if(p.lf[id]) p.lf[id] = Object.assign({}, p.lf[id], {lvl, cost:null}); }});
            acts.push({q:'Forme de vie · '+planetRef(p), what:`${ch.nom} ${ch.next}`, why:ch.why, src:ch.src, at:ch.at, cost:ch.cost, dur:ch.secs, end:Tm+ch.secs*1000, kind:'lf', id:ch.id, lvl:ch.next, p:p.i});
          } else {
            const eta = wait(p, ch.cost);
            waits.push({q:'Forme de vie · '+planetRef(p), what:`${ch.nom} ${ch.next}${ch.src==='estimé' ? ' (prix et durée estimés)' : ''}`, src:ch.src, eta, cost:ch.cost, held:res.some(x=>x>0), heldBy:heldByOf(p,Tm), miss:missOf(p, ch.cost), kind:'lf', id:ch.id, lvl:ch.next, p:p.i});
            soft.push({p, cost:ch.cost, eta});
          }
        }
        return lentes;
      };
      /* Une case de forme de vie consomme de l'énergie comme une mine. Tant que
         la planète est en négatif, la passer devant revient à payer un bâtiment
         dont la production est déjà bridée : la centrale d'abord. */
      const lfLentes = lfMode()==='first' ? lfPass(true) : null;
      for(const p of P){
        if(p.bq>Tm) continue;
        const gPrio = goals.find(g=>g.p===p && g.key.startsWith('prio:'));
        const cands = pickBuildings(p, {T:Tm, iv, wantColony, dep, labNeed:nr.labNeed, labP, researchRunning:sim.rq>Tm, goals, hub:hubP, souteManque, prio:gPrio ? prioPas.get(p.id) : null, livre:livreDe(p)});
        if(!cands.length) continue;
        const res = reserveOf(p,Tm);
        /* La réserve se calcule par candidat, et pas une fois pour la liste :
           une réserve unique opposerait l'épargne de la priorité à la priorité
           elle-même, et aux deux chantiers de secours qui protègent la
           production qui la paie — la planète ne construirait plus rien du
           tout, et pour aussi longtemps que l'épargne dure. C'est à quoi sert
           `libre`. Ce que la réserve retient, ce sont les mines du classement. */
        const ch = cands.find(x=>can(p, levelCost(B[x.k],x.lvl), x.libre ? reserveOf(p,Tm,gPrio) : res));
        /* ISS-154 : le hangar d'un détour, une fois le palier parti, se lisait
           comme un doublon de la livraison. Il dit d'abord pour quoi il est là :
           loger ce qui arrive. */
        const ph = ch && ch.prio && gPrio && gPrio.palier && gPrio.palier.hangar;
        if(ph && ch.k === ['smetal','scrystal','sdeut'][ph.j] && sim.paliers.has(gPrio.palier.id)){
          const pal = gPrio.palier, l = (p.liv||[]).filter(x=>(x.cargo||[])[ph.j] > 0).sort((a,b)=>a.at-b.at)[0];
          ch.why = `Pour loger le ${NOM_RES[ph.j]} livré${l ? ` vers ${formatTime(l.at)}` : ''} : ${B_SHORT[pal.k]} ${pal.a} en demande ${fmt(pal.cost[ph.j])}, le hangar actuel n'en loge que ${fmt(production(p).cap[ph.j])}. ${whyLead(ch.why)}`.trim();
        }
        if(ch){ const c=levelCost(B[ch.k],ch.lvl); pay(p,c); const d=buildTime(ch.k,ch.lvl,p), k=ch.k, L=ch.lvl, fin=Tm+d*1000; p.bq=fin; p.bqKey=k; sim.ev.push({at:fin, fn:()=>{ p.b[k]=Math.max(p.b[k],L); }}); acts.push({q:'Bâtiment · '+planetRef(p), what:`${B[k].n} ${L}`, why:ch.why, cost:c, dur:d, end:fin, kind:'b', k, lvl:L, p:p.i, pour:ch.prio && gPrio ? [gPrio.key] : undefined}); }
        else { const w=cands.map(x=>({x, eta:wait(p,levelCost(B[x.k],x.lvl))})).sort((a,b)=>a.eta-b.eta)[0];
          // `held` dira un jour « retenu : tu épargnes pour Labo 10 », et un
          // candidat que la réserve ne regarde pas ne doit pas le dire à tort.
          waits.push({q:'Bâtiment · '+planetRef(p), what:`${B[w.x.k].n} ${w.x.lvl}`, eta:w.eta, cost:levelCost(B[w.x.k],w.x.lvl), held:(w.x.libre ? reserveOf(p,Tm,gPrio) : res).some(x=>x>0), heldBy:heldByOf(p,Tm,w.x.libre ? gPrio : null), miss:missOf(p,levelCost(B[w.x.k],w.x.lvl)), kind:'b', k:w.x.k, lvl:w.x.lvl, p:p.i}); soft.push({p, cost:levelCost(B[w.x.k],w.x.lvl), eta:w.eta}); }
        /* Une priorité qui n'a pas été servie cette session le dit elle-même.
           Elle n'est que le troisième candidat : un secours payable à chaque
           session la mangeait l'une après l'autre sans qu'une seule ligne le
           dise, et la ligne d'attente ci-dessus ne parle que du candidat le
           plus proche, qui n'est pas elle. L'attente se mesure après le
           paiement du chantier retenu : c'est de là que le joueur repart. */
        const lePas = cands.find(x=>x.prio);
        if(lePas && lePas !== ch && !waits.some(x=>x.p===p.i && x.k===lePas.k)){
          const c = levelCost(B[lePas.k], lePas.lvl);
          waits.push({q:'Bâtiment · '+planetRef(p), what:`${B[lePas.k].n} ${lePas.lvl}`, why:lePas.why, eta:wait(p,c), cost:c, held:reserveOf(p,Tm,gPrio).some(x=>x>0), heldBy:heldByOf(p,Tm,gPrio), miss:missOf(p,c), kind:'b', k:lePas.k, lvl:lePas.lvl, p:p.i});
        }
      }
      if(lfMode()==='after') lfPass(false);
      else if(lfLentes && lfLentes.size) lfPass(false, lfLentes);
      // Chaque planète qui a un chantier peut construire : le hub pour la soute
      // de l'empire, une colonie pour ses propres transporteurs.
      /* Les planètes au palier dont le chantier reste libre : le surplus de
         stock y passe en défense, mais seulement après la recherche. */
      const surplusApres = [];
      for(const p of P){
        const estHub = p === hubP;
        /* ISS-411 : le reste d'un lot commencé passe avant toute autre
           commande du chantier, même occupé : le jeu en accepte d'autres à
           la suite de sa file, et c'est le lot que le joueur a commencé. */
        const rl = restesLot[p.i];
        if(rl && p.b.shipyard>=1 && !p.flou && !chantierBloque(p, Tm) && !refused(cardKey('def', p.id, 'reste'))){
          const ships = {};
          const L = p.st.slice();
          for(const [k, n0] of Object.entries(rl.ships)){
            const c = DEF[k].c, n = Math.min(n0, ...c.map((x,j)=>x>0 ? Math.floor(L[j]/x) : Infinity));
            if(n < 1 || n < lotDefMin(c, n0, production(p).cap, lotDefensePart())) continue;
            ships[k] = n; c.forEach((x,j)=>{ L[j] -= x*n; });
          }
          if(Object.keys(ships).length){
            restesLot[p.i] = null;
            const cost = [0,1,2].map(j=>Object.entries(ships).reduce((a,[k,n])=>a+DEF[k].c[j]*n, 0));
            const d = Object.entries(ships).reduce((a,[k,n])=>a+shipTime(k,n,p), 0), fin = Math.max(p.sq, Tm)+d*1000;
            pay(p,cost); p.sq = fin; sim.ev.push({at:fin, fn:()=>addBuilt(p, ships)});
            acts.push({q:'Défense · '+planetRef(p), what:'Construire '+shipList(ships), cost, dur:d, end:fin, kind:'def', k:'reste', reste:true, ships, p:p.i,
              why:`Reste du lot commencé à ${formatTime(rl.at)} : ${shipList(rl.fait)} déjà commandé${Object.values(rl.fait).reduce((a,n)=>a+n,0) > 1 ? 's' : ''}. Le jeu commande une pièce à la fois : une case, son nombre, Construire, puis la suivante.`});
            continue;
          }
        }
        /* `flou` : le chantier a sorti un lot dont le jeu n'a pas dit le
           nombre. Proposer ici reviendrait à compter sur une flotte et une
           défense d'avant le lot — c'est ce qui faisait revenir « 10 grands
           transporteurs » à chaque plan. */
        if(p.b.shipyard>=1 && p.sq<=Tm && !p.flou && chantierBloque(p, Tm)){
          /* La défense attendue se reporte à la fin de l'amélioration : la
             session suivante la propose, et l'attente dit pourquoi d'ici là. */
          const props = defPropositions(p);
          if(props && props.ordre.length)
            waits.push({q:'Défense · '+planetRef(p), what:'Défense', why:`Chantier bloqué par ${p.bqKey === 'nanite' ? "l'Usine de nanites" : 'le Chantier spatial'} jusqu'à ${formatTime(p.bq)}`, eta:p.bq, kind:'def', p:p.i});
        }
        else if(p.b.shipyard>=1 && p.sq>Tm && !p.flou && (p.fileLots||[]).length){
          /* Chantier occupé par la file lue (ISS-246) : la défense qui manque
             encore une fois la file sortie attend sa fin, et le dit. */
          const enFile = {};
          for(const l of p.fileLots) if(l.cat === 'defs' && l.fin > Tm) enFile[l.k] = (enFile[l.k]||0) + l.n;
          const props = defPropositions(p, {enFile});
          if(props && props.ordre.length && !waits.some(w=>w.kind==='def' && w.p===p.i))
            waits.push({q:'Défense · '+planetRef(p), what:'Défense', why:`Chantier occupé jusqu'à ${formatTime(p.sq)}, puis ${props.ordre.map(l=>`${fmt(l.manque)} ${l.manque > 1 ? DEF[l.k].p : DEF[l.k].o}`).join(', ')}`, eta:p.sq, kind:'def', p:p.i});
        }
        else if(p.b.shipyard>=1 && p.sq<=Tm && !p.flou){
          const total = k=>P.reduce((a,q)=>a+(q.ships[k]||0),0) + (sim.away[k]||0);
          const pr = P.reduce((a,q)=>{ const r=production(q); return a+mse(r.m,r.c,r.d); },0);
          const cap = expoFind(total('pf')>0);
          const cargoTarget = Math.min(cap, pr*6), lcC = shipStats('lc').cargoEff, scC = shipStats('sc').cargoEff;
          const cargoNow = total('lc')*lcC + total('sc')*scC;
          const big = shipReqOk('lc',p) ? 'lc' : 'sc', unitC = big==='lc'?lcC:scC;
          const wants = [];
          if(estHub && shipReqOk('pr',p) && total('pr')<5) wants.push({k:'pr', n:5-total('pr'), why:'Sondes pour espionner les inactifs avant de les piller'});
          /* Les foreuses ne passent par le chantier que si le classement les met
             devant les mines : sinon elles prendraient la place d'un niveau de
             mine moins cher au gain. */
          /* Classement calculé une fois, et comparé par clé : deux appels à
             rankUpgrades rendent deux jeux d'objets neufs, donc l'égalité de
             référence qui gardait cette ligne n'était jamais vraie et aucune
             foreuse n'a jamais été proposée. */
          const rk = rankUpgrades(p), cw = rk[0] && rk[0].key==='crawl' ? rk[0] : null;
          if(cw) wants.unshift({k:'crawl', n:cw.n, garde:cw.garde, parE:cw.parE, why:cw.boost
            ? `Ton boosteur d'énergie s'arrête ${formatTime(cw.boost)} : elles se remboursent avant, en ${dur(cw.payback*3600)}, sur ${fmt(cw.eLibre)} d'énergie en trop. À sa fin, une carte te dira à combien baisser le réglage des foreuses`
            : `Meilleur amortissement de cette planète : ${dur(cw.payback*3600)}. ${fmt(cw.eLibre)} d'énergie sûre en trop, hors réserve des mines et hors satellites`});
          if(estHub && shipReqOk(big,p) && cargoNow < cargoTarget){ const miss = Math.ceil((cargoTarget-cargoNow)/unitC); wants.push({k:big, n:Math.max(1, Math.ceil(miss/4)), why:`Soute pour expéditions et pillages : ${fmt(cargoNow)} sur ${fmt(cargoTarget)} visés`}); }
          /* L'Éclaireur est donné pour exclusif à l'Explorateur par les pages
             Gameforge : le proposer à un Collectionneur envoyait vers un
             chantier qui ne l'affiche pas. */
          if(estHub && S.settings.cls==='explorer' && shipReqOk('pf',p) && total('pf')<1) wants.push({k:'pf', n:1, why:'Un éclaireur double les gains des expéditions (bonus communautaire, à vérifier en jeu)'});
          // Une colonie vide ne s'équipe que si l'empire manque de soute
          // (choix de Wilfried, ISS-695), et jamais au-delà de ce manque.
          if(needsOwnCargo(p, hubP) && shipReqOk(big,p)){
            const mien = (p.ships.lc||0)*lcC + (p.ships.sc||0)*scC;
            const r = production(p), besoin = (r.m + r.c + r.d) * transp.heuresProd;
            const manque = Math.min(besoin - mien, souteManque());
            if(manque > 0){
              const miss = Math.min(transp.lotMax, Math.ceil(manque/unitC));
              wants.unshift({k:big, n:miss, why:`Transporteurs à demeure : cette colonie rapatrie sans attendre une flotte venue d'ailleurs`});
            }
          }
          /* La défense passe par le même chantier et la même file que les
             vaisseaux, donc par les mêmes wants. Elle ne sort que du modèle
             actif de la planète (le sien, sinon celui des réglages) : une
             pièce que le modèle ne nomme pas ne reçoit jamais de carte, même
             si elle est déjà au sol. Les quantités sont l'écart au modèle,
             `computeDefenseGap`, le même calcul qu'Outils › Défense.
             Le plancher du profil passe devant tout le chantier ; une planète
             nue aussi, c'est le cas où le raid est gratuit. Au-dessus, la
             croissance vers le palier se fait avec ce que le chantier a de
             libre. Le chantier occupé bloque déjà la planète (`p.sq`), et son
             lot rejoint `p.defs` à la fin : la file est comptée.
             def valant null, la page Défense n'a jamais été lue : proposer
             reviendrait à doubler ce qui existe déjà. dailyMissions le réclame. */
          /* ENH-621 : remplir le silo de missiles d'interception, avant la
             croissance vers le palier (le plancher et la planète nue passent
             encore devant) : sans eux, une salve de missiles interplanétaires
             rase la défense sans rien perdre. */
          const im = !sansDefense(p) && shipReqOk('abm', p) ? interceptionsManquantes(p, Tm, {}) : null;
          if(im && im.manque > 0)
            wants.push({k:'abm', n:im.manque, why:`${fmt(im.abm)} missile${im.abm > 1 ? 's' : ''} d'interception pour ${fmt(im.places)} places au silo : chacun arrête un missile interplanétaire avant qu'il ne touche la défense.`});
          const props = defPropositions(p);
          if(props && props.ordre.length){
            const dureeMax = Math.max(1, num(S.settings.defDuree, 4)) * 3600;
            const attente = props.bloques.length ? ` En attente : ${props.bloques.map(defBloqueTexte).join(' · ')}.` : '';
            const nue = !p.def;
            const dw = props.ordre.map(l=>({k:l.k, n:l.manque,
              /* Une carte ne dépasse pas la durée de chantier réglée : le reste
                 sort sur la carte suivante. */
              nMax: Math.max(1, Math.floor(dureeMax / Math.max(1e-9, shipTime(l.k, 1, p)))),
              why:`${defPhrase(l, props.gap, props.phase, props.vise)}.`
                + (nue ? ' Aucune défense : le premier pilleur repart avec la moitié de ton stock sans rien perdre.' : '')
                + attente}));
            if(props.phase === 'plancher' || nue) wants.unshift(...dw); else wants.push(...dw);
          }
          const res = reserveOf(p,Tm).map((x,j)=>x+softRes(p)[j]);
          for(const w of wants){
            const enDef = !!(DEF[w.k] || MISSILES[w.k]);
            if(refused(cardKey(enDef ? 'def' : 'shipbuild', p.id, w.k))) continue;
            // ENH-467 : défense ou flotte que le profil dit « Non » : aucune carte.
            if(poidsCat(enDef ? 'def' : catActe({kind:'shipbuild', ships:{[w.k]:1}})) === 0) continue;
            const c = SHIP_COST[w.k], afford = Math.min(...c.map((x,j)=>x>0 ? Math.floor((p.st[j]-res[j])/x) : Infinity));
            const n = Math.min(w.n, afford, w.nMax || Infinity); if(n<1) continue;
            const cost = c.map(x=>x*n), d = shipTime(w.k,n,p), k=w.k;
            /* Un lot plus petit qu'une tournée de production ne vaut pas la
               connexion : personne ne revient toutes les vingt secondes pour un
               laser. Le reliquat reste au stock et sort en paquet la fois
               d'après. Un lot qui termine ce qui était visé passe quand même. */
            /* La défense, elle, se mesure au hangar (`lotDefMin`). */
            if(enDef ? n < lotDefMin(c, w.n, production(p).cap, lotDefensePart()) : (n < w.n && mse(...cost) < tournee(p))) continue;
            // La foreuse se compte à part, comme le fait la lecture du jeu :
            // production() et rankUpgrades() lisent p.crawlers, jamais la flotte.
            const estDef = enDef;
            /* ENH-439 : le lot qui termine le palier, sur une planète dont une
               ressource déborde, prend aussi les packs que defSurplus aurait
               proposés juste après. Seul, il faisait « 3 lasers lourds » avec
               1,5 M de métal au-dessus du hangar : un clic toutes les deux
               minutes pour ne rien vider. */
            let ships = {[k]:n}, cout = cost, duree = d, why = w.why;
            if(DEF[k] && props && props.vise.lignes.every(l=>l.k===k ? n>=l.manque : !(l.manque>0))){
              /* Le stock passé est celui d'après les dépenses de la session :
                 une centrale à 20 k de métal ne vide pas 1,5 M en trop, et
                 l'excédent qui reste se compte tel quel, sans `servies`. */
              const s = defSurplus(p, {st:p.st.map((x,j)=>x-cost[j]), res, enFile:{[k]:n}});
              if(s){
                ships = Object.assign({}, ships); for(const [x,m] of Object.entries(s.ships)) ships[x] = (ships[x]||0)+m;
                cout = [0,1,2].map(i=>Object.entries(ships).reduce((a,[x,m])=>a+DEF[x].c[i]*m, 0));
                duree = Object.entries(ships).reduce((a,[x,m])=>a+shipTime(x,m,p), 0);
                why = `${w.why} ${s.why}`;
              }
            }
            pay(p,cout); const fin = Tm+duree*1000; p.sq = fin; sim.ev.push({at:fin, fn:()=>addBuilt(p, ships)});
            souteEmpire += souteTransporteurs(ships);
            acts.push({q:(estDef?'Défense · ':'Chantier spatial · ')+planetRef(p), what:'Construire '+shipList(ships), why, cost:cout, dur:duree, end:fin, kind:estDef?'def':'shipbuild', ships, p:p.i, ...(k === 'crawl' ? {garde:w.garde, parE:w.parE} : {})});
            break;
          }
          if(p.sq<=Tm && props && !props.vise.lignes.some(l=>l.manque>0)) surplusApres.push(p);
        }
      }
      tryResearch('post');
      /* Le palier tenu, la défense ne sert plus qu'à ne pas perdre de
         production : une ressource au plafond, ou qui va l'atteindre, que rien
         de cette session ne dépense sur la planète — ni chantier, ni
         recherche, ni forme de vie — part en packs du modèle. En dernier, pour
         ne jamais passer devant ce qui fait grandir l'empire. */
      for(const p of surplusApres){
        if(p.sq>Tm || chantierBloque(p, Tm) || poidsCat('def') === 0) continue;
        const servies = [0,1,2].map(j=>acts.some(a=>a.p===p.i && a.kind!=='def' && a.kind!=='shipbuild' && a.cost && a.cost[j]>0));
        const s = defSurplus(p, {st:p.st, res:reserveOf(p,Tm).map((x,j)=>x+softRes(p)[j]), servies});
        if(!s) continue;
        const ships = s.ships, cost = [0,1,2].map(i=>Object.entries(ships).reduce((a,[k,n])=>a+DEF[k].c[i]*n, 0));
        const d = Object.entries(ships).reduce((a,[k,n])=>a+shipTime(k,n,p), 0), fin = Tm+d*1000;
        pay(p,cost); p.sq = fin; sim.ev.push({at:fin, fn:()=>addBuilt(p, ships)});
        acts.push({q:'Défense · '+planetRef(p), what:'Construire '+shipList(ships), why:s.why, cost, dur:d, end:fin, kind:'def', k:s.k, ships, p:p.i});
      }
      /* L'état d'une priorité ne se connaît qu'ici : son objectif peut naître
         dans `tryResearch`, et son chantier partir au milieu de la session.
         Trois sorts possibles, et le bloc les dit tels quels — une priorité qui
         ne fait rien doit le dire, c'est tout ce que `S.plan` n'a jamais su
         faire. */
      for(const e of prioEtat){
        if(e.etat != null) continue;
        const parti = acts.find(a => (e.bk && a.kind==='b' && a.k===e.bk && a.p===e.pi) || (e.tk && a.kind==='t' && a.k===e.tk) || (e.lk && a.kind==='lf' && a.id===e.lk && a.p===e.pi));
        const g = goals.find(x=>x.key===e.key);
        e.etat = (parti ? `Elle avance : ${parti.what} part maintenant.`
          : g ? (g.lf ? `Elle attend ${g.label}.` : `Elle épargne pour ${g.label}.`)
          : `Rien ne part pour elle à cette session.`) + (e.convoi ? ` ${e.convoi}` : '');
      }
      /* Les rapatriements de l'empire vont à la première posée qui épargne :
         la seconde moitié de la promesse de `destOf`, dite là où le joueur
         relit ses priorités. */
      const recoit = prioEtat.find(e => e.key && goals.some(g => g.key === e.key));
      // Laisser produire : une file vide attend la production de sa planète.
      if(P.length > 1 && !laisser) livreFiles();
      /* ENH-599 : une file de bâtiments restée vide reçoit un chantier
         d'attente, au lieu de « Choisis toi-même ». Wilfried : « ta file est
         vide, construis ça ». Le classement ne regardait que ses quelques
         candidats ; un autre chantier se payait souvent avec ce que rien
         n'attend (le métal d'une Astrophysique retenue par le cristal). Il
         ne retarde ni le chantier attendu ni les cibles de l'empire de plus
         de `retardMaxMin` (choix de Wilfried : 30 min). */
      chantiersDAttente(Tm);
      /* Le statut de chaque conseil en attente : finançable à quelle heure, et
         grâce à quoi — un convoi, ou la production. */
      for(const w of waits) if(w.cost && P[w.p]) w.fin = finance(P[w.p], w.cost);
      /* ISS-372 : ce que chaque planète peut donner maintenant, une fois payé
         ce que cette connexion lance et gardé ce qui suit. L'encart « Livrer
         depuis » de la page du jeu part de là, plus du stock brut qui vidait
         une planète au chantier prévu. */
      if(!sessions.length) for(const q of P){ const g = gardeSource(q, Tm); dispo[q.id] = q.st.map((x,j)=>Math.max(0, Math.floor(x - g[j]))); }
      sessions.push({T:Tm, acts, waits,
        prio:prioEtat.map(e=>({id:e.id, etat:e.etat, recoit:e === recoit, convoi:e.convoi})),
        goals:goals.map(g=>({key:g.key, label:g.label, deadline:g.deadline, res:g.res, rang:g.rang, p:g.p.i, cost:g.cost.slice()})),
        vague:[...miseVague].map(([q,v])=>({p:q.i, key:v.key, label:v.label, res:v.res.slice()}))});
    }
    const end = now + (o.heures || +S.day.horizon||24)*3600e3;
    advance(end);
    const endV = P.reduce((a,p)=>{ const r=production(p); return a+mse(r.m,r.c,r.d); },0);
    const ups = [];
    P.forEach((p,i)=>{ for(const k of Object.keys(B)){ const a=real.planets[i].b[k], b=p.b[k]; if(b>a) ups.push(`${B_SHORT[k]} ${a}→${b}${P.length>1?' ('+p.name+')':''}`); } });
    for(const k of Object.keys(T)){ const a=real.tech[k], b=sim.tech[k]; if(b>a) ups.push(`${T[k].n.replace('Technologie ','')} ${a}→${b}`); }
    /* Le profil décide de l'ordre des cartes d'une même connexion : à
       ressources égales, ce qu'il met en avant se lit d'abord. Aucune n'est
       retirée — une étape cachée serait une étape que le plan a pourtant
       payée, et ses chiffres ne tomberaient plus. */
    /* Un constat que la première connexion sert a trouvé sa réponse : la carte
       prend son niveau, et le constat ne se répète pas dans le bloc des
       conseils. Sans carte, il garde l'heure de la ligne d'attente qui lui
       répond — « ressources réunies vers 14 h 10 » vaut mieux qu'un rouge muet. */
    const s0 = sessions[0];
    if(s0) for(const c of cs){
      const i = P.findIndex(x => x.id === c.pid);
      const a = s0.acts.find(x => repondA(c, x, i));
      if(a){
        c.servi = true;
        if(rangNiveau(c.niveau) < rangNiveau(a.niveau)){ a.niveau = c.niveau; a.regle = c.regle; }
        continue;
      }
      /* ENH-335 : un chantier déjà lancé qui répond au constat — la centrale
         en construction pour l'énergie qui manque — le sert jusqu'à sa fin.
         Le constat reste vrai tant que le chantier tourne ; le reproposer
         faisait relancer ce qui est déjà dans la file. */
      const b = enCoursPour(c, busy, i);
      if(b){ c.enCours = {what:b.nom || b.what, end:b.end}; continue; }
      const w = chantierConseille(c, s0.waits, i);
      /* Laisser produire : une file vide n'appelle ni convoi ni choix du
         joueur, elle attend la production. Le constat le dit dans Conseils,
         sans action, au niveau d'une file vide sans solution. */
      if(laisseProduire() && c.repond && c.repond.remplit){
        if(w){ c.vars.attenteQuoi = w.what; if(isFinite(w.eta)) c.vars.attente = formatTime(now + w.eta*1000);
          c.chantier = {kind:w.kind, k:w.k, id:w.id, lvl:w.lvl, p:w.p, pid:P[w.p] && P[w.p].id, what:w.what, cost:w.cost, pour:w.heldBy || w.pourPrio || ''}; }
        const r = regle(c.regle), nv = r && r.parametres && NIVEAUX.includes(r.parametres.niveauSansSolution) ? r.parametres.niveauSansSolution : 'important';
        if(rangNiveau(nv) > rangNiveau(c.niveau)){ c.niveau = nv; c.abaisse = true; }
        c.why = `Aucune priorité posée : le copilote laisse produire, sans épargne ni convoi.${w ? ` Prochain chantier : ${w.what}${c.vars.attente ? ` vers ${c.vars.attente}` : ''}.` : ''}`;
        c.action = '';
        continue;
      }
      if(w){
        c.vars.attenteQuoi = w.what; if(isFinite(w.eta)) c.vars.attente = formatTime(now + w.eta*1000);
        c.chantier = {kind:w.kind, k:w.k, id:w.id, lvl:w.lvl, p:w.p, pid:P[w.p] && P[w.p].id, what:w.what, cost:w.cost, pour:w.heldBy || w.pourPrio || ''};
        /* ISS-166 : une file vide qu'aucun convoi ne remplit. Rien à lancer :
           le constat le dit, sans inviter à un clic impossible, et baisse
           d'un cran — le joueur doit le savoir, il ne peut rien y faire. */
        if(c.repond && c.repond.remplit){
          const r = regle(c.regle), nv = r && r.parametres && NIVEAUX.includes(r.parametres.niveauSansSolution) ? r.parametres.niveauSansSolution : 'important';
          const quand = c.vars.attente ? ` vers ${c.vars.attente}` : '';
          if(rangNiveau(nv) > rangNiveau(c.niveau)){ c.niveau = nv; c.abaisse = true; }
          c.why = w.heldBy ? `Rien de payable : la planète épargne pour ${w.heldBy}. ${w.what}${quand}.`
            : w.pourPrio ? `Rien de payable ici, et le reste de l'empire épargne pour ta priorité ${w.pourPrio}. ${w.what}${quand}.`
            : `Rien de payable, même avec le reste de l'empire : ${w.what}${quand}. Pas moyen de faire plus vite.`;
          c.action = '';
        }
      }
    }
    /* Le niveau se lit sur la carte, il ne la déplace pas : l'ordre des cartes
       d'une connexion dit déjà ce que le joueur a réglé — « recherche avant les
       bâtiments », « formes de vie avant tout » — et une file vide, critique sur
       presque toutes les cartes de bâtiment, renverserait ces deux réglages. */
    /* ISS-154 : sauf la livraison d'une priorité, qui passe devant tout. Le
       joueur a choisi la cible ; tant que ses ressources ne sont pas parties,
       les autres cartes de la planète puisent dans le même stock. */
    for(const x of sessions) x.acts.sort((a, b) => (b.livrePrio ? 1 : 0) - (a.livrePrio ? 1 : 0) || poidsCat(catActe(b)) - poidsCat(catActe(a)));
    return {now, sessions, busy, startV, endV, ups, alerts, constats:cs, dispo};
  } finally { S.tech = real.tech; S.planets = real.planets; }
}
/* La raison tient en une phrase : c'est elle que la carte montre, sous le quoi
   faire. Le reste — les chiffres, le détail du trajet, ce que le lien fait —
   attend toujours derrière le ⓘ. Chaque `why` commence donc par sa raison,
   et `whyLead` n'en garde que la première phrase, jamais plus d'une ligne. */
/** @returns {string} la première phrase d'un pourquoi, vide s'il n'y en a pas. */
export function whyLead(s){
  const t = String(s||'').trim(); if(!t) return '';
  const i = t.search(/(?:[.!?](?=\s)|\s·\s)/);
  let out = i > 0 ? t.slice(0, i+1).trim() : t;
  if(out.length > 120) out = out.slice(0, 119).replace(/\s+\S*$/, '') + '…';
  return out.replace(/[\s·]+$/, '');
}

/* ---------- projection des ressources ---------- */
/**
 * Les cargaisons qui se posent sur cette planète, arrivées depuis la dernière
 * lecture de son stock ou encore en vol. Une flotte hostile ne livre rien ; une
 * attaque ou une expédition, à l'aller, ne se pose pas chez moi. Un retour, lui,
 * rapporte ce qu'il porte — butin, trouvaille, débris.
 *
 * Les flottes arrivées viennent de `S.arrived` : le jeu ne les montre plus, mais
 * tant qu'aucune page n'a relu le stock, il ne les porte pas.
 * @returns {Array<{at:number, cargo:number[], mv:object}>} triées par heure
 */
export function livraisons(p){
  if(!p || !p.coords) return [];
  /* ISS-548 : le temps d'un dessin, une lecture par planète et par stock lu. */
  const d = dessinEnCours();
  if(d){
    const t = d.livraisons;
    const ok = t && t.moves === S.moves && t.arrived === S.arrived && t.envois === S.envois && t.planets === S.planets;
    const table = ok ? t.par : (d.livraisons = {moves:S.moves, arrived:S.arrived, envois:S.envois, planets:S.planets, par:new Map()}).par;
    const cle = p.coords + '|' + ((p.stock && p.stock.at) || 0);
    if(!table.has(cle)) table.set(cle, livraisonsLues(p));
    return table.get(cle);
  }
  return livraisonsLues(p);
}
function livraisonsLues(p){
  const depuis = (p.stock && p.stock.at) || 0, vus = new Set(), out = [];
  const lus = mouvements().concat((S.arrived || []).filter(m => m && Number.isFinite(+m.arrival)).map(m => ({
    mission: +m.mission, sens: m.ret ? 'retour' : 'aller', hostile: !!m.hostile, camp: m.camp || 'own',
    origine: {coords: m.origin || '', nom: m.originName || ''}, cible: {coords: m.dest || '', nom: m.destName || ''},
    arrivee: m.arrival * 1000, vaisseaux: m.ships || {}, cargaison: Array.isArray(m.cargo) ? m.cargo.map(x => +x || 0) : null,
    pose: m.ret ? m.origin : m.dest, m})));
  for(const v of lus){
    if(v.hostile || v.pose !== p.coords || !v.cargaison || !v.cargaison.some(x => x > 0)) continue;
    if(v.sens === 'aller' && ![3, 4, 5].includes(v.mission)) continue;
    if(v.arrivee <= depuis) continue;           // déjà dans le stock lu
    const k = `${v.mission}|${v.arrivee}|${v.sens}|${v.origine.coords}`;
    if(vus.has(k)) continue; vus.add(k);
    out.push({at: v.arrivee, cargo: v.cargaison, mv: v});
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Le stock qui avance de t0 à t1 : la production s'arrête au hangar, une
 * livraison non — elle peut le dépasser, et la production reste alors arrêtée
 * tant que le stock est au-dessus.
 * @param {number[]} st0 stock à t0
 * @param {object} pr production(p) : débits horaires et capacités
 * @param {Array<{at, cargo}>} evs livraisons entre t0 et t1, triées
 */
function stockAvance(st0, t0, t1, pr, evs){
  const st = st0.slice(), r = [pr.m, pr.c, pr.d];
  const accrue = (a, b) => { if(b <= a) return; const h = (b - a) / 36e5; for(let j = 0; j < 3; j++){
    if(r[j] > 0){ if(st[j] < pr.cap[j]) st[j] = Math.min(pr.cap[j], st[j] + r[j]*h); }
    else st[j] = Math.max(0, st[j] + r[j]*h); } };
  let cur = t0;
  for(const e of evs || []){ if(e.at > t1) break; if(e.at < t0) continue; accrue(cur, e.at); cur = e.at; e.cargo.forEach((x, j) => st[j] += x); }
  accrue(cur, t1);
  return st;
}

/**
 * Les ressources d'une planète à l'instant t : stock lu, production jusqu'à t
 * (arrêtée au hangar), cargaisons posées avant t (jamais plafonnées).
 * @returns {number[]} [m, c, d]
 */
export function projectResources(p, t){
  const at = (p.stock && p.stock.at) || Date.now(), st0 = [+p.stock.m || 0, +p.stock.c || 0, +p.stock.d || 0];
  const depart = Math.min(at, t);
  return stockAvance(st0, depart, Math.max(t, depart), production(p), livraisons(p));
}

/** Secondes pour que la seule production couvre `cost`, Infinity si le hangar l'en empêche. */
function tempsProd(st, cost, pr){
  const r = [pr.m, pr.c, pr.d]; let w = 0;
  for(let j = 0; j < 3; j++){
    const miss = cost[j] - st[j];
    if(miss <= 1e-6) continue;
    if(r[j] <= 0 || cost[j] > pr.cap[j]) return Infinity;   // la production s'arrête au hangar
    w = Math.max(w, miss / r[j] * 3600);
  }
  return w;
}

/**
 * Quand `cost` devient finançable, et grâce à quoi.
 *
 * Deux calculs : avec les convois, et sans. Le convoi n'est nommé que s'il
 * avance vraiment l'heure — une livraison de cristal ne « finance » pas une
 * mine qui n'attendait que du métal. Il est alors celui, parmi les convois
 * posés avant l'heure trouvée, qui apporte la ressource qui manquait encore.
 * @param {object} p planète (réelle ou simulée : `st`, `at` remplacent le stock lu)
 * @param {number[]} cost
 * @param {object} [o] {st, at, evs, horizon} pour la simulation
 * @returns {{statut:'maintenant'|'convoi'|'production'|'jamais', at:number, secs:number, convoi:object|null}}
 */
function whenAffordable(p, cost, o){
  o = o || {};
  const now = o.at != null ? o.at : Date.now(), horizon = now + (o.horizon || 24) * 3600e3, pr = production(p);
  const st0 = o.st ? o.st.slice() : projectResources(p, now);
  const evs = (o.evs || livraisons(p)).filter(e => e.at > now);
  const ok = st => cost.every((x, j) => st[j] + 1e-6 >= x);
  if(ok(st0)) return {statut:'maintenant', at:now, secs:0, convoi:null};
  const finProd = now + tempsProd(st0, cost, pr) * 1000;
  let st = st0, cur = now, at = Infinity;
  for(const e of evs.concat([{at: Infinity, cargo: [0,0,0], fin: true}])){
    const t = cur + tempsProd(st, cost, pr) * 1000;
    if(t <= e.at){ at = t; break; }
    if(e.fin) break;
    st = stockAvance(st, cur, e.at, pr, [e]); cur = e.at;
    if(ok(st)){ at = e.at; break; }
  }
  if(!(at <= horizon)) return {statut:'jamais', at:Infinity, secs:Infinity, convoi:null};
  const secs = Math.max(0, (at - now) / 1000);
  if(at < finProd - 60e3){
    const manque = cost.map((x, j) => x > st0[j]);
    const avant = evs.filter(e => e.at <= at);
    const convoi = avant.slice().reverse().find(e => e.cargo.some((x, j) => x > 0 && manque[j])) || avant[avant.length - 1] || null;
    return {statut:'convoi', at, secs, convoi};
  }
  return {statut:'production', at, secs, convoi:null};
}

/** « Finançable à 07:12 (convoi Tourtierion, 30 GT) » : le statut d'un conseil. */
export function statutFinancement(f){
  if(!f) return '';
  if(f.statut === 'maintenant') return 'Finançable maintenant';
  if(f.statut === 'jamais') return 'Non finançable sous 24 h';
  if(f.statut === 'convoi' && f.convoi){
    const v = f.convoi.mv || {}, de = (v.sens === 'retour' ? v.cible : v.origine) || {};
    const nom = de.nom || de.coords || 'en vol';
    return `Finançable à ${formatTime(f.at)} (convoi ${nom}, ${shipCourt(v.vaisseaux)})`;
  }
  return `Finançable à ${formatTime(f.at)} (production)`;
}
/**
 * Le joueur accepte-t-il des satellites solaires ici ?
 *
 * Ce n'est pas un calcul, c'est un choix. Un satellite ne se répare pas : il
 * part en débris au premier raid, il grossit le butin de l'attaquant, et
 * l'énergie retombe avec lui le jour où elle manque le plus. D'autres joueurs
 * les posent volontiers, surtout sur une planète chaude où ils rendent le
 * double. Le réglage de la planète prime donc sur celui du compte, et le compte
 * dit non par défaut.
 *
 * Les satellites DÉJÀ posés ne passent pas par là : `production` les compte
 * toujours, quel que soit le réglage. Refuser d'en proposer n'est pas refuser
 * de voir ceux qui tournent.
 * @param {object} p planète, réelle ou copie simulée
 * @returns {boolean}
 */
export function satsOk(p){ return p && p.satsOk != null ? !!p.satsOk : !!S.settings.sats; }
/* Ce qui identifie une carte d'un plan au suivant : son genre, sa planète, et
   ce qu'elle vise — une destination, un bâtiment, une case de forme de vie.
   L'identifiant de la planète, pas son rang : le rang change dès qu'on
   oublie une planète, et la simulation échange S.planets contre ses copies, qui
   n'en portent aucun — d'où l'identifiant passé par l'appelant. */
export function cardKey(kind, pid, quoi){ return `${kind}:${pid||''}:${quoi||''}`; }
export function refused(key){ return !!S.daily.no[key]; }
/* À 0 et 1 case libre, planetAlerts dit déjà le mur ; la règle parle avant. */
export function casesBasses(p){
  const l = casesLibres(p), seuil = regleParam('INST_FIELDS_LOW', 'seuil', 10);
  return l != null && l >= 2 && l < seuil ? l : null;
}
/* Le niveau sous lequel un surplus est résorbé : assez bas pour que le plafond
   ne revienne pas à la tournée suivante, assez haut pour ne pas vider le stock. */
/**
 * Le palier tenu, la défense ne monte plus que pour ne pas perdre de
 * production. Une ressource au plafond (règle RES_STORAGE_FULL) ou qui va
 * l'atteindre (RES_STORAGE_SOON) part en packs du modèle — la recette à son
 * ancre, au ratio du modèle, jamais une pièce qu'il ne nomme pas.
 *
 *   packs = min(ce qui ramène la ressource sous 90 % du hangar,
 *               ce que les autres ressources paient, réserves du plan déduites)
 *
 * Moins d'un pack payable : la pièce de la recette qui mange le plus la
 * ressource en trop (les lanceurs pour le métal), seule.
 * Lecture seule : la fonction propose, l'appelant décide.
 *
 * @param {object} p planète (réelle ou simulée)
 * @param {{st?:number[], res?:number[], servies?:boolean[], enFile?:object}} [o] le stock,
 *   les réserves du plan, et les ressources qu'un chantier ou une recherche de
 *   la session consomme déjà (celles-là ne déclenchent rien)
 * @returns {{k:string, ships:object, n:number, pack:boolean, j:number,
 *   plein:boolean, why:string}|null}
 */
export function defSurplus(p, o = {}){
  /* ENH-585 : le joueur n'en veut plus ici ; un hangar plein se règle autrement. */
  if(sansDefense(p)) return null;
  /* `enFile` : un lot que l'appelant vient de poser et que le sol ne compte pas encore (ENH-439). */
  const g = computeDefenseGap(p, o.enFile ? {enFile:o.enFile} : {});
  /* Sous le palier, c'est le manque qui parle, pas le surplus. */
  if(!g || g.lignes.some(l=>l.manque > 0)) return null;
  const r = defRatio(g.modele) || {};
  const recette = DEF_ORDER.filter(k=>!DEF[k].un && num(r[k], 0) > 0);
  if(!recette.length) return null;
  const pr = production(p), st = o.st || stockNow(p), res = o.res || [0,0,0], servies = o.servies || [];
  const rates = [pr.m, pr.c, pr.d];
  const seuil = regleParam('RES_STORAGE_FULL', 'seuil', .98);
  /* Active sur la planète : allumée dans les réglages, et pas coupée ici. */
  const actif = id => regleActive(id) && !(p.regOff || {})[id];
  const pleinOn = actif('RES_STORAGE_FULL'), bientotOn = actif('RES_STORAGE_SOON');
  const cands = [];
  for(let j = 0; j < 3; j++){
    const cap = pr.cap[j];
    if(!(cap > 0) || servies[j]) continue;
    const plein = pleinOn && st[j] >= cap * seuil;
    let bientot = false;
    if(!plein && bientotOn && rates[j] > 0){
      bientot = (cap - st[j]) / rates[j] * 3600 < horizonPlein(p, j);
    }
    const exces = st[j] - cap * regleParam('RES_STORAGE_FULL', 'vise', 0.9);
    if((plein || bientot) && exces > 0) cands.push({j, plein, exces, taux:st[j] / cap});
  }
  cands.sort((a, b)=>(b.plein - a.plein) || (b.taux - a.taux));
  const libre = j => [0,1,2].map(i=>Math.max(0, st[i] - (i === j ? 0 : res[i])));
  const paie = (c, L) => Math.min(...c.map((x, i)=>x > 0 ? Math.floor(L[i] / x) : Infinity));
  const nom = p.name || planetRef(p);
  const Res = j => NOM_RES[j][0].toUpperCase() + NOM_RES[j].slice(1);
  const recetteTxt = shipList(Object.fromEntries(recette.map(k=>[k, r[k]])));
  for(const c of cands){
    const j = c.j, L = libre(j), etat = c.plein ? 'au plafond' : 'bientôt au plafond';
    const cadre = `${g.nom}, palier ${fmt(g.palier)} tenu`;
    const packC = [0,1,2].map(i=>recette.reduce((a, k)=>a + r[k] * DEF[k].c[i], 0));
    if(packC[j] > 0 && recette.every(k=>shipReqOk(k, p)) && !refused(cardKey('def', p.id, 'pack'))){
      const n = Math.min(Math.ceil(c.exces / packC[j]), paie(packC, L));
      if(n >= 1){
        const ships = Object.fromEntries(recette.map(k=>[k, r[k] * n]));
        return {k:'pack', ships, n, pack:true, j, plein:c.plein,
          why:`${Res(j)} ${etat} sur ${nom} : ${fmt(n)} pack${n > 1 ? 's' : ''} du modèle pour ne pas perdre la production (${cadre} ; un pack = ${recetteTxt}).`};
      }
    }
    /* Pas un pack entier : la pièce qui mange le plus cette ressource dans la
       recette, et à égalité la plus pure — elle ne touche pas aux autres. */
    const part = k => DEF[k].c[j] / mse(...DEF[k].c);
    const pieces = recette.filter(k=>DEF[k].c[j] > 0 && shipReqOk(k, p) && !refused(cardKey('def', p.id, k)))
      .sort((a, b)=>(r[b] * DEF[b].c[j] - r[a] * DEF[a].c[j]) || (part(b) - part(a)));
    for(const k of pieces){
      const utile = Math.ceil(c.exces / DEF[k].c[j]), n = Math.min(utile, paie(DEF[k].c, L));
      if(n < 1 || n < lotDefMin(DEF[k].c, utile, pr.cap, lotDefensePart())) continue;
      return {k, ships:{[k]:n}, n, pack:false, j, plein:c.plein,
        why:`${Res(j)} ${etat} sur ${nom} : pas de quoi payer un pack du modèle, ${shipList({[k]:n})} pour ne pas perdre la production (${cadre}).`};
    }
  }
  return null;
}
