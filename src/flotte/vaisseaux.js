/* ---------- les vaisseaux ----------
   Ce qu'est un vaisseau (`SHIPS`), ce qu'il emporte et ce qu'il consomme
   (`shipStats`, `souteUtile`), le temps et le carburant d'un vol (`distance`,
   `flight`), les noms à l'écran (`shipList`, `shipCourt`), et les flottes
   en vol relevées sur la page du jeu (`mouvements`, `flotteEnVol`).

   Module de domaine (issue #49). Les coûts du chantier (`SHIP_COST`,
   `SHIP_REQ`) sont dans coques.js ; la défense y recopie ses noms et ses
   prix à son chargement. Ce module emprunte encore à app.js les facteurs du serveur
   et quelques formats : ce cycle-là est toléré tant qu'app.js existe, et rien
   n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { dessinEnCours } from '../core/tenue.js';
import { fmtLigne } from '../core/format.js';
import { API, fleetSpeed, fuelFactor, hyperCargoPct } from '../core/serveur.js';
import { sortisDepuisSol } from './file-chantier.js';
import { bonusVaisseau } from '../formes-de-vie/bonus.js';
import { REGLES } from '../regles/fichier.js';

export const SHIPS = {
  sc:  {n:'Petit transporteur', cargo:5000, speed:5000, drive:'combustion', fuel:10, transporter:true, bou:10},
  lc:  {n:'Grand transporteur', cargo:25000, speed:7500, drive:'combustion', fuel:50, transporter:true, bou:25},
  pf:  {n:'Éclaireur', cargo:10000, speed:12000, drive:'hyperdrive', fuel:300, bou:100},
  lf:  {n:'Chasseur léger', cargo:50, speed:12500, drive:'combustion', fuel:20, bou:10},
  hf:  {n:'Chasseur lourd', cargo:100, speed:10000, drive:'impulse', fuel:75, bou:25},
  cr:  {n:'Croiseur', cargo:800, speed:15000, drive:'impulse', fuel:300, bou:50},
  bs:  {n:'Vaisseau de bataille', cargo:1500, speed:10000, drive:'hyperdrive', fuel:500, bou:200},
  bc:  {n:'Traqueur', cargo:750, speed:10000, drive:'hyperdrive', fuel:250, bou:400},
  bb:  {n:'Bombardier', cargo:500, speed:4000, drive:'impulse', fuel:700, bou:500},
  ds:  {n:'Destructeur', cargo:2000, speed:5000, drive:'hyperdrive', fuel:1000, bou:500},
  rp:  {n:'Faucheur', cargo:10000, speed:7000, drive:'hyperdrive', fuel:1100, bou:700},
  rec: {n:'Recycleur', cargo:20000, speed:2000, drive:'combustion', fuel:300, bou:10},
  col: {n:'Vaisseau de colonisation', cargo:7500, speed:2500, drive:'impulse', fuel:1000, bou:100},
  pr:  {n:'Sonde d\'espionnage', cargo:0, speed:100000000, drive:'combustion', fuel:1, bou:0.01},
};
const DRIVE_BONUS = {combustion:.1, impulse:.2, hyperdrive:.3};
/* L'identifiant du jeu d'un vaisseau, sous lequel la page des bonus de forme
   de vie le range. OG_SHIPS vient d'ids.js, script classique chargé avant. */
let ID_JEU_VAISSEAUX = null;
const idJeuVaisseau = k => (ID_JEU_VAISSEAUX || (ID_JEU_VAISSEAUX = typeof OG_SHIPS === 'undefined' ? {}
  : Object.fromEntries(Object.entries(OG_SHIPS).map(([id, c]) => [c, id]))))[k];

/* ---------- fleet formulas ---------- */
export function parseC(s){ const m=String(s).trim().match(/^(\d+)\s*:\s*(\d+)\s*:\s*(\d+)$/); return m ? m.slice(1).map(Number) : null; }
export function distance(a,b){
  if(a[0]!==b[0]) return 20000*Math.abs(a[0]-b[0]);
  if(a[1]!==b[1]){ let d = Math.abs(a[1]-b[1]); const sv = API && API.server; if(sv && sv.donutSystem) d = Math.min(d, sv.systems - d); return 2700 + 95*d; }
  if(a[2]!==b[2]) return 1000 + 5*Math.abs(a[2]-b[2]);
  return 5;
}
/**
 * Ce qu'une flotte peut vraiment emporter : le carburant voyage dans la soute,
 * donc il en sort. Sans ça le copilote annonce un butin, une mise à l'abri ou
 * un kit de colonie que la flotte ne peut pas charger.
 * @param {number} cargo soute brute
 * @param {number} fuel plein du trajet, aller-retour compris quand il y en a un
 * @returns {number}
 */
