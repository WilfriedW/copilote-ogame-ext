/* ---------- les liens vers le jeu ----------
   Ce qui mène le joueur à la bonne page du jeu quand il clique : l'URL d'une
   page (`goUrl`), d'une action du plan (`actGo`), d'une mission (`missionGo`),
   d'un système (`galaxyUrl`, `coordLink`), le formulaire de flotte que le jeu
   remplit lui-même (`fleetUrl`), et la note qui dit ce qu'un lien ne peut pas
   faire (`goNote`). Aussi les indices que la page du jeu surligne
   (`planHints`, `prioHints`).

   Domaine de l'issue #49. La planète d'un lien sans planète est le centre
   (`centreOrHub`, src/economie/centre.js). */
import { S } from '../core/etat.js';
import { esc, planetRef } from '../core/format.js';
import { planetById } from '../core/planetes.js';
import { labPlanet, centreOrHub } from '../economie/centre.js';
import { B, T } from '../core/formules.js';
import { parseC } from '../flotte/vaisseaux.js';
import { prios, priosLf } from '../plan/priorites.js';
import { priosLune, luneUrl, lunePage } from '../lunes/lunes.js';
/* Le copilote n'ouvre que des pages du jeu : il ne clique sur rien et ne
   lance rien à ta place. Un lien, pas un robot. Seule exception, voulue par
   le joueur : les ressources d'un transport, que le jeu ne lit pas dans un
   lien, sont posées dans leurs champs par la page (ENH-145). */
export const GO_KIND = {t:'research', ship:'shipyard', shipbuild:'shipyard', sats:'shipyard', def:'defenses',
  transfer:'fleetdispatch', fleet:'fleetdispatch', expo:'fleetdispatch', raid:'galaxy'};
export const GO_MISSION = {lfb:'lfbuildings', lfr:'lfresearch', artefacts:'lfresearch',
  discovery:'galaxy', raid:'galaxy', inactive:'galaxy', 'raid-go':'galaxy', 'colo-taken':'galaxy',
  expomax:'research', expocargo:'shipyard', fleetslots:'movement', 'colo-fly':'movement', 'colo-eval':'overview', night:'fleetdispatch'};
/* Les bâtiments se répartissent sur deux pages ; les hangars sont côté Ressources.
   ISS-631 : silo, terraformeur, dépôt et dock sont côté Installations. */
export const GO_FACILITIES = new Set(['robot','shipyard','lab','nanite','silo','terra','depot','dock']);

/** URL d'une page du jeu sur une planète, ou null tant que le serveur est inconnu. */
export function goUrl(comp, pi){
  if(!S.host || !comp) return null;
  const gid = (S.planets[pi] || {}).gid;
  return `https://${S.host}/game/index.php?page=ingame&component=${comp}${gid ? `&cp=${gid}` : ''}`;
}
/**
 * ENH-430 : la page Empire du jeu, sur une planète. Le jeu l'ouvre hors du
 * cadre habituel (`page=standalone`), comme son propre menu le fait.
 * @param {number} pi rang dans S.planets
 * @returns {string|null}
 */
export function empireUrl(pi){
  if(!S.host) return null;
  const gid = (S.planets[pi] || {}).gid;
  return `https://${S.host}/game/index.php?page=standalone&component=empire${gid ? `&cp=${gid}` : ''}`;
}
/** URL où se fait une action du plan, ou null. */
export const SHIP_ID = Object.fromEntries(Object.entries(OG_SHIPS).map(([id,k])=>[k,id]));
/* Le jeu remplit lui-même son formulaire de flotte quand on arrive par un lien
   qui porte les paramètres — c'est ce que fait sa propre page Galaxie quand on
   clique l'icône d'attaque. L'extension n'écrit donc rien dans la page : elle
   ouvre un lien, le jeu fait le reste. Sans destination ni mission, rien à
   préparer, on retombe sur la page nue. */
/* Les ressources, elles, le jeu les ignore dans un lien (vérifié en jeu le
   2026-11-28) : c'est la page, une fois ouverte, qui les pose dans ses champs
   (ENH-145, content.js). Le lien les lui transmet sous un nom à nous, que le
   jeu laisse passer sans le lire. */
