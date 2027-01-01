/* ---------- les gabarits de carte ----------
   La revue des cartes (2026-12-02, ENH-324) a compté treize formes de carte
   pour dire trois choses : fais ceci (A), voici un problème et ses remèdes
   (B), voici où en est un chantier (C). Le niveau s'y disait de quatre
   façons, la planète y revenait trois fois, les boutons changeaient de place
   d'une carte à l'autre. Ces briques fixent une seule grammaire :
   - le niveau colore le liseré gauche, et se dit d'un mot en tête du
     sur-titre (la couleur seule ne se lit pas par tous) ;
   - les boutons sont en haut à droite, le principal en premier ;
   - le titre dit quoi, une ligne de faits dit combien et quand ;
   - le reste se lit derrière le ⓘ.
   L'élément qui porte la carte (son `<li>`, son lien vers le jeu) reste à
   l'appelant : chaque liste garde ses attributs et ses écoutes. */
import { fmt, fmtLigne, fmtPlancher } from '../core/format.js';

/* Un seul vocabulaire de niveau dans tout le panneau : celui des règles du
   moteur. « Urgent » ici et « Critique » là se liraient comme deux échelles. */
export const SEV_LABEL = {bad:'Critique', warn:'Important', info:'Conseil', good:'Prêt'};
/** Les niveaux qui ont un liseré : un autre code ne colore rien. */
const NIVEAUX_CARTE = new Set(['bad', 'warn', 'info', 'good']);
/** L'attribut qui pose la couleur du liseré sur l'élément de la carte. */
export function gabNiv(sev){ return NIVEAUX_CARTE.has(sev) ? ` data-niv="${sev}"` : ''; }
/** Le mot du niveau, en tête du sur-titre. */
export function gabNiveau(sev){ return NIVEAUX_CARTE.has(sev) ? `<span class="pill ${sev}">${SEV_LABEL[sev]}</span> ` : ''; }
/**
 * Un coût en puces étiquetées : « M 240 k · C 180 k · D 24 k ». Trois chiffres
 * nus ne se distinguaient que par leur couleur. Une ressource à zéro se tait.
 * @param {number[]} c métal, cristal, deutérium
 */
export function gabPuces(c){
  if(!c) return '';
  const p = [['m', 'M'], ['c', 'C'], ['d', 'D']].map(([k, l], j) => c[j] > 0 ? `<span class="c-${k}">${l} ${fmt(c[j])}</span>` : '').filter(Boolean);
  return p.length ? `<span class="puces">${p.join('')}</span>` : '';
}
/**
 * Gabarits A et B : une carte d'action, ou un constat suivi de ses remèdes.
 * @param {object} o
 * @param {string} [o.sev] bad, warn, info, good
 * @param {string} [o.sur] le sur-titre, en HTML déjà échappé (domaine, verbe)
 * @param {string} o.titre le titre, en HTML déjà échappé
 * @param {string} [o.faits] la ligne de faits, en HTML déjà échappé
 * @param {string} [o.wi] le bouton ⓘ (whyParts)
 * @param {string} [o.wb] le texte qu'il ouvre (whyParts)
 * @param {string} [o.boutons] les boutons, en haut à droite
 * @param {string[]} [o.remedes] les lignes de remède (gabRemede)
 */
export function gabCarte(o){
  return `<div class="c-tete"><span class="c-sur">${gabNiveau(o.sev)}${o.sur || ''}${o.wi || ''}</span>${o.boutons ? `<span class="c-bt">${o.boutons}</span>` : ''}</div>`
    + `<div class="c-titre">${o.titre}</div>`
    + (o.faits ? `<div class="c-faits">${o.faits}</div>` : '')
    + (o.remedes || []).join('')
    + (o.wb || '');
}
/* ENH-705 : la carte d'À faire sur deux lignes (maquette choisie par
   Wilfried, 2026-12-23) : le geste, puis pour quoi et quand. Tout le reste se
   lit derrière le ⓘ, en colonnes titrées plutôt qu'en phrases. */