export const souteUtile = (cargo, fuel) => Math.max(0, cargo - fuel);
/** Effective drive, speed and fuel of a ship given current research. */
export function shipStats(k){
  const sh = Object.assign({}, SHIPS[k]), t=S.tech;
  if(k==='sc' && t.impulse>=5){ sh.speed=10000; sh.drive='impulse'; sh.fuel=20; }
  if(k==='bb' && t.hyperdrive>=8){ sh.speed=5000; sh.drive='hyperdrive'; sh.fuel=1000; }
  if(k==='rec'){ if(t.hyperdrive>=15){ sh.speed=6000; sh.drive='hyperdrive'; sh.fuel=900; } else if(t.impulse>=17){ sh.speed=4000; sh.drive='impulse'; sh.fuel=600; } }
  /* ENH-611 : les bonus de forme de vie s'ajoutent aux autres pourcentages,
     comme le jeu les additionne ; ils valent zéro tant que leur page n'a pas
     été lue. */
  const lf = bonusVaisseau(idJeuVaisseau(k));
  sh.speedEff = sh.speed*(1 + t[sh.drive]*DRIVE_BONUS[sh.drive] + ((sh.transporter && S.settings.cls==='collector') ? 1 : 0) + lf.v);
  sh.cargoEff = Math.floor(sh.cargo*(1 + hyperCargoPct()/100*t.hyper + ((sh.transporter && S.settings.cls==='collector' && S.settings.colCargo) ? .25 : 0) + lf.f));
  sh.fuel = sh.fuel*(1 + lf.c);
  return sh;
}
export function flight(from, to, ships, pct){
  const a=parseC(from), b=parseC(to); if(!a||!b) return null;
  const list = Object.entries(ships).filter(([,n])=>n>0).map(([k,n])=>({...shipStats(k),k,n}));
  if(!list.length) return null;
  const D = distance(a,b), V = Math.min(...list.map(s=>s.speedEff)), fs=fleetSpeed();
  const secs = (10 + 35000/(pct/10)*Math.sqrt(10*D/V))/fs;
  let cons = 0;
  for(const s of list){ const spd = 35000/(secs*fs - 10)*Math.sqrt(D*10/s.speedEff); cons += s.n*s.fuel*D/35000*Math.pow(spd/10+1,2); }
  const fuel = Math.round(cons * fuelFactor())+1;
  return {D, V, secs:Math.round(secs), fuel, cargo:souteUtile(list.reduce((x,s)=>x+s.n*s.cargoEff,0), fuel), slowest:SHIPS[list.find(s=>s.speedEff===V).k].n};
}

/* Les réglages de vitesse du formulaire Flotte, du plus rapide au plus lent :
   ceux que tout joueur peut choisir, quelle que soit sa classe. */
export const VITESSES = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
/**
 * Un vol à chaque vitesse du jeu (ENH-240, étendu à toute la flotte).
 *
 * Une carte annonçait une heure à une seule vitesse ; le joueur qui veut voir
 * arriver ou rentrer sa flotte à une heure donnée ralentit le vol, et il lui
 * faut l'heure que donne chaque réglage, avec le deutérium qu'il économise.
 * @param {string} de coordonnées de départ
 * @param {string} dest coordonnées visées
 * @param {object} ships la flotte
 * @param {{depart?:number, retour?:boolean, tenue?:number}} [o] `depart` en
 *   millisecondes (maintenant par défaut) ; `retour` pour une mission qui
 *   revient (Transporter, Attaquer, Expédition) ; `tenue` en heures sur place
 * @returns {Array<{pct:number, aller:number, total:number, fuel:number, arrivee:number, retour:number|null}>}
 *   durées en secondes, heures en millisecondes ; `fuel` couvre l'aller, et le
 *   retour quand il y en a un
 */