/** Paramètre `cpcharge=métal-cristal-deutérium`, ou '' quand il n'y a rien à porter. */
export function chargeParam(res){
  const v = (res || []).slice(0, 3).map(x => Math.max(0, Math.floor(+x || 0)));
  return v.some(x => x > 0) ? 'cpcharge=' + [0, 1, 2].map(j => v[j] || 0).join('-') : '';
}
/**
 * ENH-761 : le chantier qu'une livraison vient payer, sous le même nom que le bouton
 * « Livrer » de la page du jeu (ENH-207) : la page Flotte, une fois ouverte, le
 * pose dans les priorités. Le convoi d'une file vide partait sans, et pendant
 * le vol plus rien ne disait pourquoi les ressources étaient parties.
 * @param {{kind:string, k?:string, id?:number, lvl:number, p:number}} [x] `p` : la planète qui reçoit
 * @returns {string} `cpprio=gid-case-niveau`, ou '' quand le jeu ne saurait pas le nommer
 */
function prioParam(x){
  if(!x) return '';
  const gid = (S.planets[x.p] || {}).gid, tuile = x.kind === 'b' ? BUILD_ID[x.k] : x.kind === 't' ? TECH_ID[x.k] : x.kind === 'lf' ? x.id : null;
  return /^\d+$/.test(String(gid)) && /^\d+$/.test(String(tuile)) && Number.isInteger(x.lvl) && x.lvl >= 1 ? `cpprio=${gid}-${tuile}-${x.lvl}` : '';
}
export function fleetUrl(a){
  const c = a && a.dest ? parseC(a.dest) : null;
  if(!S.host || !c || !a.mission) return null;
  // ENH-400 : une flotte qui part d'une lune nomme la lune (`gid` du transport)
  const gid = a.gid || (S.planets[a.p] || {}).gid;
  const q = ['page=ingame', 'component=fleetdispatch'];
  if(gid) q.push('cp='+gid);
  /* La lune visée (ENH-636) : mêmes coordonnées que sa planète, `type=3`. */
  q.push('galaxy='+c[0], 'system='+c[1], 'position='+c[2], 'type='+(a.destLune ? 3 : 1), 'mission='+a.mission);
  for(const [k,n] of Object.entries(a.ships||{})) if(n>0 && SHIP_ID[k]) q.push('am'+SHIP_ID[k]+'='+n);
  const charge = chargeParam(a.res);
  if(charge) q.push(charge);
  const prio = charge && prioParam(a.paie);
  if(prio) q.push(prio);
  /* ISS-164 : arrivé par un lien qui porte déjà la mission Expédition, le jeu
     affiche une durée dans son menu mais en garde 0 en mémoire, et refuse
     l'envoi. `cpexpo` demande à la page de lui faire relire ce menu, réglé
     sur la durée visée quand le plan en a une (0 : garder l'affichée). */
  if(+a.mission === 15) q.push('cpexpo=' + Math.max(0, Math.round(+a.heures || 0)));
  /* ISS-505 suite : la vitesse d'une mise à l'abri, que la page choisit dans
     sa barre (content.js poseVitesse). Seules les cartes qui la nomment. */
  if(+a.vitesse > 0) q.push('cpvitesse=' + Math.round(+a.vitesse));
  return `https://${S.host}/game/index.php?${q.join('&')}`;
}
export function actGo(a){
  if(!a) return null;
  const prep = fleetUrl(a); if(prep) return prep;
  if(a.kind === 'b') return goUrl(GO_FACILITIES.has(a.k) ? 'facilities' : 'supplies', a.p);
  if(a.kind === 'lf') return goUrl(lfQueue(a.id) === 'lfresearch' ? 'lfresearch' : 'lfbuildings', a.p);
  // une recherche se lance depuis la planète qui porte le laboratoire
  const pi = a.kind === 't' ? S.planets.indexOf(labPlanet()) : a.p;
  return goUrl(GO_KIND[a.kind], pi);
}
/** URL où se fait une mission du jour, ou null. */
export function missionGo(m){
  if(!m) return null;
  /* Une carte qui sait où elle mène (la lune, ENH-223) : son adresse est
     construite par le panneau, jamais lue dans la page. */
  if(typeof m.url === 'string' && m.url.startsWith(`https://${S.host}/game/`)) return m.url;
  const tag = (m.tags || [])[0];
  const prep = fleetUrl(m); if(prep) return prep;
  const url = goUrl(GO_MISSION[m.id], tag ? S.planets.findIndex(p=>planetRef(p) === tag) : centreOrHub());
  /* La page Galaxie accepte les mêmes paramètres que la page de flotte. Une
     carte qui nomme des coordonnées peut donc y mener directement, au lieu de
     déposer le joueur sur son propre système et de le laisser naviguer. Sans
     coordonnées, rien n'est ajouté : on n'invente pas une destination. */
  const c = m.coords ? parseC(m.coords) : null;
  return url && c && GO_MISSION[m.id] === 'galaxy' ? `${url}&galaxy=${c[0]}&system=${c[1]}` : url;
}
/** URL de la page Galaxie ouverte sur un système, ou null. */
export function galaxyUrl(coords){
  const c = parseC(coords), url = goUrl('galaxy', centreOrHub());
  return url && c ? `${url}&galaxy=${c[0]}&system=${c[1]}` : null;
}
/* Une carte qui nomme plusieurs systèmes n'en ouvrait qu'un : le clic sur le
   corps mène au premier, et les autres coordonnées n'étaient que du texte à
   retaper. Chacune porte donc son propre lien. Serveur inconnu : la
   coordonnée reste du texte, échappé comme avant. */
