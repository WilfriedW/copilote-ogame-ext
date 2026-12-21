/* ---------- ce qui se fait maintenant (ENH-279) ----------
   Un chiffre sur un onglet, une pastille de météo ou une ligne d'Empire veut
   dire « il y a quelque chose à faire ». Ce qui n'a aucune action possible
   reste affiché pour information, mais ne compte nulle part : trois cartes
   « Rien à faire » comptées faisaient lire trois choses à faire.

   Un seul calcul pour les onglets, la météo et Empire : s'ils comptaient
   chacun à leur façon, le panneau se contredirait d'un endroit à l'autre. */
import { S } from '../core/etat.js';
import { planetById } from '../core/planetes.js';
import { stockNow } from '../economie/production.js';
import { NIVEAUX, SEV_NIVEAU, NIVEAU_SEV, rangNiveau, regle, ignKey, constatsVus } from '../regles/moteur.js';
import { surplusListe, SURPLUS_REGLES } from './surplus.js';
import { luneEnCarte } from './missions.js';
import { poidsCat } from './profil.js';
import { declasse } from './declasse.js';
import { emplacementsPleins } from '../flotte/vaisseaux.js';
import { fileBatimentsTourne, caseDeVieMonteLu, nanitesMontentLu, rechercheDeVieTourneLu } from './journee.js';

/* Les lignes du bloc des conseils vivent ici depuis ENH-279 : la vue les
   dessine, mais le compte de ce qui se fait les lit aussi, et la vue lit ce
   compte. */
/**
 * Les lignes du bloc : les constats que le plan ne sert pas et que le joueur
 * n'a pas ignorés, puis les alertes qui ne sont pas des règles (bridage,
 * emplacements). Un constat servi n'y est pas : la carte du plan est sa
 * réponse, et le bloc n'est pas une seconde liste des mêmes choses.
 */
export function conseilLignes(plan){
  /* Les débordements ont leur carte, Ressources en trop, qui dit la perte et
     les solutions : les répéter ici ferait deux listes des mêmes choses. */
  /* Un constat de lune porté par une carte de Maintenant n'est pas redit ici. */
  const cs = constatsVus(plan.constats || []).filter(c => !c.servi && !SURPLUS_REGLES.includes(c.regle) && !luneEnCarte(c) && c.regle !== 'LUNE_QUAI');
  const autres = (plan.alerts || []).filter(a => !a.regle).map(a => ({
    niveau:SEV_NIVEAU[a.sev] || 'conseil', sev:a.sev, what:a.what, why:a.why, pid:a.pid, domaine:'', cat:'', rang:Infinity}));
  const pi = new Map((S.planets || []).map((p, i) => [p.id, i]));
  /* ENH-447 : une ligne qui retarderait une cible passe derrière toutes les
     autres, quel que soit son niveau. */
  return cs.map(c => declasse(Object.assign({sev:NIVEAU_SEV[c.niveau]}, c), plan)).concat(autres)
    .sort((a, b) => (a.retarde ? 1 : 0) - (b.retarde ? 1 : 0) || rangNiveau(a.niveau) - rangNiveau(b.niveau) || poidsCat(b.cat) - poidsCat(a.cat)
      || a.rang - b.rang || (pi.get(a.pid) || 0) - (pi.get(b.pid) || 0));
}
/** Les niveaux qui comptent : un Conseil ne se compte jamais. */
export function niveauCompte(niveau){ return niveau === 'critique' || niveau === 'important'; }

/**
 * Le prix d'une ligne d'Alertes est-il couvert par le stock qui la paierait ?
 * Un chantier de lune se paie sur la lune : le stock de la planète dirait
 * « payable » pour un chantier que la lune ne peut pas lancer.
 * @param {Object} l une ligne de conseilLignes
 * @returns {boolean|null} null quand la ligne n'a pas de prix
 */