export function volsSelonVitesse(de, dest, ships, o){
  o = o || {};
  const depart = o.depart || Date.now(), tenue = (+o.tenue || 0)*3600, out = [];
  for(const pct of VITESSES){
    const fl = flight(de, dest, ships || {}, pct); if(!fl) continue;
    const total = o.retour ? 2*fl.secs + tenue : fl.secs;
    out.push({pct, aller:fl.secs, total, fuel:Math.round(fl.fuel*(o.retour ? 2 : 1)),
      arrivee:depart + fl.secs*1000, retour:o.retour ? depart + total*1000 : null});
  }
  return out;
}

export const SHIP_PLURAL = {crawl:'foreuses', sc:'petits transporteurs', lc:'grands transporteurs', pf:'éclaireurs', lf:'chasseurs légers', hf:'chasseurs lourds', cr:'croiseurs', bs:'vaisseaux de bataille', bc:'traqueurs', bb:'bombardiers', ds:'destructeurs', rp:'faucheurs', rec:'recycleurs', col:'vaisseaux de colonisation', pr:"sondes d'espionnage"};
/* DEF complète ces deux tables avec les noms de la défense. */
export const SHIP_ONE = {crawl:'foreuse'};
export function shipList(ships){ return Object.entries(ships||{}).filter(([,n])=>n>0).map(([k,n])=>`${n} ${n>1 ? SHIP_PLURAL[k] : SHIPS[k] ? SHIPS[k].n.toLowerCase() : SHIP_ONE[k] || SHIP_PLURAL[k]}`).join(', '); }

/* ---------- flottes en mouvement ---------- */
/* Les flottes qui volent, miennes et hostiles, telles que le jeu les a déjà
   affichées au joueur (encart des événements, page Mouvements de flotte). Le
   copilote n'en demande aucune au serveur : ce qu'il n'a pas vu, il ne le sait
   pas — et le plan le dit plutôt que de l'inventer.

   Deux usages :
   - la projection des ressources : une construction que le convoi de 7 h 12
     rendra finançable s'annonce « Finançable à 07:12 (convoi …) » au lieu d'un
     « dans 9 h » qui ne regardait que la production ;
   - le plan de sécurité : sur une attaque entrante, et chaque soir à l'heure
     de mise à l'abri choisie. Le plan liste, il ne lance rien : « Préparer »
     ouvre le formulaire de flotte du jeu, l'envoi reste le clic du joueur. */

/* Le nom court qu'emploient les joueurs francophones. « 30 GT » se lit d'un
   coup d'œil dans un tableau ; « 30 grands transporteurs » non. */
export const SHIP_COURT = {sc:'PT', lc:'GT', lf:'CLE', hf:'CLO', cr:'CR', bs:'VB', bc:'TRA', bb:'BMD', ds:'DST', rip:'EDLM', rp:'FAU', pf:'ECL', rec:'REC', col:'VC', pr:'SE', sat:'SAT', crawl:'FOR'};
/** « 30 GT, 2 SE » : la flotte, en abrégé. */
export function shipCourt(ships){ return Object.entries(ships||{}).filter(([,n])=>n>0).map(([k,n])=>`${fmtLigne(n)} ${SHIP_COURT[k] || k}`).join(', ') || '—'; }
/** « 1 237 500 / 0 / 0 » : le format du tableau, en entier, sans arrondi. */
export const mcd = c => (c || [0,0,0]).map(x=>fmtLigne(Math.max(0, x||0))).join(' / ');

/** Ma planète à ces coordonnées, ou null. Les coordonnées ne désignent pas
    une planète de façon sûre (ADR 0001) : elles ne servent ici qu'à relier un
    mouvement que le jeu décrit par ses coordonnées, et rien n'est enregistré. */
export function planeteEn(coords){ return coords ? S.planets.find(p => p.coords === coords) || null : null; }

/**
 * Les mouvements, normalisés : un objet par trajet, aller ou retour, avec où
 * il se pose. Le retour d'un aller est rattaché quand le jeu l'affiche.
 * @returns {Array<{id, mission, sens, hostile, camp, origine, cible, arrivee, retour, vaisseaux, cargaison, pose, m}>}
 */
