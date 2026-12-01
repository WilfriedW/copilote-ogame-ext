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
  const cs = constatsVus(plan.constats || []).filter(c => !c.servi && !SURPLUS_REGLES.includes(c.regle) && !luneEnCarte(c));
  const autres = (plan.alerts || []).filter(a => !a.regle).map(a => ({
    niveau:SEV_NIVEAU[a.sev] || 'conseil', sev:a.sev, what:a.what, why:a.why, pid:a.pid, domaine:'', cat:'', rang:Infinity}));
  const pi = new Map((S.planets || []).map((p, i) => [p.id, i]));
  return cs.map(c => Object.assign({sev:NIVEAU_SEV[c.niveau]}, c)).concat(autres)
    .sort((a, b) => rangNiveau(a.niveau) - rangNiveau(b.niveau) || poidsCat(b.cat) - poidsCat(a.cat)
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
  const p = planetById(l.pid);
  const st = l.vars && Array.isArray(l.vars.stock) ? l.vars.stock : l.vars && 'stock' in l.vars ? null : p ? stockNow(p) : null;
  return !!st && prix.every((x, j) => x <= st[j]);
}
/**
 * Une ligne d'Alertes propose-t-elle un geste possible tout de suite ? Un
 * Scanner se fait toujours ; une action se fait si elle est gratuite ou
 * payable. Une ligne sans action (file vide sans rien de payable, ISS-166)
 * n'a rien à proposer.
 */
export function conseilFaisable(l){
  if(!l) return false;
  if(l.vars && typeof l.vars.url === 'string' && l.vars.url) return true;
  if(!l.action) return false;
  return conseilPayable(l) !== false;
}
/** Une ligne d'Alertes compte-t-elle ? */
export function conseilAFaire(l){ return niveauCompte(l && l.niveau) && conseilFaisable(l); }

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
 * Ce qui se fait maintenant, par carte et par planète. Retient au passage les
 * constats sans geste possible, pour la météo.
 * @param {Object} plan le plan du jour (simulateDay)
 * @returns {{alertes:Object[], surplus:Object[], parPlanete:Map<string,{maintenant:number, surplus:number, alertes:number, n:number}>}}
 *   chaque ligne d'alertes et de surplus porte `aFaire`
 */
export function aFaire(plan){
  const alertes = conseilLignes(plan).map(l => Object.assign(l, {aFaire:conseilAFaire(l)}));
  const surplus = surplusListe(plan).map(x => Object.assign(x, {aFaire:surplusAFaire(x)}));
  /* Un constat que le plan sert a sa carte dans Maintenant : il se fait. Les
     autres se font si leur ligne le dit. */
  const sans = new Set();
  for(const l of alertes) if(l.regle && !l.aFaire) sans.add(ignKey(l));
  for(const x of surplus) if(!x.aFaire) sans.add(ignKey(x.c));
  _sansAction = sans;
  const parPlanete = new Map((S.planets || []).map(p => [p.id, {maintenant:0, surplus:0, alertes:0, n:0}]));
  const compte = (pid, quoi) => { const e = parPlanete.get(pid); if(e){ e[quoi]++; e.n++; } };
  const s0 = ((plan && plan.sessions) || [])[0];
  for(const a of (s0 && s0.acts) || []){
    if(a.kind === 'expo') continue;
    const p = Number.isInteger(a.p) ? S.planets[a.p] : null;
    if(p) compte(p.id, 'maintenant');
  }
  for(const x of surplus) if(x.aFaire) compte(x.p.id, 'surplus');
  for(const l of alertes) if(l.aFaire) compte(l.pid, 'alertes');
  return {alertes, surplus, parPlanete};
}