export function coordLink(coords){
  const url = galaxyUrl(coords);
  return url ? `<span class="go" data-go="${esc(url)}" title="Ouvrir la galaxie ${esc(coords)}">${esc(coords)}</span>` : esc(coords);
}
/** Attribut de lien pour une carte, vide quand on ne sait pas où l'envoyer. */
export function goAttr(url){ return url ? ` data-go="${esc(url)}"` : ''; }
/* OGame n'accepte de paramètres d'URL que sur la page de flotte — c'est ce dont
   sa propre page Galaxie a besoin. Il n'existe aucun équivalent pour « monte
   Métal 21 » : le lien d'un bâtiment, d'une recherche, d'une case de forme de
   vie ou d'un chantier ouvre la bonne page, et s'arrête là. Le dire est la
   seule chose à faire ; se taire laisse attendre un formulaire rempli qui ne
   viendra jamais.

   Et il ouvre la bonne planète seulement quand l'URL porte `cp=`. Une planète
   que le jeu ne nous a pas encore nommée n'a pas d'identifiant à y mettre : le
   lien tombe alors sur celle que le jeu avait en tête. Promettre « la bonne
   planète » dans ce cas enverrait construire ailleurs un joueur qui en a
   plusieurs — le mensonge exact que cette note est censée supprimer. */
/**
 * Why a card's link cannot carry the action itself, when it cannot.
 * @param {object} a planned action
 * @returns {string} the note, empty when the game fills its own form or when
 *   there is no link at all
 */
export function goNote(a){
  const url = a && !fleetUrl(a) && commandeUrl(a);
  if(!url) return '';
  /* La 3e écriture permise (ENH-228) : la page pose la quantité. Dire le
     contraire ferait retaper un nombre déjà là. */
  if(/[?&]cpnombre=/.test(url)) return 'Le lien ouvre la case sur la bonne planète et pose la quantité dans le champ Nombre : construire reste ton clic.';
  return /[?&]cp=/.test(url)
    ? 'Le lien ouvre la page sur la bonne planète : OGame ne permet pas de pré-remplir cette action.'
    : 'Le lien ouvre la page : OGame ne permet pas de pré-remplir cette action, ni de choisir la planète tant que le jeu ne l\'a pas nommée.';
}
/* Identifiants de tuile du jeu, dans l'autre sens : le plan raisonne en clés
   (« metal »), la page du jeu en numéros (« 1 »). */
export const BUILD_ID = Object.fromEntries(Object.entries(OG_BUILD).map(([id,k])=>[k,id]));
/** L'identifiant de tuile d'une installation de lune. */
export const LUNE_ID = Object.fromEntries(Object.entries(OG_LUNE).map(([id,k])=>[k,id]));
export const TECH_ID = Object.fromEntries(Object.entries(OG_TECH).map(([id,k])=>[k,id]));

/**
 * Traduit les actions du plan en indices à surligner dans la page du jeu.
 * Rangés par planète du jeu, puis par identifiant de tuile, la valeur étant
 * le niveau visé — la page du jeu décide comment l'écrire. Une action sans
 * tuile — une expédition, un rapatriement — n'en produit aucun, et une
 * planète que le jeu ne nous a pas encore nommée non plus : surligner au
 * hasard serait pire que ne rien surligner.
 * @param {object[]} acts actions de la session en cours
 * @returns {object} { [planetId]: { [technologyId]: niveau visé } }
 */
