/* ---------- le moteur de règles ----------
   Les règles viennent de rules.json (`src/regles/fichier.js`), complétées
   des règles de secours ; chacune s'active, se règle et se
   vérifie ici (`regle`, `regleActive`, `regleParam`, `regleSaine`), et les
   évaluateurs d'EVAL en tirent des constats par planète (`constatsDe`,
   `constats`). Ce que le joueur ignore se retient ici aussi, sous la clé
   d'« Ignorer » (`ignKey`).

   Module de domaine (issue #49). Les évaluateurs propres à un domaine —
   ressources en trop, formes de vie — s'inscrivent dans EVAL depuis leur
   domaine, qui l'importe. En attendant que ces domaines quittent app.js,
   ce module emprunte encore à app.js ce qu'il lit (production, stocks,
   style de jeu…) : ce cycle-là est toléré tant qu'app.js existe. */
import { REGLES, aSoi } from './fichier.js';
import { planetById } from '../core/planetes.js';
import { S } from '../core/etat.js';
import { tenueEnCours } from '../core/tenue.js';
import { IS_EXT } from '../core/serveur.js';
import { raceDe } from '../formes-de-vie/cases.js';
import { lfMode } from '../plan/place-formes-de-vie.js';
import { poidsCat } from '../plan/profil.js';
import { save } from '../synchro/synchro.js';
import { on } from '../../app.js';

/* ---------- les règles du moteur ----------
   Décrites dans rules.json, que boot.js lit avant ce fichier et pose dans
   `window.__rules`. Une règle ne fait pas qu'écrire une phrase à côté du plan :
   ce qu'elle trouve — un constat — pousse un candidat que la simulation paie,
   marque une carte que le plan sort déjà, suspend ce qui dépend d'une donnée
   manquante, ou se signale quand le plan n'a rien à y répondre.
   Voir docs/superpowers/specs/2026-11-26-regles-du-moteur-design.md. */
export const REGLES_PAR_ID = {};
REGLES.regles.forEach((r, i) => { if(r && typeof r.id === 'string' && !aSoi(REGLES_PAR_ID, r.id)) REGLES_PAR_ID[r.id] = Object.assign({}, r, {rang:i}); });
/* Le repli : les règles qui ont remplacé une alerte du moteur d'avant. Sans
   elles, un rules.json illisible — ou plus ancien que le code — taisait
   l'énergie négative et le hangar plein. Le fichier passe devant : ces
   définitions ne servent qu'aux identifiants qu'il ne connaît pas. Un test
   vérifie qu'elles disent la même chose que rules.json. */
