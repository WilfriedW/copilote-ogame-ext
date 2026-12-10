/* ---------- profil de jeu ----------
   Un mineur, un raideur et un explorateur regardent la même liste de cartes
   et n'y cherchent pas la même chose. Le profil dit laquelle passe devant et
   laquelle ne sort pas du tout ; les poids, eux, sont dans `profils.js`, pour
   qu'on puisse les discuter sans relire le code qui les applique.

   Le style sert deux fois : il pèse les cartes, et il pose « Ce que le plan
   vise » — la question était déjà là, au troisième menu des Réglages, où
   personne n'allait. Elle se pose donc une fois, en tête de la page que le
   joueur regarde, avec les deux qui la complètent ; les Réglages restent
   l'endroit où en changer ensuite.

   Domaine de l'issue #49 : le profil, le poids qu'il donne aux cartes et
   l'étape du questionnaire (`poseProfilEtape`, puisqu'un import ne se
   réassigne pas). Les réglages que le style pose
   (`styleRepose`) vivent dans journee.js, à côté de `dayValue` qu'ils
   relisent : ici, ils fermeraient un cycle avec la journée, qui pèse ses
   cartes par le profil. */
import { S } from '../core/etat.js';
import { esc } from '../core/format.js';
import { infoBulle } from '../vues/commun.js';

/** La clé si la table la porte en propre, sinon null : sans ce garde-fou, une
    sauvegarde truquée ferait passer `__proto__` pour un style. */
export function profilConnu(t, k){ return Object.prototype.hasOwnProperty.call(t, String(k)) ? String(k) : null; }
/* Le profil remis d'aplomb : chaque clé relue dans sa table, le reste jeté.
   Une sauvegarde d'une autre version, une synchro abîmée ou un fichier bricolé
   à la main y mettraient sinon de quoi faire lever la ligne du profil. */
export function profilSain(){
  const def = {style:'', classe:'', activite:'regulier', focus:[], set:false};
  if(!S.profil || typeof S.profil !== 'object') S.profil = def;
  S.profil.style    = profilConnu(PROFILS.styles, S.profil.style) || def.style;
  S.profil.classe   = profilConnu(PROFILS.classes, S.profil.classe) || def.classe;
  S.profil.activite = profilConnu(PROFILS.activites, S.profil.activite) || def.activite;
  S.profil.focus = (Array.isArray(S.profil.focus) ? S.profil.focus : [])
    .map(k => profilConnu(PROFILS.focus, k)).filter(Boolean);
  // ENH-239 : le mode mineur ne s'allume que sur un oui franc.
  S.profil.flotteExpo = S.profil.flotteExpo === true;
  // Répondu sans style : le questionnaire n'a pas abouti, il se repose.
  S.profil.set = !!S.profil.set && !!S.profil.style;
  /* ENH-454 : les points d'une case cochée, 1 à 3 ; ENH-459 : 0 aussi, quand
     le joueur dit « Non » à une catégorie que son style pousse. Une valeur
     hors de là retombe sur le défaut de la case (`pointsDe`). */
  const pts = S.profil.points && typeof S.profil.points === 'object' ? S.profil.points : null;
  if(pts) S.profil.points = Object.fromEntries(Object.entries(pts)
    .filter(([k, v]) => profilConnu(PROFILS.focus, k) && [0, 1, 2, 3].includes(+v)).map(([k, v]) => [k, +v]));
  else if(S.profil.set) repriseDesPlaces();
  /* ENH-461 : ce que le plan vise suit le style, plus aucun menu ne le règle.
     Sans profil, la valeur d'usine reste. */
  const st = PROFILS.styles[S.profil.style];
  if(S.profil.set && st && st.plan && S.day) S.day.focus = st.plan;
}
/* Les menus « Place de la recherche » et « Place des formes de vie » se
   traduisent une fois en points, pour que rien ne bouge le jour de la mise à
   jour (plan ENH-454) : formes de vie « Ne pas s'en occuper » = case
   décochée, « Après » = 1 point, « Avant » = le poids des mines ; recherche
   cochée et « À son tour » = juste sous les mines, « Avant » = les mines. */