const RES_CARTE = [['c-m', 'métal'], ['c-c', 'cristal'], ['c-d', 'deut']];
/**
 * Des ressources arrondies et à leur couleur, le montant exact au survol :
 * « 6,3 M métal · 1,8 M cristal ». La page du jeu, elle, reçoit l'exact.
 * @param {number[]} c métal, cristal, deutérium
 * @returns {string} HTML, vide sans ressource
 */
export function gabMontants(c){
  return RES_CARTE.map(([k, nom], j) => c && c[j] > 0 ? `<span class="${k}" title="${fmtLigne(c[j])}">${fmtPlancher(c[j])} ${nom}</span>` : '').filter(Boolean).join(' · ');
}
/** La majuscule d'une phrase, même quand elle commence par une balise. */
export function gabMajus(html){ return String(html).replace(/^((?:<[^>]*>|\s)*)(\p{Ll})/u, (_, t, l) => t + l.toUpperCase()); }
/**
 * Une carte à faire en deux lignes.
 * @param {{sev?:string, titre:string, ligne?:string[], wi?:string, wb?:string, boutons?:string, remedes?:string[]}} o
 *   HTML déjà échappé ; `ligne` : les morceaux de la seconde ligne, vides omis
 */
export function gabDuo(o){
  /* Le mot du niveau ne se garde que pour ce qui presse : « Conseil » sur
     chaque carte ne triait rien. */
  const niv = o.sev === 'bad' || o.sev === 'warn' ? gabNiveau(o.sev) : '';
  const ligne = gabMajus((o.ligne || []).filter(Boolean).join(' · '));
  return `<div class="c-duo"><div class="c-corps"><div class="c-titre">${gabMajus(o.titre)}</div>`
    + (niv || ligne || o.wi ? `<div class="c-sous">${niv}${ligne}${o.wi ? '\u00a0' + o.wi : ''}</div>` : '')
    + `</div>${o.boutons ? `<span class="c-bt">${o.boutons}</span>` : ''}</div>`
    + (o.remedes || []).join('') + (o.wb || '');
}
/**
 * Le détail d'une carte, en colonnes titrées.
 * @param {Array<[string, string]>} cols titre et valeur, HTML déjà échappé ; une valeur vide se tait
 */
export function gabColonnes(cols){
  const c = (cols || []).filter(x => x && x[1]);
  return c.length ? `<dl class="c-cols">${c.map(([t, v]) => `<div><dt>${t}</dt><dd>${gabMajus(v)}</dd></div>`).join('')}</dl>` : '';
}
/**
 * Une ligne de remède du gabarit B : à plat sous le constat, jamais une carte
 * dans la carte. Un bouton à droite, sur la même ligne que ce qu'il fait.
 * Le verbe (Dépenser, Envoyer, Agrandir) se lit en tête quand la carte offre
 * plusieurs remèdes ; seul, une flèche suffit.
 * @param {{objet: string, verbe?: string, faits?: string, bouton?: string, wi?: string, wb?: string, etat?: string}} r
 *   HTML déjà échappé ; `wi`/`wb` : le ⓘ du remède et ce qu'il ouvre ; `etat` : une ligne d'état sous le remède
 */
export function gabRemede(r){
  return `<div class="c-rem">${r.verbe ? `<span class="c-verbe">${r.verbe}</span>` : '<span class="fl" aria-hidden="true">→</span>'}<span class="c-objet">${r.objet}${r.wi || ''}${r.faits ? `<span class="c-faits">${r.faits}</span>` : ''}</span>${r.bouton || ''}</div>${r.etat || ''}${r.wb || ''}`;
}
/**
 * Gabarit C : une ligne d'état. Le nom, l'échéance alignée à droite, le ⓘ ;
 * ce qui manque et pourquoi se lisent dedans.
 * @param {{nom: string, echeance?: string, wi?: string, wb?: string, boutons?: string}} o HTML déjà échappé
 */