const REGLES_SECOURS = {};
[
  {id:'RES_STORAGE_FULL', nom:'Stockage plein', domaine:'ressources', cat:'stock', niveau:'critique', condition:'storageRatio', parametres:{seuil:0.98, avertir:0.9, recurrence:3, fenetreJours:7, vise:0.9, transfertMin:5000, envoiAttente:2, excedentEmpire:0.95, niveauSansSolution:'conseil'}, effet:'pousser',
    message:'{Ressource} au plafond{sur} : {pertes} perdus',
    raison:'{excedent}. {arret} {depense}',
    action:'{quoi}', source:'https://ogame.fandom.com/wiki/Buildings', statut:'valide'},
  {id:'RES_STORAGE_SOON', nom:'Stockage bientôt plein', domaine:'ressources', cat:'stock', niveau:'important', condition:'storageEta', parametres:{heures:8, horizonLivraisons:24, niveauSansSolution:'conseil'}, effet:'pousser',
    message:'{Ressource} au plafond dans {dans}{sur}',
    raison:'{cause}Au plafond, la production de {ressource} s\'arrête : {pertes} perdus. {depense}',
    action:'{quoi}', source:'https://ogame.fandom.com/wiki/Buildings', statut:'valide'},
  {id:'RES_ENERGY_NEGATIVE', nom:'Énergie négative', domaine:'ressources', cat:'mines', niveau:'critique', condition:'energyBalance', parametres:{}, effet:'pousser',
    message:'Rétablir l\'énergie{sur}',
    raison:'Tes mines tournent à {pct} %. {options}', plan:'Énergie négative : tes mines tournent au ralenti',
    action:'{quoi}', source:'https://ogame.fandom.com/wiki/Buildings', statut:'valide'},
  {id:'INST_FIELDS_FULL', nom:'Plus de case libre', domaine:'installations', cat:'infra', niveau:'critique', condition:'fieldsFull', parametres:{garde:1}, effet:'signaler',
    message:'{titre}{sur}', raison:'{detail}', action:'', source:'https://ogame.fandom.com/wiki/Terraformer', statut:'valide'},
].forEach((r, i) => { if(!aSoi(REGLES_PAR_ID, r.id)) REGLES_SECOURS[r.id] = Object.assign({actif_par_defaut:true}, r,{rang:REGLES.regles.length + i}); });
/** La définition d'une règle : le fichier, sinon le repli, sinon null. */
const regleDef = id => aSoi(REGLES_PAR_ID, id) ? REGLES_PAR_ID[id] : aSoi(REGLES_SECOURS, id) ? REGLES_SECOURS[id] : null;
/** Une fonction par type de condition : (planète, paramètres, ctx) → constats bruts. */
export const EVAL = {};
export const NIVEAUX = ['critique', 'important', 'conseil'];
export const NIVEAU_SEV = {critique:'bad', important:'warn', conseil:'info'};
export const SEV_NIVEAU = {bad:'critique', warn:'important', info:'conseil'};
export const DOMAINES = {ressources:'Ressources', installations:'Installations', recherche:'Recherche', formes_de_vie:'Formes de vie'};
/* ---------- les règles du moteur : lecture, constats ---------- */
/**
 * La règle telle qu'elle s'applique : le fichier, puis ce que le joueur a
 * changé. Une règle à verrou reste allumée quoi qu'il ait écrit : la
 * simulation en a besoin pour rester vraie.
 * @param {string} id
 * @returns {object|null} null si le fichier ne la connaît pas
 */
export function regle(id){
  /* Le classement d'une planète la relit des centaines de fois, réglages
     immobiles : sous `sousTenue`, une copie suffit. Aucun appelant ne la
     modifie. */
  const t = tenueEnCours();
  if(t){ const m = t.regles || (t.regles = new Map()); if(!m.has(id)) m.set(id, regleLue(id)); return m.get(id); }
  return regleLue(id);
}
function regleLue(id){
  const r = regleDef(id), reg = S.settings && S.settings.regles;
  if(!r) return null;
  const j = aSoi(reg, id) ? reg[id] : null;
  const on = r.verrou ? true : (j && typeof j.on === 'boolean' ? j.on : r.actif_par_defaut !== false);
  const parametres = Object.assign({}, r.parametres);
  if(j && j.p && typeof j.p === 'object')
    for(const k of Object.keys(parametres)) if(aSoi(j.p, k) && Number.isFinite(j.p[k])) parametres[k] = j.p[k];
  return Object.assign({}, r, {on, parametres});
}
/* Une règle que le fichier ne connaît pas — fichier illisible, ou plus ancien
   que le code — laisse le moteur faire ce qu'il faisait avant elle : allumée,
   avec la valeur d'avant. Le moteur ne s'éteint pas faute de réglage. */
