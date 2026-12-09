/* ---------- l'onglet Prévu (ENH-445) ----------
   Le chemin de chaque cible, tel que le plan simulé le prévoit sur plusieurs
   jours (`previsionnel`, ENH-444) : ses préalables, ses convois, son
   lancement, son heure de fin. Puis ce que le plan monte ensuite sans cible.
   Le joueur y voit ce que Maintenant ne montre qu'une connexion à la fois.

   Le calcul coûte plusieurs centaines de millisecondes : il ne se fait que
   quand l'onglet se montre (ou en mode empilé), jamais pour rien à chaque
   relevé. */
import { S } from '../core/etat.js';
import { B_SHORT, T } from '../core/formules.js';
import { esc, planetRef, planetTag } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { LF_NAMES } from '../formes-de-vie/cases.js';
import { previsionnel } from '../plan/journee.js';
import { prios, priosLf } from '../plan/priorites.js';
import { ETAPES } from '../plan/chemin.js';
import { previsionnelReglages } from '../regles/moteur.js';
import { chargeTexte } from './itineraire.js';
import { lignePlanete, RESUMES, fold } from './navigation.js';

/** Le nom court d'une cible : « Nanites 2 », « Technologie Ordinateur 14 ». */
function nomCible(c){
  if(c.kind === 't') return `${(T[c.k] || {}).n || c.k} ${c.lvl}`;
  if(c.kind === 'lf'){
    const p = S.planets.find(x => x.id === c.pid), v = ((p && p.lf) || {})[c.k] || {};
    return `${v.nom || v.name || LF_NAMES[c.k] || 'Forme de vie ' + c.k} ${c.lvl}`;
  }
  return `${B_SHORT[c.k] || c.k} ${c.lvl}`;
}

/** Une étape de la frise : heure, point, genre et quoi. */
function etapeHtml(e){
  const quand = e.etat === 'en cours' && e.type !== 'cible' ? 'en cours' : formatTime(e.type === 'cible' ? e.fin : e.at);
  let quoi = esc(e.quoi), sous = '';
  if(e.type === 'convoi'){
    const de = S.planets[e.de];
    quoi = `${de ? planetTag(planetRef(de)) + ' → ' : ''}${esc(chargeTexte(e.res)) || esc(e.quoi)}`;
    if(e.fin) sous = `Arrivée ${formatTime(e.fin)}`;
  }else if(e.type === 'cible') quoi = `${esc(e.quoi)} atteinte`;
  else if(e.etat === 'en cours' && e.fin) sous = `Fin ${formatTime(e.fin)}`;
  else if(e.type === 'lancer' && e.fin) sous = `Fin ${formatTime(e.fin)}`;
  else if(e.type === 'hors') sous = 'Passe avant, dans la même file';
  const cls = [e.type === 'cible' ? 'fin' : '', e.type === 'hors' ? 'hors' : '', e.etat === 'en cours' ? 'fait' : '', e.etat === 'prochaine' ? 'prochaine' : ''].filter(Boolean).join(' ');
  return `<li${cls ? ` class="${cls}"` : ''}><span class="h">${quand}</span><span class="pt"></span><span class="t"><span class="tag">${ETAPES[e.type] || e.type}</span>${quoi}${sous ? `<small>${sous}</small>` : ''}</span></li>`;
}

/** La ligne d'une cible : repliée, elle dit la cible et son heure de fin. */
function cibleHtml(c){
  const p = S.planets[c.p];
  if(!p) return '';
  const tourne = c.etapes.some(e => e.type === 'lancer' && e.etat === 'en cours');
  const pastille = c.fin == null
    ? `<span class="etat loin" title="Pas atteinte dans l'horizon du prévisionnel">au-delà de l'horizon</span>`
    : `<span class="etat ${tourne ? 'cours' : 'ok'}">${tourne ? 'en cours · ' : 'prête '}${esc(formatTime(c.fin))}</span>`;
  const corps = c.etapes.length
    ? `<ol class="chemin">${c.etapes.map(etapeHtml).join('')}</ol>`
    : `<p class="note">Rien ne part pour elle dans l'horizon : le plan ne trouve ni de quoi la payer ni de quoi la livrer.</p>`;
  return lignePlanete({p, cle:`prevu-${c.kind}-${c.k}`, resume:`${nomCible(c)} · ${c.fin == null ? 'plus tard' : formatTime(c.fin)}`, corps:pastille + corps});
}

/** « Ensuite » : ce que le plan monte hors de tout chemin, par jour. */
function ensuiteHtml(jours){
  if(!jours.length) return '';
  const lignes = jours.map(j => {
    const jour = formatTime(j.items[0].at).replace(/\s*\d{1,2}[:h]\d{2}$/, '') || 'aujourd\'hui';
    /* Le nom de la planète se colore tout seul (`colorie`, ENH-339). */
    const items = j.items.map(i => { const p = S.planets[i.p]; return `${esc(i.quoi)}${p && i.kind !== 't' ? ` (${esc(p.name)})` : ''}`; }).join(' · ');
    return `<div><span class="j">${esc(jour)}</span><span>${items}</span></div>`;
  }).join('');
  return `<details class="card ligne"${fold('prevu-ensuite', false)}><summary data-fold="prevu-ensuite" class="plsum"><b>Ensuite, le plan prévoit</b> <span class="note">sans cible posée</span></summary><div class="ensuite">${lignes}</div></details>`;
}

/**
 * Le nombre de cibles qui ont un chemin, sans rien calculer : l'onglet
 * n'existe que s'il y en a une.
 */
export function prevuResume(){
  const n = prios().length + priosLf().length;
  RESUMES.prevu = n ? {count:0, total:n, maxLevel:null, critiques:[]} : null;
  return RESUMES.prevu;
}

/**
 * Le contenu de l'onglet Prévu.
 * @returns {string}
 */
export function prevuHtml(){
  const {chemins, ensuite} = previsionnel();
  if(!chemins.length) return `<p class="note">Aucune cible pour l'instant. Dans le jeu, fais un <b>clic droit</b> sur la case d'un bâtiment, d'une recherche ou d'une forme de vie : elle devient une cible, et son chemin s'affiche ici.</p>`;
  const avecFin = chemins.filter(c => c.fin != null).length;
  return `<p class="note prev-tete">${chemins.length} cible${chemins.length > 1 ? 's' : ''}, dont ${avecFin} atteinte${avecFin > 1 ? 's' : ''} dans les ${previsionnelReglages().heures} h du prévisionnel. Les heures sont des estimations : les expéditions n'y comptent pas.</p>`
    + chemins.map(cibleHtml).join('') + ensuiteHtml(ensuite);
}