export function gabLigne(o){
  return `<div class="c-ligne"><span class="c-nom">${o.nom}${o.wi || ''}</span>${o.echeance ? `<span class="c-ech">${o.echeance}</span>` : ''}${o.boutons ? `<span class="c-bt">${o.boutons}</span>` : ''}</div>${o.wb || ''}`;
}
/* ENH-491 : viser un bouton de 40 pixels dans une carte qui en fait 300
   ratait souvent ; Wilfried veut que toute la carte agisse. Ce qui ne doit pas
   faire agir la carte : un bouton ou un lien (Non, Fait, Lancé, ⓘ, pastilles
   à recopier gardent leur rôle seul), un champ, un volet, et le texte du ⓘ,
   qu'on ouvre pour le lire. */
const PAS_LA_CARTE = 'button, a, summary, input, select, label, .why, .infob';
/**
 * Le bouton qu'un clic sur le corps d'une carte doit faire jouer : celui de
 * la ligne de remède cliquée, sinon le premier de la carte (le principal est
 * en premier, en haut à droite). Seuls les boutons `data-prep` comptent : ils
 * ouvrent une page du jeu, ce que le joueur attend d'un clic sur la carte ;
 * « Lancé » ou « Non » changent l'état et ne se déclenchent jamais par surprise.
 * Une carte qui porte son propre lien (`data-go`) le garde.
 * @param {Element} cible l'élément cliqué
 * @returns {Element|null}
 */
export function boutonDeCarte(cible){
  if(!cible || !cible.closest || cible.closest(PAS_LA_CARTE)) return null;
  const rem = cible.closest('.c-rem'), dansRem = rem && rem.querySelector('[data-prep]');
  if(dansRem) return dansRem;
  if(cible.closest('[data-go]')) return null;
  const li = cible.closest('li[data-niv], .acts > li, .advice > li');
  if(!li) return null;
  return boutonsDe(li)[0] || null;
}
/** Les boutons d'action d'une carte ; ceux rangés derrière le ⓘ se lisent, ils ne comptent pas. */
function boutonsDe(li){ return [...li.querySelectorAll('[data-prep]')].filter(b => !b.closest('.why')); }
/**
 * La carte à jouer quand le joueur clique la ligne repliée d'une planète
 * (ENH-713) : déplier pour cliquer ensuite la seule carte dessous coûtait deux
 * clics par geste. Dès qu'il y a un choix à faire (plusieurs cartes, ou une
 * carte à plusieurs remèdes), la ligne se déplie : on ne choisit pas pour lui.
 * @param {Element} cible l'élément cliqué
 * @param {boolean} [clavier] clic venu d'Entrée ou d'Espace : le « + » ne
 *   s'atteint pas au clavier, la touche doit donc garder le dépli
 * @returns {Element|null} null : la ligne se déplie ou se replie comme d'habitude
 */
export function carteUnique(cible, clavier){
  const sm = !clavier && cible && cible.closest && cible.closest('summary');
  if(!sm || cible.closest('.pl-plus')) return null;
  const ligne = sm.closest('.pl-onglet');
  return !ligne || ligne.open ? null : seuleCarteDe(ligne);
}
/**
 * La carte à jouer quand le joueur choisit une planète sur la page Plan, par
 * sa pastille ou dans la liste ▾ (ENH-764). Les flèches ‹ › n'ouvrent rien :
 * elles traversent des planètes que le joueur n'a pas choisies.
 * @param {Element} bouton le bouton `data-defpl` cliqué
 * @returns {Element|null} null : la planète s'affiche, rien ne s'ouvre
 */
export function carteDuChoix(bouton){
  const id = bouton.dataset.defpl, page = bouton.closest('.plan-pl');
  if(!page || bouton.closest('.defnav-ar')) return null;
  const sm = [...page.querySelectorAll('.pl-onglet > summary')].find(x => x.dataset.fold === 'maintenant:' + id);
  return sm ? seuleCarteDe(sm.parentElement) : null;
}
/** La seule carte d'À faire d'une ligne de planète, si elle n'offre qu'une action. */
function seuleCarteDe(ligne){
  const sec = ligne.querySelector('[data-sec="afaire"]'), cartes = sec ? sec.querySelectorAll('.advice > li') : [];
  if(cartes.length !== 1) return null;
  return cartes[0].closest('[data-go]') || boutonsDe(cartes[0]).length === 1 ? cartes[0] : null;
}