export function conseilPayable(l){
  const prix = l && l.cost;
  if(!prix) return null;
  if(conseilFileOccupee(l)) return false;
  const p = planetById(l.pid);
  const st = l.vars && Array.isArray(l.vars.stock) ? l.vars.stock : l.vars && 'stock' in l.vars ? null : p ? stockNow(p) : null;
  return !!st && prix.every((x, j) => x <= st[j]);
}
/**
 * La fin du chantier qui tient la file de la ligne, 0 si la file est libre.
 * Sans Commandant, le jeu ne monte qu'un bâtiment à la fois : un conseil de
 * bâtiment ne se lance pas pendant qu'un autre monte, même payé (ISS-553).
 * Une case de forme de vie attend de même la case qui monte, ou les nanites
 * (ISS-309).
 * @param {Object} l une ligne de conseilLignes
 * @returns {number} instant de fin, en ms
 */
export function conseilFileOccupee(l){
  const r = l && l.repond, p = l && planetById(l.pid);
  if(!r || !p || !Array.isArray(r.kinds)) return 0;
  const now = Date.now(), fin = f => (S.timers || []).filter(t => t && !t.done && t.end > now && t.pid === p.id && f(t)).reduce((m, t) => Math.max(m, t.end), 0);
  if(r.kinds[0] === 'b' && fileBatimentsTourne(p, now)) return fin(t => t.kind === 'b');
  /* ISS-570 : un constat qui vise une case de vie précise (la ferme des
     affamés) n'a pas de `lfq` ; sa file se lit sur la case. */
  const lfq = r.lfq || (r.kinds[0] === 'lf' && Array.isArray(r.ids) && r.ids.length ? lfQueue(r.ids[0]) : null);
  if(lfq === 'lfbuilding' && (caseDeVieMonteLu(p, now) || nanitesMontentLu(p, now)))
    return fin(t => t.queue === 'lfbuilding' || (t.kind === 'b' && t.k === 'nanite'));
  if(lfq === 'lfresearch' && rechercheDeVieTourneLu(p, now)) return fin(t => t.queue === 'lfresearch');
  return 0;
}
/**
 * Une ligne d'Alertes propose-t-elle un geste possible tout de suite ? Un
 * Scanner se fait toujours ; une action se fait si elle est gratuite ou
 * payable. Une ligne sans action (file vide sans rien de payable, ISS-166)
 * n'a rien à proposer.
 */
export function conseilFaisable(l){
  if(!l) return false;
  /* Déjà lancé : le geste est fait, la ligne attend la fin (ENH-335). */
  if(l.enCours) return false;
  /* « Attendre que la population monte » n'est pas un geste (ENH-419) : la
     ligne le dit, elle n'a rien à compter. */
  if(l.vars && l.vars.attendre) return false;
  if(l.vars && typeof l.vars.url === 'string' && l.vars.url) return true;
  if(!l.action) return false;
  return conseilPayable(l) !== false;
}
/** Une ligne d'Alertes compte-t-elle ? */
/* ENH-447 : déclassée, une ligne ne compte plus, et ne monte plus dans
   Maintenant ; elle se lit dans Conseils avec son retard et « Quand même ». */
export function conseilAFaire(l){ return niveauCompte(l && l.niveau) && conseilFaisable(l) && !l.retarde; }

/**
 * Une ligne mérite-t-elle une place dans la page Plan (ENH-678) ? « Je ne veux
 * pas de l'information pour avoir de l'information » (Wilfried, 2026-12-21) :
 * sur trois relevés, 118 lignes de Conseils, aucune faisable. Reste ce qui se
 * fait, et ce qui se prépare quand c'est important. Partent ce qui tourne déjà
 * (En cours le dit), une file à l'arrêt (En attente dit ce qui la remplira),
 * les règles que le plan applique déjà sans qu'on ait à les lire (`dansPlan`
 * de rules.json), une simple attente, et un conseil qui retarderait une cible.
 * La météo et Empire gardent leur compte : seul l'affichage trie.
 * @param {Object} l une ligne de conseilLignes
 */