/* Un envoi préparé puis vu partir (src/flotte/envois.js), pas encore lu en
   vol, compte comme un vol (ISS-161). Lu ici dans l'état plutôt qu'importé :
   envois.js a besoin de `flight`, et l'import inverse ferait un cycle. Le
   relevé retire l'envoi dès que le vrai vol est lu. */
function envoisEnVol(){
  return (Array.isArray(S.envois) ? S.envois : []).filter(e => e && e.parti && Number.isFinite(+e.arrivee) && Array.isArray(e.charge))
    .map(e => ({mission:+e.mission, ret:false, arrival:e.arrivee / 1000, origin:e.de, dest:e.dest, camp:'own', hostile:false,
      ships:Object.assign({}, e.ships), cargo:e.charge.slice(), suppose:true}));
}
export function mouvements(){
  /* Le temps d'un dessin, une seule lecture tant que vols, envois et planètes
     sont les mêmes (ISS-548). La liste se rend telle quelle : ses lecteurs
     filtrent, aucun ne la modifie. */
  const d = dessinEnCours();
  if(d){
    const m = d.mouvements;
    if(m && m.moves === S.moves && m.envois === S.envois && m.planets === S.planets) return m.out;
    const out = mouvementsLus();
    d.mouvements = {moves:S.moves, envois:S.envois, planets:S.planets, out};
    return out;
  }
  return mouvementsLus();
}
function mouvementsLus(){
  const out = (S.moves || []).concat(envoisEnVol()).filter(m => m && Number.isFinite(+m.arrival)).map(m => ({
    id: m.id || null, mission: +m.mission, sens: m.ret ? 'retour' : 'aller',
    hostile: !!m.hostile, camp: m.camp || (m.hostile ? 'hostile' : 'own'),
    /* `lune` : le jeu a dessiné une lune à ce bout (ENH-400) ; mêmes
       coordonnées que la planète, autre stock, autres vaisseaux. */
    origine: {coords: m.origin || '', nom: m.originName || (planeteEn(m.origin)||{}).name || '', lune: !!m.originLune},
    cible: {coords: m.dest || '', nom: m.destName || (planeteEn(m.dest)||{}).name || '', lune: !!m.destLune},
    arrivee: m.arrival * 1000, retour: null,
    vaisseaux: m.ships || {}, cargaison: Array.isArray(m.cargo) ? m.cargo.map(x => +x || 0) : null,
    /* Où la flotte se pose : la cible à l'aller, l'origine au retour. */
    pose: m.ret ? m.origin : m.dest, m}));
  for(const a of out) if(a.sens === 'aller'){
    const r = out.find(x => x.sens === 'retour' && x.mission === a.mission && x.origine.coords === a.origine.coords && x.cible.coords === a.cible.coords && x.arrivee > a.arrivee);
    if(r) a.retour = r.arrivee;
  }
  return out.sort((a, b) => a.arrivee - b.arrivee);
}

/**
 * Les flottes à moi qui se sont posées sur cette planète depuis la dernière
 * lecture de ses vaisseaux. Le jeu ne les montre plus en vol, et le relevé de
 * la planète, plus ancien, ne les porte pas encore : sans elles, une flotte
 * disparaissait des comptes à son arrivée et ne revenait qu'à la page
 * suivante ouverte sur cette planète. Chaque relecture rebattait alors toutes
 * les cartes de flotte (ISS-203).
 * Un retour se pose à son départ, un Stationner à sa cible ; un autre aller
 * repart, et son retour est compté à son tour.
 * @returns {object} les vaisseaux posés, type par type
 */