export function regleActive(id){
  const r = regle(id);
  return !r || (r.on && !(r.cat && poidsCat(r.cat) === 0 && !jamaisDeclasses().has(id)));
}
export function regleParam(id, k, defaut){
  const r = regle(id);
  return r && Number.isFinite(r.parametres[k]) ? r.parametres[k] : defaut;
}
export function regleTexte(id, champ, defaut, vars){
  const r = regle(id);
  return gabarit(r && typeof r[champ] === 'string' ? r[champ] : defaut, vars || {});
}
/** Remet `S.settings.regles` d'aplomb : n'y reste que ce qui s'écarte du fichier. */
export function regleSaine(){
  const src = S.settings && S.settings.regles, out = {};
  if(src && typeof src === 'object') for(const id of Object.keys(src)){
    const r = regleDef(id), j = src[id];
    if(!r) continue;
    if(!j || typeof j !== 'object') continue;
    const e = {};
    if(!r.verrou && typeof j.on === 'boolean' && j.on !== (r.actif_par_defaut !== false)) e.on = j.on;
    if(j.p && typeof j.p === 'object'){
      const p = {};
      for(const k of Object.keys(r.parametres || {}))
        if(aSoi(j.p, k) && Number.isFinite(j.p[k]) && j.p[k] !== r.parametres[k]) p[k] = j.p[k];
      if(Object.keys(p).length) e.p = p;
    }
    if(Object.keys(e).length) out[id] = e;
  }
  if(S.settings) S.settings.regles = out;
}
/** Ce que le joueur change sur une règle, fusionné à ce qu'il avait déjà écrit. */
export function reglePose(id, ecart){
  if(!aSoi(REGLES_PAR_ID, id) || !ecart) return;
  const reg = S.settings.regles || (S.settings.regles = {});
  const avant = aSoi(reg, id) ? reg[id] : {};
  const neuf = Object.assign({}, avant);
  if(typeof ecart.on === 'boolean') neuf.on = ecart.on;
  if(ecart.p && typeof ecart.p === 'object') neuf.p = Object.assign({}, avant.p, ecart.p);
  reg[id] = neuf;
  regleSaine();
}
/**
 * Un texte de règle, ses variables remplies : `{x}` et `{x+1}`, rien d'autre.
 * Une variable inconnue reste écrite : un trou visible vaut mieux qu'une phrase
 * qui ment.
 */
function gabarit(txt, vars){
  return String(txt == null ? '' : txt).replace(/\{(\w+)(\+1)?\}/g, (m, k, plus) =>
    aSoi(vars, k) && vars[k] != null ? (plus ? String((+vars[k] || 0) + 1) : String(vars[k])) : m);
}
export const rangNiveau = n => { const i = NIVEAUX.indexOf(n); return i < 0 ? NIVEAUX.length : i; };
/* Une règle cassée ne le dit qu'une fois : rendue toutes les trente secondes,
   elle noierait la console. */
const _regleTue = new Set();
function regleTue(id, quoi, e){
  if(_regleTue.has(id)) return; _regleTue.add(id);
  console.error(`Copilote : règle ${id} — ${quoi}`, e || '');
}
/**
 * Les constats d'une règle sur une planète. Une règle éteinte, d'une catégorie
 * que le profil met à 0, ou coupée pour cette planète n'en rend aucun : le
 * poids 0 coupe la règle avant la simulation, jamais une carte qu'elle a payée.
 */
export function constatsDe(p, id){
  const r = regle(id);
  if(!r || !r.on || !p) return [];
  // ENH-467 : ce qui n'est jamais déclassé (énergie, stock plein…) ne se tait pas non plus à 0.
  if(r.cat && poidsCat(r.cat) === 0 && !jamaisDeclasses().has(id)) return [];
  if(p.regOff && p.regOff[id] === true) return [];
  /* Les formes de vie suivent leur propre réglage : « Ne pas s'en occuper »
     les fait taire. Sauf ce qui dit un manque — il ne conseille rien. */
  if(r.domaine === 'formes_de_vie' && r.effet !== 'suspendre' && lfMode() === 'off') return [];
  /* Une règle propre à une race ne s'évalue que sur une planète de cette race. */
  if(Array.isArray(r.races) && r.races.length && !r.races.includes(raceDe(p).race)) return [];
  const ev = aSoi(EVAL, r.condition) ? EVAL[r.condition] : null;
  if(typeof ev !== 'function'){ regleTue(id, `aucun évaluateur pour « ${r.condition} »`); return []; }
  let bruts;
  try{ bruts = ev(p, r.parametres, r) || []; }catch(e){ regleTue(id, 'évaluation impossible', e); return []; }
  return bruts.map(b => {
    const vars = Object.assign({planete:p.name, sur:S.planets.length > 1 ? ` sur ${p.name}` : ''}, b.vars);
    return {regle:id, pid:p.id, niveau:r.niveau, effet:r.effet, domaine:r.domaine, cat:r.cat || '',
      rang:r.rang, statut:r.statut, source:r.source || '', valeur:b.valeur == null ? 0 : b.valeur, vars,
      what:gabarit(r.message, vars), why:gabarit(r.raison, vars), action:r.action ? gabarit(r.action, vars) : '',
      cost:b.cost || null, repond:b.repond || null, servi:false};
  });
}
/**
 * Tous les constats de l'empire, sur l'état réel : niveau, puis poids du
 * profil, puis ordre du fichier, puis ordre des planètes. N'écrit rien — comme
 * `prios()`, elle est lue pendant que la simulation tient la place de l'état.
 * @returns {object[]}
 */