export function conseilUtile(l){
  if(!l || l.enCours || FILES_A_L_ARRET[l.regle]) return false;
  const r = l.regle && regle(l.regle);
  if(r && r.dansPlan === false) return false;
  if(conseilFaisable(l)) return !l.retarde || niveauCompte(l.niveau);
  return niveauCompte(l.niveau) && !(l.vars && l.vars.attendre);
}
/**
 * Un plafond sans remède se lit-il encore ? Seulement s'il explique pourquoi
 * il n'y a rien à faire : le stock est gardé pour une cible, ou un hangar
 * viendra. Sinon le pourcentage, en tête de la planète, suffit.
 * @param {Object} x une ligne de surplusListe
 */
export function surplusUtile(x){ return !!((x.solutions && x.solutions.length) || x.epargne || x.hangarPlusTard); }

/**
 * Le niveau qu'une ressource au plafond garde sans aucune solution : réglable
 * par règle (`niveauSansSolution`), Conseil par défaut. Au plafond sans rien à
 * dépenser ni personne pour la prendre, la prochaine dépense fera redescendre
 * le stock : le joueur n'a rien à faire, il n'a pas à le compter.
 */
export function niveauSurplus(x){
  if(x.solutions && x.solutions.length) return x.c.niveau;
  const r = regle(x.c.regle), nv = r && r.parametres && r.parametres.niveauSansSolution;
  const retenu = NIVEAUX.includes(nv) ? nv : 'conseil';
  return rangNiveau(retenu) > rangNiveau(x.c.niveau) ? retenu : x.c.niveau;
}
/* La file que prend une dépense ou une carte du plan : une seule à la fois
   par planète pour les bâtiments, les formes de vie et le chantier spatial,
   une seule pour tout l'empire pour la recherche. */
const FILE_DE_LA_CARTE = {b:'b', lf:'lf', def:'x', shipbuild:'x', ship:'x', sats:'x', t:'t'};
function fileDeLaCarte(kind, p){ const f = FILE_DE_LA_CARTE[kind]; return !f ? null : f === 't' ? 't' : `${f}:${p}`; }
/**
 * Les remèdes d'une ressource en trop qui ne doublent pas la connexion en
 * cours (ENH-419). Maintenant les montre à côté des cartes du plan : une
 * dépense sur une file que le plan prend déjà, un hangar qu'il lance déjà, ou
 * un envoi de la même ressource depuis la même planète proposeraient deux
 * gestes pour une seule place. Le plan garde la main.
 * @param {Object} x une ligne de surplusListe
 * @param {Object[]} acts les cartes de la connexion en cours
 * @returns {Object} la ligne, ses solutions filtrées
 */
export function sansDoublon(x, acts){
  if(!x || !Array.isArray(x.solutions) || !acts || !acts.length) return x;
  const pi = (S.planets || []).indexOf(x.p), files = new Set(), envois = new Set(), quoi = new Set();
  for(const a of acts){
    const f = fileDeLaCarte(a.kind, a.p); if(f) files.add(f);
    if(a.kind === 'b' && a.p === pi && a.k) quoi.add(a.k);
    if(a.kind === 'transfer' && !a.depuisLune && Array.isArray(a.res)) a.res.forEach((r, k) => { if(r > 0) envois.add(`${a.p}:${k}`); });
  }
  x.solutions = x.solutions.filter(s => {
    if(s.type === 'depense') return !files.has(fileDeLaCarte(s.kind, s.kind === 't' ? null : pi));
    if(s.type === 'hangar') return !quoi.has(s.k);
    if(s.type === 'transfert') return !envois.has(`${pi}:${x.k}`);
    return true;
  });
  return x;
}
/**
 * ISS-481 : emplacements de flotte pleins, un envoi ne part pas. Les
 * transferts d'une ressource au plafond quittent ses remèdes et attendent
 * dans `volsEnAttente`, avec l'heure du premier retour : Maintenant les range
 * en attente, et ils reviennent quand une place se libère.
 * @param {Object} x une ligne de surplusListe
 * @param {Object|null} plein emplacementsPleins()
 * @returns {Object} la ligne
 */
