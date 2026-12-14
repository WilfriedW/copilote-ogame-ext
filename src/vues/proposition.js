/* ---------- l'ordre proposé des cibles (ENH-589) ----------
   Option « Une cible à la fois » allumée, chaque cible posée fait proposer un
   ordre : la planète qui peut lancer la première en tête, puis les suivantes,
   avec leurs dates. Le copilote propose, le joueur choisit : rien ne se
   réordonne seul. Option coupée, la même comparaison se demande d'un clic
   dans Prévu.

   Le calcul (deux plans simulés) part hors du dessin, dans un minuteur : le
   panneau montre d'abord « le copilote compare », puis la liste. */
import { S } from '../core/etat.js';
import { esc, planetRef, planetTag } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { prioCle, prioOrdonne } from '../plan/priorites.js';
import { proposeOrdre, nomCible } from '../plan/ordre-cibles.js';
import { render } from '../../app.js';

/* Les clés des cibles déjà vues : une clé nouvelle, c'est une cible posée. */
let ciblesVues = null;
/* La proposition en cours : null, {etat:'calcul'} ou {etat:'pret', ...}. */
let propOrdre = null;

const clesPosees = () => (Array.isArray(S.prio) ? S.prio : []).filter(e => e && Number.isInteger(e.lvl) && e.lvl > 0).map(prioCle);

/**
 * À chaque dessin d'un bloc de cibles : repère une cible posée depuis le
 * dernier dessin et, option allumée, lance la proposition. Une cible retirée
 * rend la proposition caduque.
 */
export function veilleCibles(){
  const cles = clesPosees();
  if(ciblesVues === null){ ciblesVues = new Set(cles); return; }
  const neuve = cles.some(c => !ciblesVues.has(c)), retiree = [...ciblesVues].some(c => !cles.includes(c));
  ciblesVues = new Set(cles);
  if(retiree && propOrdre) propOrdre = null;
  if(neuve && S.day.uneCible && cles.length > 1) compareOrdres();
}

/** Lance la comparaison hors du dessin, puis redessine. */
export function compareOrdres(){
  if(propOrdre && propOrdre.etat === 'calcul') return;
  propOrdre = {etat:'calcul'};
  setTimeout(() => {
    try{ propOrdre = Object.assign({etat:'pret'}, proposeOrdre()); }catch(e){ propOrdre = null; }
    render();
  }, 30);
}

/** « Appliquer cet ordre » : l'ordre proposé devient celui des cibles. */
export function appliqueOrdre(){
  if(propOrdre && propOrdre.etat === 'pret') prioOrdonne(propOrdre.ordre);
  propOrdre = null;
}
/** « Garder le mien » : la proposition se ferme, rien ne change. */
export function fermeOrdre(){ propOrdre = null; }

const quandOrdre = t => t == null ? 'au-delà du prévisionnel' : formatTime(t);

/**
 * Le bloc de la proposition, vide quandOrdre il n'y en a pas.
 * @returns {string}
 */
export function propositionHtml(){
  if(!propOrdre) return '';
  if(propOrdre.etat === 'calcul') return `<div class="card proposition"><p class="note">Le copilote compare l'ordre de tes cibles…</p></div>`;
  const lignes = propOrdre.lignes.map((l, i) => {
    const c = l.cible, p = S.planets[c.p];
    const lance = l.enCours ? 'en cours' : `lancement ${quandOrdre(l.lancement)}`;
    const avant = propOrdre.change && l.finActuelle !== l.fin ? ` <span class="note">(dans ton ordre : ${quandOrdre(l.finActuelle)})</span>` : '';
    return `<div><b>${i + 1}.</b> ${p ? planetTag(planetRef(p)) : ''} ${esc(nomCible(c))} · ${lance} · prête ${quandOrdre(l.fin)}${avant}</div>`;
  }).join('');
  const ecarts = propOrdre.lignes.filter(l => l.fin != null && l.finActuelle != null).map(l => l.finActuelle - l.fin);
  const gainH = ecarts.length ? ecarts.reduce((a, b) => a + b, 0) / ecarts.length / 3600e3 : 0;
  const tete = propOrdre.change
    ? `<p class="note">Une cible à la fois, la plus proche d'être payée d'abord.${Math.abs(gainH) >= .1 ? ` En moyenne, tes cibles finissent ${Math.abs(gainH).toFixed(1).replace('.', ',')} h ${gainH > 0 ? 'plus tôt' : 'plus tard'} qu'avec ton ordre.` : ''}</p>`
    : `<p class="note">Ton ordre est déjà celui que le copilote conseille.</p>`;
  const boutons = propOrdre.change
    ? `<button class="btn sm" data-ordre-applique="1">Appliquer cet ordre</button> <button class="btn sm ghost" data-ordre-ferme="1">Garder le mien</button>`
    : `<button class="btn sm ghost" data-ordre-ferme="1">OK</button>`;
  return `<div class="card proposition"><b>Ordre proposé</b>${tete}<div class="ordre-cibles">${lignes}</div><div class="row">${boutons}</div></div>`;
}