export function constats(){
  const out = [], ps = S.planets || [];
  for(const id of Object.keys(REGLES_PAR_ID).concat(Object.keys(REGLES_SECOURS))) for(const p of ps) out.push(...constatsDe(p, id));
  const pi = new Map(ps.map((p, i) => [p.id, i]));
  return out.sort((a, b) => rangNiveau(a.niveau) - rangNiveau(b.niveau)
    || poidsCat(b.cat) - poidsCat(a.cat) || a.rang - b.rang || pi.get(a.pid) - pi.get(b.pid));
}
/** La carte du plan qui répond à ce constat, ou undefined. */
export function repondA(c, a, i){
  const r = c.repond;
  /* Un convoi qui remplit une file vide (ISS-166) répond pour sa destination,
     pas pour la planète d'où il part. */
  if(a.kind === 'transfer' && a.remplit != null) return !!r && !!r.remplit && r.remplit === a.remplitKind && a.remplit === i;
  return !!r && r.kinds.includes(a.kind) && (r.partout || a.p === i)
    && (!r.ks || a.kind !== 'b' || r.ks.includes(a.k)) && (!r.tk || a.k === r.tk)
    && (!r.lfq || lfQueue(a.id) === r.lfq) && (!r.ids || r.ids.includes(a.id));
}

/**
 * Le chantier en cours qui répond à un constat (ENH-335), ou undefined. Les
 * mêmes critères que `repondA`, lus sur ce qui tourne déjà : un minuteur sans
 * nom de bâtiment ne répond à aucun constat qui en attend un précis. Une file
 * vide qui se remplit (`remplit`) ne se pose pas la question : le constat
 * tombe de lui-même dès que la file tourne. Une case de forme de vie précise
 * (`ids`) n'est servie que par ce chantier-là : la ferme qui monte nourrit les
 * affamés, une autre case de la même file non.
 * @param {object} c le constat
 * @param {object[]} busy les chantiers en cours du plan ({kind, k, queue, p, what, end})
 * @param {number} i l'indice de la planète du constat
 */
export function enCoursPour(c, busy, i){
  const r = c.repond;
  if(!r || r.remplit) return undefined;
  return (busy || []).find(b => b.kind && r.kinds.includes(b.kind) && (r.partout || b.p === i)
    && (!r.ks || b.kind !== 'b' || r.ks.includes(b.k)) && (!r.tk || b.k === r.tk)
    && (!r.lfq || b.queue === r.lfq) && (!r.ids || b.id != null && r.ids.includes(b.id)));
}

/**
 * Le chantier que le plan propose en réponse à un constat qu'aucune carte ne
 * sert : parmi les lignes d'attente qui lui répondent, celle que les
 * ressources financent le plus tôt (ENH-126). La première trouvée pouvait
 * attendre une priorité lointaine quand un autre chantier, utile aussi, se
 * paie dans l'heure. À délai égal, l'ordre du plan départage.
 * @param {object} c le constat
 * @param {object[]} ws les lignes d'attente de la connexion
 * @param {number} i l'indice de la planète du constat
 * @returns {object|undefined} la ligne retenue
 */
export function chantierConseille(c, ws, i){
  let best;
  for(const w of ws || []) if(repondA(c, w, i) && (!best || +w.eta < +best.eta)) best = w;
  return best;
}

/* ---------- les règles du moteur : évaluateurs ---------- */
export const HANGARS = [['Hangar de métal', 'smetal'], ['Hangar de cristal', 'scrystal'], ['Réservoir de deutérium', 'sdeut']];
/* Combien de temps « Ignorer » met un constat de côté : le réglage du joueur,
   sinon `ignorerHeures` de rules.json, sinon 24 h (ENH-136). */