export function planHints(acts){
  const out = {};
  const put = (p, tech, lvl)=>{
    const gid = p && p.gid;
    if(!gid || !tech || !lvl) return;
    (out[gid] = out[gid] || {})[tech] = lvl;
  };
  for(const a of acts || []){
    const p = S.planets[a.p];
    if(a.kind === 'b') put(p, BUILD_ID[a.k], a.lvl);
    else if(a.kind === 't') put(p, TECH_ID[a.k], a.lvl);
    else if(a.kind === 'lf') put(p, a.id, a.lvl);
  }
  return out;
}
/* Les cases qui se comptent, rangées par clé du moteur. OG_SHIPS ignore la
   foreuse et le satellite, que le moteur ne range pas parmi les coques : on
   les ajoute ici plutôt que de changer une table que d'autres lisent. */
const CASE_ID = {...SHIP_ID, ...Object.fromEntries(Object.entries({...OG_DEF, ...OG_MISSILES}).map(([id,k])=>[k,id])), crawl:'217', sat:'212'};
/**
 * ENH-214 : ce que les cartes de chantier demandent de construire, rangé comme
 * `planHints` mais avec une quantité et non un niveau : { [planète du jeu]:
 * { [case]: nombre à commander } }. Un canal à part, parce qu'un nombre à
 * commander n'est pas un niveau visé : les mêler ferait lire « +2 lanceurs »
 * comme « monter au niveau 2 ».
 * Deux cartes sur la même case dans une session : la case dit la première,
 * celle que le joueur a sous les yeux dans Maintenant.
 * @param {object[]} acts actions de la session en cours
 * @returns {object} { [planetId]: { [technologyId]: quantité } }
 */
export function chantierHints(acts){
  const out = {};
  const put = (p, k, n)=>{
    const gid = p && p.gid, id = CASE_ID[k];
    if(!/^\d+$/.test(String(gid || '')) || !id || !(n > 0)) return;
    const l = out[gid] = out[gid] || {};
    if(!(id in l)) l[id] = n;
  };
  for(const a of acts || []){
    const p = S.planets[a.p];
    if(a.kind === 'def' || a.kind === 'shipbuild') for(const [k,n] of Object.entries(a.ships || {})) put(p, k, n);
    else if(a.kind === 'sats') put(p, 'sat', a.n);
    // la seule coque que porte une carte `ship` : le vaisseau de colonisation
    else if(a.kind === 'ship') put(p, 'col', 1);
  }
  return out;
}
/**
 * L'adresse d'une carte de chantier qui sait combien construire (ENH-228) :
 * la page Défense ou Chantier spatial, la case ouverte par le jeu
 * (`openTech`), et la quantité sous un nom à nous (`cpnombre`) que la page
 * pose dans le champ Nombre. Une seule sorte : le champ n'en reçoit qu'une.
 * Un bâtiment (ou une forme de vie) porte sa case et son niveau visé
 * (`cpvise`), que la page entoure (ENH-236). Sinon, l'adresse ordinaire de
 * la carte.
 * @returns {string|null}
 */
export function commandeUrl(a){
  const url = actGo(a);
  const tuile = a && (a.kind === 'b' ? BUILD_ID[a.k] : a.kind === 'lf' ? a.id : null);
  if(url && tuile && /^\d+$/.test(String(tuile)) && Number.isInteger(a.lvl) && a.lvl >= 1) return `${url}&openTech=${tuile}&cpvise=${a.lvl}`;
  // les satellites portent leur nombre à part, comme dans chantierHints
  const l = a && a.kind === 'sats' ? (a.n >= 1 ? [['sat', a.n]] : [])
    : Object.entries((a && a.ships) || {}).filter(([k, n]) => CASE_ID[k] && n >= 1);
  if(!url || !a || !['def', 'shipbuild', 'sats'].includes(a.kind) || l.length !== 1) return url;
  const base = `${url}&openTech=${CASE_ID[l[0][0]]}&cpnombre=${Math.floor(l[0][1])}`;
  /* ISS-650 : une foreuse dit à la page ce que la planète garde d'énergie et
     ce qu'elle consomme ; sans eux, la page ne la remplit pas. */
  if(l[0][0] === 'crawl' && Number.isFinite(a.garde) && a.parE > 0) return `${base}&cpgarde=${Math.max(0, Math.ceil(a.garde))}&cpe=${Math.ceil(a.parE)}`;
  return base;
}
/**
 * La page du jeu où tourne un chantier « En cours », sa case ouverte quand on
 * la connaît. Pas de niveau visé : il n'y a rien à lancer, seulement à voir.
 * @param {object} b une ligne de `plan.busy`
 * @returns {string|null} null pour une flotte, ou tant que le serveur est inconnu
 */