export function posesDepuisReleve(p, now){ return posesSur(p, now, false); }
/* `lune` : les poses sur la lune de la planète, depuis le relevé de la lune. */
function posesSur(p, now, lune){
  now = now || Date.now();
  const out = {}, vus = new Set(), depuis = ((lune ? p && p.lune : p) || {}).shipsAt || 0;
  /* Une copie de planète (la journée simulée) porte déjà sa flotte complète :
     seule une planète de l'état a un relevé à compléter. */
  if(!p || !p.coords || !S.planets.includes(p) || (lune && !p.lune)) return out;
  const vols = (S.moves || []).concat(envoisEnVol(), Array.isArray(S.arrived) ? S.arrived : []);
  for(const m of vols){
    if(!m || m.hostile || (m.camp && m.camp !== 'own') || !m.ships) continue;
    const at = +m.arrival * 1000;
    if(!Number.isFinite(at) || at > now || at <= depuis) continue;
    /* ISS-581 : une liste complète des vols, relue après la dernière fois où
       on l'a vu et avant son heure, ne le montrait plus : rappelé, ou retour
       décalé. Il ne s'est pas posé à cette heure-là. */
    if(m.lu && S.listeVue && m.lu < S.listeVue && S.listeVue < at) continue;
    if((m.ret ? m.origin : (+m.mission === 4 ? m.dest : null)) !== p.coords) continue;
    /* Lot 0 de la lune (ENH-636) : la lune a les coordonnées de sa planète.
       Un retour ou un Stationner vers la lune s'y pose, pas sur la planète. */
    if(!!(m.ret ? m.originLune : m.destLune) !== lune) continue;
    const cle = [m.mission, m.arrival, !!m.ret, m.origin, m.dest].join('|');
    if(vus.has(cle)) continue; vus.add(cle);
    for(const [k, n] of Object.entries(m.ships)) if(SHIPS[k] && +n > 0) out[k] = (out[k] || 0) + +n;
  }
  return out;
}
/**
 * La flotte posée sur la lune d'une planète : le dernier relevé de la lune,
 * plus ce qui s'y est posé depuis. Vide sans lune.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {object} vaisseaux par clé
 */
export function flotteLune(p, now){
  if(!p || !p.lune) return {};
  const o = Object.assign({}, p.lune.ships || {});
  for(const [k, n] of Object.entries(posesSur(p, now, true))) o[k] = (o[k] || 0) + n;
  return o;
}
/**
 * La flotte au sol d'une planète : son dernier relevé, plus ce qui s'y est
 * posé depuis. C'est elle que lisent les cartes, pas `p.ships` seul.
 */
export function flotteAuSol(p, now){
  const o = Object.assign({}, (p && p.ships) || {});
  for(const [k, n] of Object.entries(posesDepuisReleve(p, now))) o[k] = (o[k] || 0) + n;
  /* Ce que le chantier a sorti depuis la lecture, compté sur sa file (ISS-246). */
  for(const [k, n] of Object.entries(sortisDepuisSol(p, 'ships', now) || {})) o[k] = (o[k] || 0) + n;
  return o;
}
/* Ce qu'un retour rapporte n'est sûr que lu après l'événement qui l'a rempli :
   avant, le jeu montre la soute du départ. Ces missions-là en ramènent. */
const RETOUR_A_BUTIN = {1:'pillage', 2:'pillage', 8:'recyclage', 9:'pillage', 15:'expédition'};
/* Une flotte hostile ne change le stock qu'en combattant : un espion ne prend rien. */
const HOSTILE_COMBAT = [1, 2, 9];
/**
 * Ce qui s'est posé sur le stock de cette planète depuis sa dernière lecture
 * (ENH-412) : chaque arrivée, avec sa cargaison quand elle est sûre, `null`
 * quand elle ne l'est pas (combat, soute au contenu inconnu).
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {Array<{at:number, quoi:string, cargo:number[]|null}>} triés par heure
 */