function repriseDesPlaces(){
  const d = S.day || {}, f = new Set(S.profil.focus), pts = {};
  S.profil.points = pts;
  const mines = poidsCat('mines');
  if(d.lf === 'off') f.delete('lf');
  else { f.add('lf'); pts.lf = d.lf === 'first' ? Math.max(1, mines) : 1; }
  if(f.has('recherche')) pts.recherche = d.research === 'first' ? Math.max(1, mines) : Math.max(1, mines - 1);
  S.profil.focus = [...f];
}
/**
 * Les points d'un focus coché : ceux que le joueur a réglés, sinon ce que la
 * case donnait avant les points (poids du style + 2, jusqu'à 3).
 * @param {string} k clé de `PROFILS.focus`
 * @returns {number} 1 à 3
 */
export function pointsDe(k){
  const v = (S.profil.points || {})[k];
  if([0, 1, 2, 3].includes(v)) return v;
  const base = (PROFILS.poids[S.profil.style] || {}), cats = (PROFILS.focus[k] || {cats:[]}).cats;
  return Math.max(1, Math.min(3, Math.max(0, ...cats.map(c => base[c] == null ? PROFILS.neutre : base[c])) + 2));
}
/**
 * La place qu'un focus donne dans le plan : null sans profil (le plan relit
 * alors les anciens réglages), 0 décoché, sinon ses points.
 * @param {'recherche'|'lf'} k
 * @returns {number|null}
 */
export function placeProfil(k){
  if(!S.profil || !S.profil.set) return null;
  return S.profil.focus.indexOf(k) < 0 ? 0 : pointsDe(k);
}
/* Le réglage « Ce que le plan vise » est posé par le style, mais le joueur peut
   en changer : tant qu'il ne l'a pas fait, le dire sur place vaut mieux qu'un
   paragraphe qui renvoie à une autre carte. C'est la même annotation que pour
   le modèle de défense, et la même règle que `styleRepose` applique. */
/** @returns {boolean} vrai si le plan en place est encore celui du style. */
export function planPoseParLeStyle(){
  const st = PROFILS.styles[S.profil.style];
  return !!(S.profil.set && st && S.day.focus === st.plan);
}
/** La classe que le style conseille, vide tant qu'aucun style n'est choisi. */
export function classeSuggeree(){ const s = PROFILS.styles[S.profil.style]; return s ? s.classe : ''; }
/** La classe que le profil vise : celle demandée, ou celle que le style conseille. */
export function classeVoulue(){ return S.profil.classe || classeSuggeree(); }
/* Le copilote ne change pas de classe dans le jeu, et il ne calcule pas sur une
   classe que le compte n'a pas : ce qu'il peut faire, c'est le dire. */
/** L'écart entre la classe lue dans le jeu et celle que le profil vise, ou ''. */
export function classeEcart(){
  const v = classeVoulue();
  if(!v || v === S.settings.cls) return '';
  return `Ton compte joue ${PROFILS.classes[S.settings.cls] || 'sans classe'}, ton profil vise ${PROFILS.classes[v]}. Rien n'est bloqué : les calculs suivent la classe lue dans le jeu, le profil ne décide que de l'ordre des cartes.`;
}
/**
 * Ce que vaut une catégorie pour le profil en place : 3 passe devant, 0 ne
 * sort pas. Une catégorie que la table ne nomme pas garde la place qu'elle
 * avait avant le profil — et tant que le questionnaire n'a pas de réponse,
 * c'est le cas de toutes.
 * @param {string} cat clé de `PROFILS.cats`, ou '' pour « sans catégorie »
 * @returns {number} 0 à 4
 */
/** @param {string[]} [focus] liste de focus à supposer, celle du profil par défaut */
export function poidsCat(cat, focus){
  if(!cat) return PROFILS.neutre;
  const pr = S.profil, mis = focus || pr.focus;
  /* La mise à l'abri ne se pondère pas, elle se place : chez qui passe peu,
     elle passe devant tout le reste. */
  if(cat === 'abri') return PROFILS.abri[pr.activite] || 3;
  let w = (PROFILS.poids[pr.style] || {})[cat];
  if(w == null) return PROFILS.neutre;
  if(cat === 'expo' && PROFILS.expo != null) return PROFILS.expo;
  /* Un focus coché donne ses points (ENH-454), +2 par défaut : une fois, pas
     une fois par focus qui le réclame. Le plus fort l'emporte. */
  const lesSiens = mis.filter(f => (PROFILS.focus[f] || {cats:[]}).cats.indexOf(cat) >= 0);
  if(lesSiens.length) w = focus ? Math.min(3, w + 2) : Math.max(...lesSiens.map(pointsDe));
  const cap = (PROFILS.plafonds[pr.activite] || {})[cat];
  return cap == null ? w : Math.min(w, cap);
}
/* Un focus qui ne peut rien remonter doit le dire. Pour un explorateur, cocher
   « Expéditions » n'ajoute rien : sa catégorie vaut déjà 3 pour ce style, et le
   +2 est plafonné là. Même chose sous « Peu présent », où un plafond d'activité
   retient la catégorie plus bas que le focus ne la pousserait. Une case qui ne
   peut pas agir et qui n'en dit rien est un mensonge par omission — c'est ce
   que le joueur a trouvé en la cochant, et en ne voyant rien bouger. */