export function enAttenteDeVol(x, plein){
  if(!plein || !x || !Array.isArray(x.solutions)) return x;
  const vols = x.solutions.filter(s => s.type === 'transfert');
  if(!vols.length) return x;
  x.volsEnAttente = vols; x.libreA = plein.libre; x.emplacements = [plein.pris, plein.max];
  x.solutions = x.solutions.filter(s => s.type !== 'transfert');
  return x;
}
/** Une ligne de Ressources en trop compte-t-elle ? */
export function surplusAFaire(x){ return !!(x && x.solutions && x.solutions.length) && niveauCompte(x.c.niveau); }

/* Les constats que le dernier calcul a trouvés sans geste possible : la météo
   les lit, comme elle lit les niveaux baissés (ISS-219). Retenus d'un calcul
   à l'autre, pour que la météo dise la même chose sur toutes les pages. */
let _sansAction = null;
/**
 * Un constat brut a-t-il été vu sans geste possible au dernier calcul ?
 * @param {Object} c un constat de constats()
 */
export function sansAction(c){ return !!(_sansAction && _sansAction.has(ignKey(c))); }
/** Vrai une fois qu'un calcul a été retenu : avant, la météo ne sait pas. */
export function aFaireConnu(){ return _sansAction !== null; }

/**
 * Ce qui se fait maintenant, carte par carte. Retient au passage les
 * constats sans geste possible, pour la météo.
 * @param {Object} plan le plan du jour (simulateDay)
 * @returns {{alertes:Object[], surplus:Object[]}}
 *   chaque ligne d'alertes et de surplus porte `aFaire`
 */
export function aFaire(plan){
  const alertes = conseilLignes(plan).map(l => Object.assign(l, {aFaire:conseilAFaire(l)}));
  const s0 = plan && plan.sessions && plan.sessions[0], acts = s0 ? s0.acts : null;
  const plein = emplacementsPleins(plan && plan.now);
  const surplus = surplusListe(plan).map(x => sansDoublon(x, acts)).map(x => enAttenteDeVol(x, plein)).map(x => Object.assign(x, {aFaire:surplusAFaire(x)}));
  /* Un constat que le plan sert a sa carte dans Maintenant : il se fait. Les
     autres se font si leur ligne le dit. */
  const sans = new Set();
  for(const l of alertes) if(l.regle && !l.aFaire) sans.add(ignKey(l));
  for(const x of surplus) if(!x.aFaire) sans.add(ignKey(x.c));
  _sansAction = sans;
  return {alertes, surplus};
}

/** Les règles des files à l'arrêt qu'un plan peut dire « en attente » (ISS-166, ISS-368). */
export const FILES_A_L_ARRET = {INST_QUEUE_EMPTY:'Bâtiments', RECH_LAB_IDLE:'Recherche', FDV_QUEUE_EMPTY:'Bâtiments de forme de vie', FDV_RESEARCH_IDLE:'Recherche de forme de vie'};
/**
 * Ce qu'une file à l'arrêt attend, en clair : le chantier que le plan y
 * mettra, ce qui manque au stock de la planète qui le paie, l'heure où il se
 * paiera et l'épargne qui le retient. Wilfried (2026-12-17) : « aucune
 * recherche en cours » ne lui disait pas quelle ressource on attendait, ni
 * pour quoi ; le plan le savait, mais derrière le ⓘ.
 * @param {Object} l une ligne de conseilLignes
 * @returns {{quoi:string, manque:number[], quand:string, pour:string, pid:string}|null}
 */
export function attenteDe(l){
  const c = l && l.chantier;
  if(!c || !c.what || !Array.isArray(c.cost)) return null;
  const pid = c.pid || l.pid, p = planetById(pid), st = p ? stockNow(p) : null;
  const manque = c.cost.map((x, j) => st ? Math.max(0, Math.ceil((+x || 0) - (+st[j] || 0))) : Math.max(0, +x || 0));
  return {quoi:c.what, manque, quand:(l.vars && l.vars.attente) || '', pour:c.pour || '', pid:pid || ''};
}