function arriveesDepuisStock(p, now){
  now = now || Date.now();
  const out = [], vus = new Set(), depuis = (p && p.stock && p.stock.at) || 0;
  if(!p || !p.coords) return out;
  const vols = (S.moves || []).concat(Array.isArray(S.arrived) ? S.arrived : []);
  for(const m of vols){
    if(!m) continue;
    const at = +m.arrival * 1000, mission = +m.mission;
    if(!Number.isFinite(at) || at > now || at <= depuis) continue;
    const cle = [mission, m.arrival, !!m.ret, m.origin, m.dest, m.camp || ''].join('|');
    if(vus.has(cle)) continue; vus.add(cle);
    if(m.hostile || m.camp === 'hostile'){
      if(!m.ret && m.dest === p.coords && !m.destLune && HOSTILE_COMBAT.includes(mission)) out.push({at, quoi:'attaque', cargo:null});
      continue;
    }
    /* Un retour se pose à son départ, un transport ou un stationnement à sa
       cible ; une lune a son propre stock. */
    const ici = m.ret ? m.origin === p.coords && !m.originLune
      : [3, 4].includes(mission) && m.dest === p.coords && !m.destLune;
    if(!ici) continue;
    const lue = Array.isArray(m.cargo) && m.detailConnu !== false;
    const cargo = lue ? m.cargo.slice(0, 3).map(x => +x || 0) : null;
    if(!m.ret || !RETOUR_A_BUTIN[mission]) out.push({at, quoi:'livraison', cargo});
    else out.push({at, quoi:RETOUR_A_BUTIN[mission], cargo: lue && butinLu(m, vols) ? cargo : null});
  }
  return out.sort((a, b) => a.at - b.at);
}
/**
 * Ce qui a touché le stock de cette planète depuis sa dernière lecture et que
 * l'extrapolation ne sait pas suivre (ENH-412). Le stock se recalcule par la
 * production, et une cargaison lue s'y pose (`cargaisonsPosees`) ; seuls un
 * combat ou une soute dont le contenu est inconnu rendent le chiffre faux.
 * C'est ce fait, et non l'âge du relevé, qui demande de relire la planète.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {Array<{at:number, quoi:string}>} triés par heure
 */
export function arriveesInconnues(p, now){
  return arriveesDepuisStock(p, now).filter(a => !a.cargo).map(({at, quoi}) => ({at, quoi}));
}
/**
 * Les cargaisons sûres posées sur cette planète depuis la lecture de son
 * stock : le stock lu ne les porte pas encore, et sans elles une livraison
 * arrivée disparaissait des comptes jusqu'à la relecture (ENH-412). Une copie
 * de planète (la journée simulée) a déjà son stock projeté : rien pour elle.
 * @param {object} p planète de l'état
 * @param {number} [now] ms
 * @returns {number[]} [m, c, d]
 */
export function cargaisonsPosees(p, now){
  const t = [0, 0, 0];
  if(!p || !S.planets.includes(p)) return t;
  for(const a of arriveesDepuisStock(p, now)) if(a.cargo) a.cargo.forEach((x, j) => { t[j] += x; });
  return t;
}
/* Le butin d'un retour est lu quand la ligne a été relue après l'arrivée de
   l'aller (le combat, la collecte), ou quand le journal d'expédition l'a
   tranché. Une soute non vide le prouve aussi : au départ, ces flottes
   partent vides ou presque. */
function butinLu(m, vols){
  const at = +m.arrival * 1000;
  if(+m.mission === 15 && (S.expoLog || []).some(e => e && e.retour && e.retour.at === at && e.retour.final && e.retour.cargo)) return true;
  const aller = vols.find(x => x && !x.ret && +x.mission === +m.mission && x.origin === m.origin && x.dest === m.dest && +x.arrival < +m.arrival);
  if(aller && (+m.volsAt || +m.lu) >= +aller.arrival * 1000) return true;
  return m.cargo.some(x => +x > 0);
}
/** Les vaisseaux à quai qui peuvent voler (satellites et foreuses restent au sol). */
export function aQuai(p, now){ return Object.fromEntries(Object.entries(flotteAuSol(p, now)).filter(([k, n]) => SHIPS[k] && n > 0)); }
/**
 * Fleet slots [used, max] from the last sync, or null.
 * Le chiffre lu date de la dernière page de flotte ouverte ; une mission
 * lancée depuis occupe un emplacement que ce chiffre ignore. Le copilote la
 * connaît — c'est son minuteur —, alors il la compte. La prochaine lecture la
 * contient à son tour : le dédoublonnage se fait sur l'heure.
 */