export function enCoursUrl(b){
  if(!b) return null;
  const file = String(b.q || '').split(' · ')[0], id = +b.tuile || 0;
  let url = null, tuile = id;
  if(b.kind === 'b'){ url = actGo(b); tuile = BUILD_ID[b.k]; }
  else if(b.kind === 't'){ url = actGo(b); tuile = TECH_ID[b.k]; }
  else if(b.kind === 'lf'){ url = goUrl(b.queue === 'lfresearch' ? 'lfresearch' : 'lfbuildings', b.p); tuile = b.id; }
  else if(b.kind === 'sats'){ url = goUrl('shipyard', b.p); tuile = CASE_ID.sat; }
  else if(file === 'Chantier spatial') url = goUrl(OG_DEF[id] || OG_MISSILES[id] ? 'defenses' : 'shipyard', b.p);
  else if(file === 'Recherche') url = rechercheUrl();
  else if(file === 'Bâtiment') url = goUrl('supplies', b.p);
  return url && +tuile > 0 ? `${url}&openTech=${+tuile}` : url;
}
/* Demande de Wilfried (2026-12-01) : une carte d'Alertes ouvre la page où se
   fait ce qu'elle dit, et plus la Vue d'ensemble. Une règle qui ne dit pas à
   quoi elle répond prend la page de sa table, sinon celle de son domaine. */
const CONSEIL_DOMAINE = {ressources:'supplies', installations:'facilities', recherche:'research', formes_de_vie:'lfbuildings'};
const CONSEIL_REGLE = {RES_MINES_THROTTLED:'resourcesettings', FDV_DISCOVERY_REMINDER:'galaxy'};
/* La case et le niveau visé, que la page entoure (ENH-236) : des entiers, ou rien. */
function avecCase(url, tuile, lvl){
  return url && /^\d+$/.test(String(tuile || '')) && Number.isInteger(lvl) && lvl >= 1 ? `${url}&openTech=${tuile}&cpvise=${lvl}` : url;
}
/* Une recherche se lance depuis la planète qui porte le laboratoire. */
const rechercheUrl = (k, lvl) => avecCase(goUrl('research', S.planets.indexOf(labPlanet())), TECH_ID[k], lvl);
/**
 * L'adresse d'une carte d'Alertes : la page du jeu où se fait ce qu'elle dit,
 * sur sa planète, la case entourée quand la carte la connaît. D'abord le
 * chantier que le plan attend pour elle, puis ce à quoi sa règle répond,
 * puis la page de sa règle ou de son domaine ; la Vue d'ensemble à défaut.
 * @param {object} l une ligne de conseilLignes
 * @returns {string|null} null tant que le serveur ou la planète est inconnu
 */