export function ignorerHeures(){
  const v = +(S.settings && S.settings.ignorerHeures), f = +REGLES.ignorerHeures;
  return v > 0 ? v : f > 0 ? f : 24;
}
const ignMs = () => ignorerHeures() * 3600e3;
/* ENH-138 : ce que dit le statut d'une règle. « À valider » attend une source
   qui confirmera ses valeurs ; « réglage du copilote » n'en attend aucune :
   c'est un choix de jeu (Plasma 8 pour un mineur, base à 21/21…), pas une
   règle du jeu, et le dire « à valider » promettait une vérification qui ne
   viendra jamais. */
export const STATUTS = {
  a_valider:{n:'à valider', cls:'info', titre:'ses valeurs restent à recouper avec une source'},
  heuristique:{n:'réglage du copilote', cls:'', titre:'un choix de jeu, pas une règle du jeu : règle-le à ton goût'}};
/** La pastille d'un statut, vide pour une règle validée. */
export function statutPill(st){
  const x = aSoi(STATUTS, st) ? STATUTS[st] : null;
  return x ? ` <span class="pill${x.cls ? ' ' + x.cls : ''}" title="${x.titre}">${x.n}</span>` : '';
}
/* ISS-137 : ce qu'un rapatriement doit valoir pour être proposé. Les
   Réglages d'abord, sinon `rapatriement` de rules.json, sinon 500 000 en
   équivalent métal et un carburant d'au plus 5 % de la cargaison. `place` est
   ce que la destination peut remplir de ses hangars avec un vidage qu'elle
   n'a pas demandé. */