/** @returns {boolean} vrai si cocher ce focus ne changerait aucun poids. */
export function focusInerte(k){
  const f = PROFILS.focus[k]; if(!f) return false;
  const sans = S.profil.focus.filter(x => x !== k), avec = sans.concat(k);
  return f.cats.every(c => poidsCat(c, sans) === poidsCat(c, avec));
}
/** La catégorie d'une carte du plan, '' quand elle sert tous les styles. */
export function catActe(a){
  const t = PROFILS.actes;
  if(a.kind === 'b') return t.bat[a.k] || '';
  if(a.kind === 't') return t.tech[a.k] || '';
  // Un chantier vaut ce qu'il sort : c'est le vaisseau qui décide, pas la file.
  if(a.kind === 'shipbuild') return t.vaisseaux[Object.keys(a.ships || {})[0]] || '';
  return t.kinds[a.kind] || '';
}
/** La catégorie d'une carte à faire : sa rubrique, sauf les quelques exceptions. */
export function catMission(m){ return PROFILS.missions.id[m.id] || PROFILS.missions.q[m.q] || ''; }
/** Le profil en une ligne : « Turtle · Collecteur · Régulier · + Expéditions ». */
export function profilLigne(){
  const p = S.profil, st = PROFILS.styles[p.style];
  if(!st) return '';
  // Le nom court quand il existe : la ligne doit rester une ligne.
  const f = p.focus.filter(k => pointsDe(k) > 0).map(k => PROFILS.focus[k].court || PROFILS.focus[k].n);
  return [st.n, PROFILS.classes[classeVoulue()], PROFILS.activites[p.activite].n]
    .concat(f.length ? '+ ' + f.join(', ') : []).join(' · ');
}
/**
 * ENH-239 : la question du mode mineur. Elle vit à côté du profil plutôt que
 * dans le questionnaire : elle ne pèse pas les cartes, elle dit quelle flotte
 * garder, et elle se change sans refaire les trois réponses.
 */
export function profilFlotteHtml(){
  return `<label class="ligne-interrupteur"><input type="checkbox" class="interrupteur" data-pflotte="1" ${S.profil.flotteExpo ? 'checked' : ''}><span>Ma flotte de combat ne sert qu'à mes expéditions <b>(mode mineur)</b> ${infoBulle('Coché, le copilote ne garde que les kits d\'expédition, la soute, les sondes et les outils : le reste est du surplus, à brûler en remplissage d\'expédition ou à vendre au ferrailleur (Outils › Flotte).')}</span></label>`;
}
/* Ce que le profil fait vraiment, derrière le ⓘ de sa ligne : la ligne dit
   « Mineur · Collecteur · Très actif », la bulle dit ce que chacun pousse et
   le poids qui en sort, catégorie par catégorie — celui que le plan applique
   (`poidsCat`), focus et plafonds compris. Des <span> seulement : la bulle se
   pose dans une ligne de texte, où un <p> fermerait la ligne avant elle. */