export function conseilUrl(l){
  if(!l) return null;
  const v = l.vars || {};
  // un conseil de lune mène à la lune (ENH-184)
  if(typeof v.go === 'string' && v.go) return v.go;
  const p = planetById(l.pid), pi = p ? S.planets.indexOf(p) : -1;
  const ch = l.chantier;
  if(ch && ch.kind === 't' && T[ch.k]) return rechercheUrl(ch.k, ch.lvl);
  if(ch){ const u = commandeUrl(ch); if(u) return u; }
  if(pi < 0) return null;
  const r = l.repond || {}, kinds = r.kinds || [];
  if(kinds.includes('t')) return r.tk ? rechercheUrl(r.tk, (S.tech[r.tk] || 0) + 1) : rechercheUrl();
  if(kinds.includes('lf')){
    const id = (r.ids || [])[0];
    if(id != null) return avecCase(goUrl(lfQueue(id) === 'lfresearch' ? 'lfresearch' : 'lfbuildings', pi), id, (+((p.lf || {})[id] || {}).lvl || 0) + 1);
    return goUrl(r.lfq === 'lfresearch' ? 'lfresearch' : 'lfbuildings', pi);
  }
  const k = kinds.includes('b') && (r.ks || [])[0];
  if(k && B[k]){
    const vise = Number.isInteger(v.vise) ? v.vise : (p.b[k] || 0) + 1;
    return avecCase(goUrl(GO_FACILITIES.has(k) ? 'facilities' : 'supplies', pi), BUILD_ID[k], vise);
  }
  // ENH-356 : un lot de satellites, le champ Nombre pré-rempli
  if(kinds.includes('sats') && !kinds.includes('b') && v.n >= 1) return commandeUrl({kind:'sats', n:v.n, p:pi});
  if(kinds.includes('ship')) return goUrl('shipyard', pi);
  if(l.regle === 'INST_NANITES_OVER_ROBOTS') return avecCase(goUrl('facilities', pi), BUILD_ID.nanite, v.nanite);
  if(l.regle === 'FDV_OVER_CAP' && l.valeur != null) return goUrl(lfQueue(l.valeur) === 'lfresearch' ? 'lfresearch' : 'lfbuildings', pi);
  if(l.regle === 'RES_ENERGY_OPTION_SKIPPED' && l.valeur === 'sats') return goUrl('shipyard', pi);
  if(l.domaine === 'recherche') return rechercheUrl();
  return goUrl(CONSEIL_REGLE[l.regle] || CONSEIL_DOMAINE[l.domaine] || 'overview', pi);
}
/**
 * L'adresse d'une ligne de Tes priorités (demande de Wilfried, 2026-12-01) :
 * la page de sa case, sur sa planète (la lune pour une priorité de lune, le
 * labo pour une recherche), la case entourée au niveau visé.
 * @param {string} kind 'b', 't', 'lf' ou 'lune'
 * @param {string} pid la planète, sans objet pour une recherche
 * @param {string|number} k la clé du bâtiment, de la recherche ou de la case
 * @param {number} lvl le niveau visé
 * @returns {string|null}
 */
export function prioUrl(kind, pid, k, lvl){
  if(kind === 't') return T[k] ? rechercheUrl(k, lvl) : null;
  const p = planetById(pid), pi = p ? S.planets.indexOf(p) : -1;
  if(pi < 0) return null;
  if(kind === 'lune') return avecCase(luneUrl(p, lunePage(k)), LUNE_ID[k], lvl);
  if(kind === 'lf') return avecCase(goUrl(lfQueue(k) === 'lfresearch' ? 'lfresearch' : 'lfbuildings', pi), k, lvl);
  if(kind === 'b' && B[k]) return avecCase(goUrl(GO_FACILITIES.has(k) ? 'facilities' : 'supplies', pi), BUILD_ID[k], lvl);
  return null;
}
/**
 * Ce que le joueur a posé, rangé comme `planHints` : { [planète du jeu]: { [tuile]: niveau visé } }.
 * Ce canal existe à côté de `hints` et ne s'y réduit pas : `hints` vient des
 * actions de la session en cours, or une priorité qui épargne sans être encore
 * payable tombe dans les attentes, pas dans les actions — la pastille
 * disparaîtrait et le joueur ne verrait rien de ce qu'il a déclaré. Fusionner
 * les deux ferait de nouveau dépendre la déclaration du plan.
 * Une recherche se montre sur la planète du labo, où l'épargne se fait ; sa
 * priorité porte déjà ce pid (voir prios()).
 * @returns {object} { [planetId]: { [tuileId]: niveau visé } }
 */
export function prioHints(){
  const out = {};
  const put = (pid, tuile, lvl) => {
    const p = planetById(pid);
    // même garde que tourData : sert de clé d'objet, « __proto__ » n'est jamais une planète du jeu
    // le saut est voulu : une clé sans tuile du jeu ne doit jamais publier un identifiant bancal
    if(!p || !tuile || !/^\d+$/.test(String(p.gid || ''))) return;
    const l = out[p.gid] = out[p.gid] || {};
    // la première posée gagne : c'est celle que le plan sert, la pastille doit montrer la même
    if(!(tuile in l)) l[tuile] = lvl;
  };
  for(const e of prios()) put(e.pid, e.kind === 'b' ? BUILD_ID[e.k] : TECH_ID[e.k], e.lvl);
  for(const e of priosLf()) put(e.pid, e.k, e.lvl);
  /* ENH-184 : une priorité de lune se montre sur la tuile de la lune, que le
     jeu range sous l'identifiant de la lune et non de sa planète. */
  for(const e of priosLune()){
    const p = planetById(e.pid), gid = p && p.lune && p.lune.gid, tuile = LUNE_ID[e.k];
    if(!/^\d+$/.test(String(gid || '')) || !tuile) continue;
    const l = out[gid] = out[gid] || {};
    if(!(tuile in l)) l[tuile] = e.lvl;
  }
  return out;
}