export function convoiSeuils(){
  const f = REGLES.rapatriement && typeof REGLES.rapatriement === 'object' ? REGLES.rapatriement : {}, s = S.settings || {};
  const lit = (v, d, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= max ? +v : d;
  return {min:lit(s.convoiMin, lit(f.convoiMin, 500000, 1e12), 1e12),
    carburant:lit(s.convoiCarburant, lit(f.carburantMax, .05, 1), 1),
    place:lit(f.placeMax, .95, 1)};
}
/**
 * ENH-383 — ce qu'une mise à l'abri du soir doit emporter pour être proposée :
 * au moins `minimum` ressources (métal + cristal + deutérium), et au moins
 * `heures` de la production de la planète. Une nuit à découvert ne coûte que
 * ce qui dort au sol ; sous quelques heures de production, le vol immobilise
 * la flotte et brûle du deutérium pour presque rien — Wilfried se voyait
 * proposer 20 000 ressources sur un compte qui en produit bien plus à l'heure.
 * Les heures se règlent dans Réglages › Sécurité, sinon `abri` de rules.json ;
 * une valeur illisible ou hors bornes reprend 10 000 et 3 h.
 * @returns {{minimum:number, heures:number, margeDepart:number, depenses:number}}
 */
export function abriReglages(){
  const f = REGLES.abri && typeof REGLES.abri === 'object' ? REGLES.abri : {}, s = S.settings || {};
  const lit = (v, d, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= max ? +v : d;
  /* ENH-400 : `margeDepart`, en minutes, le dernier départ conseillé avant
     un impact ; `depenses`, les constructions qu'une carte d'attaque montre. */
  return {minimum:lit(f.minimum, 10000, 1e12), heures:lit(s.abriHeures, lit(f.heuresProduction, 3, 168), 168),
    margeDepart:lit(f.margeDepartMin, 2, 60), depenses:Math.floor(lit(f.depensesAttaque, 3, 20)),
    // ENH-681 : la marge prise sur le réveil quand la mise à l'abri attend son heure
    margeReveil:lit(f.margeReveilMin, 5, 60),
    // ENH-637 : l'aller rappelé depuis la lune, quand aucune destination n'échappe à la phalange
    rappelLune:f.rappelLune !== false};
}
/**
 * ISS-372 — ce qu'une planète qui livre garde pour ses propres chantiers :
 * les `chantiers` premiers que sa file de bâtiments enchaînera, tant qu'ils
 * démarrent dans les `heures` qui viennent. Au-delà, sa production les paiera,
 * et tout garder figerait les convois de l'empire. Lu dans `gardeSource` de
 * rules.json ; une valeur illisible ou hors bornes reprend 3 chantiers, 12 h.
 */
export function gardeSourceReglages(){
  const f = REGLES.gardeSource && typeof REGLES.gardeSource === 'object' ? REGLES.gardeSource : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {chantiers:Math.round(lit(f.chantiers, 3, 1, 10)), heures:lit(f.heures, 12, 0, 168)};
}
/**
 * ISS-555 — combien d'heures avant son échéance une priorité commence à
 * épargner sur sa planète. Sans borne, Astrophysique 16 à 18 jours gelait
 * tout le stock de HQ. Choix de Wilfried : 24 h. Lu dans `epargne` de
 * rules.json ; illisible ou hors bornes : 24 h.
 */
export function epargneHorizonH(){
  const f = REGLES.epargne && typeof REGLES.epargne === 'object' ? REGLES.epargne : {}, v = f.horizonH;
  return v != null && v !== '' && Number.isFinite(+v) && +v > 0 && +v <= 720 ? +v : 24;
}
/**
 * ENH-750 — au-delà de combien d'heures de production de l'empire une recherche
 * se livre en une seule vague : chaque planète garde sa part jusqu'à ce que
 * le compte y soit. En dessous, les rapatriements partent au fil de l'eau.
 * Lu dans `vague` de rules.json ; 0 : jamais de vague ; illisible ou hors
 * bornes : 24 h.
 */
export function vagueHeures(){
  const f = REGLES.vague && typeof REGLES.vague === 'object' ? REGLES.vague : {}, v = f.heures;
  return v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 720 ? +v || Infinity : 24;
}
/**
 * ISS-411 — combien d'heures un lot de défense commencé garde son reste :
 * au-delà, le joueur l'a laissé, et le plan repart de ce qui manque.
 * Lu dans `lotDefense` de rules.json ; illisible ou hors bornes : 12 h.
 */
/**
 * Le niveau visé du Silo de missiles (ENH-621), lu dans rules.json `silo`.
 * Une valeur absente ou hors bornes prend celle d'origine.
 * @returns {{niveauMin:number, plafond:number, casesParNiveau:number, heuresProd:number, facteurCout:number}}
 */
export function siloReglages(){
  const f = REGLES.silo && typeof REGLES.silo === 'object' ? REGLES.silo : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  const niveauMin = Math.round(lit(f.niveauMin, 2, 2, 20));
  return {niveauMin, plafond:Math.max(niveauMin, Math.round(lit(f.plafond, 5, 2, 20))), casesParNiveau:lit(f.casesParNiveau, 60, 1, 1000),
    heuresProd:lit(f.heuresProd, 24, 0, 720), facteurCout:lit(f.facteurCout, 3, 0, 100)};
}
/**
 * ISS-695 — quand équiper une colonie de ses propres transporteurs :
 * `heuresProd` heures de production à porter, `lotMax` vaisseaux par carte.
 * Lu dans `transporteurs` de rules.json ; illisible, 6 h et 10.
 * @returns {{heuresProd:number, lotMax:number}}
 */
export function transporteursReglages(){
  const f = REGLES.transporteurs && typeof REGLES.transporteurs === 'object' ? REGLES.transporteurs : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {heuresProd:lit(f.heuresProd, 6, 0, 168), lotMax:Math.floor(lit(f.lotMax, 10, 1, 1000))};
}
/** ISS-746 : la part d'un hangar plein que vaut au moins un lot de défense. Lue
    dans `lotDefense.partHangar` de rules.json ; illisible, la moitié. */
export function lotDefensePart(){
  const f = REGLES.lotDefense && typeof REGLES.lotDefense === 'object' ? REGLES.lotDefense : {}, v = f.partHangar;
  return v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 1 ? +v : 0.5;
}
export function lotDefenseHeures(){
  const f = REGLES.lotDefense && typeof REGLES.lotDefense === 'object' ? REGLES.lotDefense : {}, v = f.heures;
  return v != null && v !== '' && Number.isFinite(+v) && +v > 0 && +v <= 168 ? +v : 12;
}
/**
 * ENH-444 — le prévisionnel des cibles : jusqu'où il simule (`heures`), et
 * combien de minutes il garde un calcul tant que ni les cibles, ni les
 * files, ni les vols n'ont changé (`tenuMinutes`). Lu dans `previsionnel` de
 * rules.json ; illisible ou hors bornes : 72 h, 5 min.
 * @returns {{heures:number, tenuMinutes:number}}
 */
/* ENH-447 : les règles dont une carte n'est jamais déclassée, même si elle
   prend sur ce qu'une cible réserve (choix de Wilfried, 2026-12-09) : une
   planète bridée ou au plafond perd plus que la cible ne gagne. */
export function jamaisDeclasses(){
  const f = REGLES.declassement && Array.isArray(REGLES.declassement.jamais) ? REGLES.declassement.jamais : null;
  return new Set(f || ['RES_ENERGY_NEGATIVE', 'RES_STORAGE_FULL', 'RES_STORAGE_SOON', 'RES_ENERGY_SATS_TEMP']);
}
/** Combien d'heures dure un « Quand même » (ENH-447). */
export function quandMemeHeures(){
  const v = REGLES.declassement && REGLES.declassement.quandMemeH;
  return v != null && Number.isFinite(+v) && +v > 0 && +v <= 168 ? +v : 24;
}
/**
 * ENH-589 — « Une cible à la fois » : combien de planètes livrent ensemble la
 * cible de tête. Deux suffisent d'ordinaire (ENH-70 : le moins de vols) ; en
 * focus, l'empire entier se vide vers elle, dans la limite des emplacements.
 * Lu dans `uneCible` de rules.json ; illisible ou hors bornes : 4.
 * @returns {{sources:number}}
 */
export function uneCibleReglages(){
  const f = REGLES.uneCible && typeof REGLES.uneCible === 'object' ? REGLES.uneCible : {}, v = f.sources;
  return {sources: v != null && v !== '' && Number.isFinite(+v) && +v >= 2 && +v <= 20 ? Math.round(+v) : 4};
}
export function previsionnelReglages(){
  const f = REGLES.previsionnel && typeof REGLES.previsionnel === 'object' ? REGLES.previsionnel : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {heures:lit(f.heures, 72, 24, 168), tenuMinutes:lit(f.tenuMinutes, 5, 0, 60)};
}
/* ENH-446 : la dérive d'un chemin engagé. En retard au-delà de
   max(retardH, part du temps restant), de retour sous max(retourH, la
   moitié de cette part), chaque fois `releves` calculs de suite. */
export function deriveReglages(){
  const f = REGLES.derive && typeof REGLES.derive === 'object' ? REGLES.derive : {};
  const lit = (v, d, min, max) => v != null && v !== '' && Number.isFinite(+v) && +v >= min && +v <= max ? +v : d;
  return {retardH:lit(f.retardH, 2, 0, 48), retourH:lit(f.retourH, 1, 0, 48), part:lit(f.part, .1, 0, 1), releves:lit(f.releves, 2, 1, 10)};
}
/* L'ordre dans lequel une planète choisit son prochain chantier, par famille.
   Choix de Wilfried (2026-12-09) : c'est lui qui décide de ce qu'on vise,
   donc sa cible d'abord ; profil mineur, donc les mines ensuite ; l'énergie,
   puis le stock au plafond et les hangars à la fin. Une famille oubliée dans
   rules.json reprend sa place par défaut, derrière celles qui sont nommées. */
/* ENH-621 : le silo de missiles (`defense`) vient après les hangars ; le
   poids que le profil donne à la défense peut le faire remonter. */
export const ORDRE_CHANTIERS = ['cible', 'besoin', 'mine', 'energie', 'installation', 'plafond', 'hangar', 'defense'];
/* La catégorie du profil (profils.js, `cats`) dont relève chaque famille :
   c'est par elle que le profil du joueur range les familles (2026-12-09,
   « le profil du joueur va prioriser les cartes »). La cible et les besoins
   (colonie, labo d'une recherche) servent un but posé : ils n'en ont pas. */
export const CAT_FAMILLE = {mine:'mines', energie:'mines', installation:'infra', plafond:'mines', hangar:'stock', defense:'def'};
export function ordreChantiers(){
  const f = Array.isArray(REGLES.ordreChantiers) ? REGLES.ordreChantiers.filter(x => ORDRE_CHANTIERS.includes(x)) : [];
  return [...new Set([...f, ...ORDRE_CHANTIERS])];
}
/* Sous ce facteur d'énergie, une planète qui ne peut pas payer sa centrale
   est secourue même par un petit convoi. Au-dessus, elle perd peu, et la
   secourir faisait partir quelques milliers de deut sous le minimum que le
   joueur a réglé. */
export function secoursEnergieMax(){
  const f = REGLES.secours && typeof REGLES.secours === 'object' ? REGLES.secours : {}, v = f.energieMax;
  return v != null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 1 ? +v : .7;
}
export function ignores(){ return S.daily && S.daily.ign && typeof S.daily.ign === 'object' ? S.daily.ign : {}; }
function ignore(c){ if(!c) return; S.daily.ign = Object.assign({}, ignores(), {[ignKey(c)]: Date.now()}); }
function estIgnore(c){ const t = ignores()[ignKey(c)]; return Number.isFinite(t) && Date.now() - t < ignMs(); }
/**
 * Les constats écartés et encore masqués, un par clé, nommés (ENH-419) : De
 * côté les liste avec leur « Remettre », comme les cartes du plan.
 * @returns {{key:string, what:string, at:number}[]}
 */
export function constatsIgnores(){
  const ign = ignores(), vus = new Set(), out = [];
  for(const c of constats()){
    const k = ignKey(c);
    if(vus.has(k) || !estIgnore(c)) continue;
    vus.add(k); out.push({key:k, what:c.what, at:ign[k]});
  }
  return out;
}
/** Les constats que le joueur n'a pas mis de côté. Ignorer ne change rien au
    plan : un constat ignoré pousse et suspend comme avant. */
export function constatsVus(cs){ return (cs || constats()).filter(c => !estIgnore(c)); }
/* « Jusqu'à ce que la condition change » se lit au sens propre : une entrée
   dont aucun constat de ce rendu ne porte la clé tombe, et toutes tombent au
   bout de 24 h. Seulement sur un vrai relevé : sur les données d'exemple
   aucun constat n'existe, et tout serait effacé. */
export function ignClean(){
  if(!IS_EXT || S.sample || !S.daily || !S.daily.ign) return;
  const vivantes = new Set(constats().map(ignKey)), avant = S.daily.ign, apres = {};
  for(const k of Object.keys(avant)) if(vivantes.has(k) && Number.isFinite(avant[k]) && Date.now() - avant[k] < ignMs()) apres[k] = avant[k];
  if(Object.keys(apres).length !== Object.keys(avant).length){ S.daily.ign = apres; save(); }
}
/* Le compte des critiques, pour l'icône. Le service worker compose le badge :
   le panneau ne fait que dire ce qu'il voit, et quand. */
let _critPub = null;
/* ISS-166 : les constats que le dernier plan a baissés d'un cran (file vide
   sans solution). Appelée sans plan, sur les constats bruts, la publication
   les compterait encore critiques et le badge remonterait à chaque relevé. */
let _abaisses = new Map();
export function publieCritiques(cs){
  if(cs) _abaisses = new Map(cs.filter(c => c.abaisse).map(c => [ignKey(c), c.niveau]));
  if(!IS_EXT) return;
  const n = constatsVus(cs).filter(c => niveauRetenu(c) === 'critique').length;
  if(_critPub && _critPub.n === n && Date.now() - _critPub.at < 5 * 60e3) return;
  _critPub = {n, at:Date.now()};
  try{ chrome.storage.local.set({critiques:_critPub}); }catch(e){}
}
/**
 * Le niveau d'un constat brut tel que le dernier plan l'a retenu : une file
 * vide sans chantier payable y est baissée d'un cran (ISS-166). Le badge lit
 * ce niveau-là, pour dire la même chose que les cartes (ISS-219).
 * @param {Object} c un constat de constats()
 * @returns {string} critique, important ou conseil
 */
export function niveauRetenu(c){ return _abaisses.get(ignKey(c)) || c.niveau; }
/** La clé d'« Ignorer » : la règle, la planète en identifiant du jeu (`daily`
    voyage), et la valeur de la condition. */
export function ignKey(c){
  const p = planetById(c.pid), gid = p && p.gid != null ? String(p.gid) : null;
  return `${c.regle}|${gid || c.pid}|${c.valeur}`;
}