export function fleetSlots(){
  if(!(S.slots && S.slots.fleet && S.syncAt && Date.now()-(S.slots.at||S.syncAt) < 3*3600e3)) return null;
  const [pris, max] = S.slots.fleet, lu = S.slots.at || S.syncAt, now = Date.now();
  const lancees = depuis => lanceesNonLues(depuis, now);
  let n = pris + lancees(lu);
  /* Le compteur ne se relit que sur la page Flotte, alors qu'une flotte qui
     rentre libère sa place sans qu'il le dise : lu plein, il restait plein des
     heures, et plus aucune expédition n'était proposée. La liste des vols,
     relue sur bien plus de pages, borne ce chiffre quand elle est plus
     récente : chaque flotte à moi y a au moins une rangée (l'aller et le retour
     en font deux), donc compter les rangées ne sous-estime jamais. */
  const vue = +S.listeVue || 0;
  if(vue > lu && now - vue < 3*3600e3){
    /* Le jeu peint une découverte en « neutre » : elle prend pourtant un
       emplacement. Un vol neutre compte quand il part d'une de mes planètes ;
       celui d'un autre joueur, non. */
    const miennes = new Set((S.planets||[]).map(p => p && p.coords).filter(Boolean));
    const rangs = (S.moves||[]).filter(m => m && !m.hostile && m.arrival*1000 > now
      && (m.camp === 'own' || (m.camp === 'neutral' && miennes.has(m.origin)))).length;
    n = Math.min(n, rangs + lancees(vue));
    /* ISS-481 : la liste borne aussi par en dessous. Le compteur ne monte qu'à
       la page Flotte ; des découvertes envoyées depuis la Galaxie le laissaient
       à 4/15 pendant que le jeu refusait la seizième flotte. Chaque flotte que
       la liste montre prend un emplacement. */
    n = Math.max(n, flottesListees(now).length + lancees(vue));
  }
  return [Math.min(max, n), max];
}
/* Les vols à moi qui tiennent encore un emplacement, un par flotte : son
   retour, ou l'aller d'une flotte qui ne revient pas (Stationner,
   Coloniser). Une expédition s'étale sur trois rangées, un transport sur
   deux : compter les rangées comptait deux fois la même flotte. Rend, pour
   chacune, l'heure où sa place se libère. */
function flottesListees(now){ return rangeesDeFlotte(now).map(m => m.arrival*1000); }
function rangeesDeFlotte(now){
  const miennes = new Set((S.planets||[]).map(p => p && p.coords).filter(Boolean));
  const vols = (S.moves||[]).filter(m => m && !m.hostile && m.arrival*1000 > now
    && (m.camp === 'own' || (m.camp === 'neutral' && miennes.has(m.origin))));
  const cle = m => `${m.origin}>${m.dest}>${+m.mission}`, avecRetour = new Set(vols.filter(m => m.ret).map(cle));
  return vols.filter(m => m.ret || !avecRetour.has(cle(m)));
}
/**
 * ISS-633 : les flottes lancées d'un clic sur « Lancé » qu'une lecture faite à `depuis`
 * ne contient pas encore. Le clic vient APRÈS l'envoi dans le jeu, et la page
 * rechargée par l'envoi a souvent déjà relu la liste des vols : le minuteur,
 * plus récent que la lecture, comptait alors une seconde fois une flotte
 * listée (17/17 affiché pour 16 flottes en vol). Une flotte listée avant le
 * clic, partie de la même planète pour la même mission et qui se libère à
 * l'heure prévue par le minuteur (à `flotte.lanceEcartMin` près), est la
 * sienne : chaque flotte listée n'en couvre qu'un.
 * @param {number} depuis ms, heure de la lecture
 * @param {number} now ms
 * @param {string[]} [genres] `k` des minuteurs comptés
 * @returns {Object[]} les minuteurs
 */