/** @returns {string} le détail du profil, en HTML, '' tant qu'il n'est pas posé. */
export function profilAideHtml(){
  const p = S.profil, st = PROFILS.styles[p.style], act = PROFILS.activites[p.activite];
  if(!st || !act) return '';
  const cl = classeVoulue(), base = PROFILS.poids[p.style] || {};
  const pousses = new Set(p.focus.flatMap(k => (PROFILS.focus[k] || {cats:[]}).cats));
  const ligne = (n, w, plus) => `<span class="pp-l"><span>${esc(n)}${plus ? ` <span class="pp-plus">${plus}</span>` : ''}</span><span class="pp-w" aria-label="${w} sur 3">${'●'.repeat(Math.min(w, 3))}${'○'.repeat(Math.max(0, 3 - w))}</span></span>`;
  const cats = Object.entries(PROFILS.cats).map(([c, n]) => {
    const w = poidsCat(c), b = base[c] == null ? PROFILS.neutre : base[c];
    const plus = w > b ? 'focus' : w < b ? 'plafonné' : '';
    return ligne(n, w, plus);
  }).join('');
  return `<span class="pp-t">Style ${esc(st.n)}</span><span class="pp-d">${esc(st.aide)}</span>`
    + `<span class="pp-t">Classe ${esc(PROFILS.classes[cl] || cl)}</span><span class="pp-d">${p.classe ? 'Choisie par toi.' : 'Celle que ton style conseille.'}</span>`
    + `<span class="pp-t">${esc(act.n)}</span><span class="pp-d">${esc(act.aide)}</span>`
    + `<span class="pp-t">Ce qui passe devant</span><span class="pp-g">${cats}${ligne('Mise à l\'abri', Math.min(3, poidsCat('abri')), poidsCat('abri') > 3 ? 'avant tout' : '')}</span>`
    + `<span class="pp-d">0 : la carte ne sort pas ; 3 : prioritaire. Un focus ajoute 2 à ses catégories, jusqu'à 3, sans remplacer ton style${pousses.size ? '' : ' ; tu n\'en as coché aucun'}. Les poids sont dans <code>profils.js</code>.</span>`;
}
/* ENH-459 : une ligne par case, un curseur à quatre crans, sans case à
   cocher : déplacer le curseur, c'est cocher. Le cran du style (ce que la case
   donne quand on n'y touche pas) est souligné. */
export const NIVEAUX_PROFIL = ['Non', 'Un peu', 'Oui', 'À fond'];
/** Le poids que le style seul donne à une case, 0 à 3. */
export function niveauDuStyle(k){
  const f = PROFILS.focus[k]; if(!f) return 0;
  const sans = S.profil.focus.filter(x => x !== k);
  return Math.min(3, Math.max(...f.cats.map(c => poidsCat(c, sans))));
}
/** Le niveau posé par le joueur, null quand la case suit le style. */
export function niveauPose(k){ return S.profil.focus.includes(k) ? pointsDe(k) : null; }
/* Les cases qui décident d'une place dans le plan (recherche, formes de vie,
   `placeProfil`) se posent toujours : « comme le style » n'y veut pas dire la
   même chose qu'un niveau choisi. Les autres reviennent au style sur son cran,
   où le poids est le même. */
const PLACE = new Set(['recherche', 'lf']);
/** Pose le niveau d'une case depuis le curseur. */
export function poseNiveau(k, n){
  if(!profilConnu(PROFILS.focus, k) || ![0, 1, 2, 3].includes(n)) return false;
  const f = new Set(S.profil.focus), pts = Object.assign({}, S.profil.points);
  if(!PLACE.has(k) && n === niveauDuStyle(k)){ f.delete(k); delete pts[k]; }
  else { f.add(k); pts[k] = n; }
  S.profil.focus = [...f]; S.profil.points = pts;
  return true;
}
/** Les cases du profil, une ligne chacune, un curseur par ligne. */
export function profilFocusHtml(){
  return `<div class="niveaux">${Object.entries(PROFILS.focus).map(([k, f]) => {
    const pose = niveauPose(k), st = niveauDuStyle(k);
    const n = pose == null ? (k === 'lf' ? 0 : st) : pose;
    return `<div class="niv-l${pose == null ? '' : ' pose'}"><span class="niv-n">${esc(f.n)} <b class="niv-v">${NIVEAUX_PROFIL[n]}</b></span>`
      + `<span class="niv-c"><input type="range" min="0" max="3" step="1" value="${n}" data-pniv="${k}" aria-label="${esc(f.n)}" aria-valuetext="${NIVEAUX_PROFIL[n]}">`
      + `<span class="niv-crans">${NIVEAUX_PROFIL.map((t, i) => `<span${i === st ? ' class="style" title="Ce que ton style donne sans réglage"' : ''}${i === n ? ' aria-current="true"' : ''}>${t}</span>`).join('')}</span></span></div>`;
  }).join('')}</div>`;
}
/* Trois questions, une par écran : la deuxième dépend de la première, puisque
   la classe conseillée n'existe qu'une fois le style choisi. L'assistant
   s'ouvre tant que la réponse manque, et « Refaire le questionnaire » le
   relance avec les réponses en place — un clic change un choix, pas trois. */
export let profilEtape = 0;
/* Un import ne se réassigne pas : les clics du questionnaire passent par ici. */
export function poseProfilEtape(v){ profilEtape = v; }
