/* ---------- planètes et ressources à leur couleur (ENH-339) ----------
   Wilfried (2026-12-02) : « si on a le nom d'une planète dans l'application
   je veux la couleur aussi », et une couleur pour le métal, une pour le
   cristal, une pour le deutérium. Les noms et les montants sont écrits par des
   dizaines de gabarits ; les colorer un à un en oublierait. Une seule passe
   sur le texte affiché, après chaque dessin, les trouve tous.

   Elle ne touche qu'aux nœuds de texte : les attributs (title, data-*) et les
   champs (select, input, bouton) restent tels quels, et ce qui porte déjà sa
   couleur (pastille, puce M/C/D, nom en tête de ligne de planète) est sauté. */
import { S } from '../core/etat.js';
import { PLANET_COLORS } from '../core/format.js';

/** Les éléments dont le texte ne se colore pas. */
const COUL_SAUTE = new Set(['SCRIPT', 'STYLE', 'SELECT', 'OPTION', 'INPUT', 'TEXTAREA', 'BUTTON', 'CODE', 'PRE']);
const COUL_DEJA = /(^|\s)(ptag|ptag-t|c-m|c-c|c-d|c-e|res-t|plsum)(\s|$)/;
const COUL_RES = {métal:'c-m', cristal:'c-c', deutérium:'c-d', deut:'c-d'};
/* Un montant : chiffres avec leurs séparateurs (espaces fines comprises),
   un suffixe k / M / G éventuel, puis le nom de la ressource. */
const COUL_NB = '\\d[\\d\\u00a0\\u202f .,]*(?:\\s?[kMG])?';
const coulEchappe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let coulCle = '', coulRe = null, coulRang = null;
/** L'expression qui trouve noms de planète et montants, refaite seulement quand les planètes changent. */
function coulMotif(){
  const ps = S.planets || [];
  const cle = ps.map(p => p.name).join('\u0001');
  if(coulRe && cle === coulCle) return coulRe;
  coulCle = cle;
  coulRang = new Map();
  ps.forEach((p, i) => { if(p.name && !coulRang.has(p.name)) coulRang.set(p.name, i % PLANET_COLORS); });
  /* Le plus long d'abord : « C 90 13 » avant « C 90 1 ». La garde après le
     nom empêche « C 90 1 » de prendre le début de « C 90 13 ». */
  const noms = [...coulRang.keys()].sort((a, b) => b.length - a.length).map(coulEchappe);
  const pl = noms.length ? `(?<![\\p{L}\\p{N}])(${noms.join('|')})(?![\\p{L}\\p{N}])` : '(?!)';
  /* L'autre ordre, « Cristal 165 037 » : le nom d'abord. Seulement avec un
     montant d'au moins trois chiffres — « Métal 28 », c'est une mine. */
  coulRe = new RegExp(`${pl}|(${COUL_NB}\\s(?:métal|cristal|deutérium|deut))(?![\\p{L}])`
    + `|((?:[Mm]étal|[Cc]ristal|[Dd]eutérium|[Dd]eut)\\s(?:(?:\\d{1,3}(?:[\\u00a0\\u202f .]\\d{3})+|\\d{3,})(?:,\\d+)?(?:\\s?[kMG](?![\\p{L}]))?|\\d+(?:,\\d+)?\\s?[kMG](?![\\p{L}])))(?![\\p{L}\\p{N}])`, 'gu');
  return coulRe;
}
function coulSaute(el){
  for(let e = el; e && e.nodeType === 1; e = e.parentNode){
    if(COUL_SAUTE.has(e.tagName)) return true;
    if(e.className && typeof e.className === 'string' && COUL_DEJA.test(e.className)) return true;
    if(e.dataset && e.dataset.nocol != null) return true;
  }
  return false;
}
/**
 * Colore, sous `racine`, chaque nom de planète et chaque montant de ressource.
 * Sans DOM complet (tests), ne fait rien.
 * @param {Element} racine
 * @returns {number} combien de morceaux ont été colorés
 */
export function colorie(racine){
  if(!racine || typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') return 0;
  const re = coulMotif(), noeuds = [];
  const w = document.createTreeWalker(racine, 4 /* NodeFilter.SHOW_TEXT */);
  for(let n = w.nextNode(); n; n = w.nextNode()){
    if(!n.nodeValue || !n.nodeValue.trim()) continue;
    /* Le motif d'abord : la plupart des textes n'ont rien à colorer, et
       remonter leurs parents coûtait plus que lui (ISS-548). */
    re.lastIndex = 0;
    if(re.test(n.nodeValue) && !coulSaute(n.parentNode)) noeuds.push(n);
  }
  let fait = 0;
  for(const n of noeuds){
    const t = n.nodeValue, frag = document.createDocumentFragment();
    let i = 0, m;
    re.lastIndex = 0;
    while((m = re.exec(t))){
      if(m.index > i) frag.appendChild(document.createTextNode(t.slice(i, m.index)));
      const s = document.createElement('span');
      if(m[1]){ s.className = 'ptag-t'; s.style.setProperty('--pc', `var(--p${coulRang.get(m[1])})`); }
      else { const nom = (m[2] || m[3]).toLowerCase().match(/(métal|cristal|deutérium|deut)/)[1]; s.className = 'res-t ' + COUL_RES[nom]; }
      s.textContent = m[0];
      frag.appendChild(s);
      i = m.index + m[0].length;
      fait++;
    }
    if(i < t.length) frag.appendChild(document.createTextNode(t.slice(i)));
    n.parentNode.replaceChild(frag, n);
  }
  return fait;
}
/** Le même travail sur une chaîne de texte brut, pour les tests : les morceaux trouvés. */
export function colorieTexte(t){
  const re = coulMotif(), out = [];
  re.lastIndex = 0;
  let m;
  while((m = re.exec(t))) out.push(m[1] ? {planete:m[1], rang:coulRang.get(m[1])} : {res:m[2] || m[3]});
  return out;
}