export function minuteursNonLus(depuis, now, genres = ['fleet', 'expo']){
  const ts = (S.timers||[]).filter(t => t && t.kind==='x' && genres.includes(t.k) && t.manual && !t.done && t.end > now && t.at > depuis);
  if(!ts.length) return ts;
  const r = REGLES.flotte && typeof REGLES.flotte === 'object' ? REGLES.flotte : {};
  const ecart = (Number.isFinite(+r.lanceEcartMin) && +r.lanceEcartMin >= 0 ? +r.lanceEcartMin : 30) * 60e3;
  const listees = rangeesDeFlotte(now).filter(m => +m.lu && +m.lu <= depuis);
  const out = [];
  for(const t of ts){
    const p = (S.planets||[]).find(x => x && x.id === t.pid);
    const memeMission = m => t.k === 'expo' ? +m.mission === 15 : t.mission ? +m.mission === +t.mission : +m.mission !== 15;
    const i = p ? listees.findIndex(m => m.origin === p.coords && m.lu < t.at && memeMission(m) && Math.abs(m.arrival*1000 - t.end) <= ecart) : -1;
    if(i < 0) out.push(t); else listees.splice(i, 1);
  }
  return out;
}
/** Combien de minuteurs `minuteursNonLus` laisse compter. */
export function lanceesNonLues(depuis, now, genres){ return minuteursNonLus(depuis, now, genres).length; }
/**
 * ISS-481 : tous les emplacements de flotte pris ? Un envoi proposé alors
 * serait refusé par le jeu (« Nombre maximal de flottes atteint ») : la carte
 * attend, et revient d'elle-même quand le compte redescend.
 * @param {number} [now]
 * @returns {{pris:number, max:number, libre:number}|null} null quand une
 *   flotte peut partir ou que le compteur est inconnu ; `libre` : l'heure du
 *   premier retour connu, 0 sans retour connu
 */
export function emplacementsPleins(now){
  now = now || Date.now();
  const fs = fleetSlots();
  if(!fs || fs[0] < fs[1]) return null;
  const fins = flottesListees(now)
    .concat((S.timers||[]).filter(t => t.kind==='x' && (t.k==='fleet' || t.k==='expo') && t.manual && !t.done && t.end > now).map(t => t.end));
  return {pris: fs[0], max: fs[1], libre: fins.length ? Math.min(...fins) : 0};
}
/**
 * Une carte (mission du jour, acte du plan) envoie-t-elle une flotte ? Elle
 * prend alors un emplacement : une destination et une mission, ou une
 * découverte, qui part de la Galaxie.
 * @param {Object} x
 * @returns {boolean}
 */
export function prendUnEmplacement(x){
  return !!x && (!!(x.dest && x.mission) || x.id === 'discovery');
}

/* Une carte de flotte dit d'envoyer des vaisseaux quelque part. Quand le
   joueur l'a fait dans le jeu, le mouvement est là, dans les mouvements de
   flotte : le lui faire confirmer d'un clic, c'est lui demander de répéter ce
   que le copilote voit déjà. Même règle que la sonde d'espionnage posée par
   applyGame.
   Transporter et Stationner se valent ici : tous deux livrent la soute là où
   elle manque, et le joueur qui prend l'un pour l'autre a fait le geste.
   L'expédition est hors du compte : rien ne distingue une mise à l'abri d'une
   expédition ordinaire — même mission, même position 16 — et la confondre
   éteindrait la carte du soir tous les jours sans que rien ne soit à l'abri. */
export function flotteEnVol(m){
  if(!m.dest || !m.mission || m.mission === 15) return false;
  const vaut = (a, b) => a === b || ((a === 3 || a === 4) && (b === 3 || b === 4));
  /* Les mouvements de flotte du jeu portent aussi ceux des autres : un
     transport d'allié vers chez soi éteindrait une carte que personne n'a
     honorée. Un geste du joueur part d'une de ses planètes. */
  /* Depuis que chaque planète a sa carte, deux lots peuvent viser la même
     destination : sans regarder d'où part le mouvement, un seul envoi éteignait
     les cartes des voisines, et leur stock passait la nuit au sol. */
  const de = S.planets[m.p];
  /* Une mise à l'abri, elle, n'est faite que par une flotte encore en l'air
     au coucher, partie dans la mission demandée : le convoi de journée qui
     va vers la même planète se pose avant la nuit, et l'éteignait. */
  const ok = m.abri ? v => v.mission === m.mission && !(+m.couche && v.arrival * 1000 <= +m.couche) : v => vaut(v.mission, m.mission);
  /* Une lune et sa planète ont les mêmes coordonnées : le garage planète →
     lune ressemblait au rapatriement lune → planète, et l'éteignait. Une
     carte qui part de la lune ne s'éteint que sur un départ de la lune. */
  const bouts = m.depuisLune ? v => !!v.originLune && !v.destLune : () => true;
  return (S.moves || []).some(v => !v.ret && v.dest === m.dest && ok(v) && bouts(v)
    && (de && de.coords ? v.origin === de.coords : S.planets.some(p => p.coords === v.origin)));
}
