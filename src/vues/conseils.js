/* ---------- les conseils ----------
   Une ligne du moteur de règles que le plan ne sert pas déjà par une carte
   (`conseilLignes`, src/plan/a-faire.js), en carte. La page Plan choisit
   celles qui se montrent (`conseilUtile`, ENH-678).

   Module des vues (issue #49), calé sur l'issue #16. Il emprunte encore à app.js
   ce qui n'a pas de module : ce cycle-là est toléré tant qu'app.js existe, et
   rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { esc } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { planetById } from '../core/planetes.js';
import { DOMAINES, ignKey, statutPill } from '../regles/moteur.js';
import { goAttr, conseilUrl } from '../jeu/liens.js';
import { whyParts, detailCarte } from './carte-action.js';
import { gabDuo, gabMontants, gabRemede, gabLigne, gabPuces, gabNiv, gabNiveau } from './carte.js';
import { conseilPayable, conseilAFaire, conseilFaisable, conseilFileOccupee } from '../plan/a-faire.js';
import { retardTexte, cleQuandMeme } from '../plan/declasse.js';

/**
 * Le bouton qui écarte un constat : « Non », comme les cartes du plan. Il
 * masque jusqu'à ce que la situation change, ou le délai des Réglages.
 * @param {string} cle ignKey du constat
 */
export function ignBouton(cle){
  return `<button class="btn sm ghost" data-ign="${esc(cle)}" title="Ne plus proposer ça tant que la situation ne change pas : se remet depuis Mis de côté">Non</button>`;
}
/**
 * Une ligne du moteur de règles, en carte.
 * @param {Object} l une ligne de conseilLignes
 * @param {boolean} avecPlanete nommer la planète dans l'en-tête ; sinon la
 *   carte se lit sous elle, et ne la redit pas
 */
export function conseilHtml(l, avecPlanete){
  const p = planetById(l.pid);
  const prix = l.cost;
  /* ISS-553 : la file prise, « payable maintenant » envoyait vers un bouton
     que le jeu refuse ; la ligne dit quand elle se libère. */
  const occupee = prix ? conseilFileOccupee(l) : 0;
  const payable = prix ? ` <span class="note">${occupee ? `file occupée jusqu'à ${formatTime(occupee)}` : conseilPayable(l) ? 'payable maintenant' : 'pas encore payable'}</span>` : '';
  const tete = [l.domaine ? DOMAINES[l.domaine] || l.domaine : '', avecPlanete && p && S.planets.length > 1 ? p.name : ''].filter(Boolean).join(' · ');
  /* Plus de lien « source » : il menait presque toujours au même article du
     wiki, et la carte dit déjà quoi faire et où. */
  /* « Scanner » ouvre la page à relire, d'un clic du joueur, comme toutes les
     cartes : le copilote ne navigue jamais seul. */
  const boutons = `${l.vars && l.vars.url ? `<button class="btn sm" data-prep="${esc(l.vars.url)}">Scanner</button>` : ''}`
    + `${l.regle ? ignBouton(ignKey(l)) : ''}`;
  /* ENH-324 (revue des cartes) : le remède se lit à plat sous le constat, le
     coût en puces étiquetées. ISS-368 : sans bouton « Ouvrir » — la carte
     entière mène déjà au jeu (ENH-291), le bouton ne faisait que la répéter. */
  const remede = l.action ? gabRemede({objet:`<b>${esc(l.action)}</b>`, faits:prix ? gabPuces(prix) + payable : ''}) : '';
  const titre = `${esc(avecPlanete || !p ? l.what : l.what.replace(` sur ${p.name}`, ''))}${statutPill(l.statut)}`;
  // l'état ouvert ou fermé du ⓘ suit le conseil, comme son « Ignorer »
  const cle = l.regle ? ignKey(l) : '';
  /* Une ligne sans geste possible se lit en retrait, en une ligne (gabarit C) :
     elle ne compte pas, sa raison et son remède attendent derrière le ⓘ. */
  if(!conseilAFaire(l)){
    let [wi, wb] = whyParts([l.why || (remede ? 'Quand il deviendra possible :' : '')], cle, {complet:true});
    if(remede && wb) wb = wb.replace(/<\/div>$/, remede + '</div>');
    /* ENH-447 : déclassée, la ligne dit ce qu'elle coûterait à la cible, et
       se fait quand même d'un clic. */
    const retard = l.retarde ? ` <span class="note retarde">· ${esc(retardTexte(l.retarde))}</span>` : '';
    const quand = l.retarde ? `<button class="btn sm ghost" data-quand-meme="${esc(cleQuandMeme(l))}" title="La remet à sa place pour aujourd'hui">Quand même</button>` : '';
    return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)} class="pour-info${l.retarde ? ' declassee' : ''}" title="${l.retarde ? 'Déclassée : elle prendrait sur ce que la planète réserve pour sa cible.' : conseilFaisable(l) ? 'Un conseil : faisable maintenant, sans urgence.' : 'À préparer : pas encore faisable, cette ligne ne compte pas.'}">`
      + gabLigne({nom:`${gabNiveau(l.sev)}${tete ? `<span class="note">${esc(tete)}</span> ` : ''}${titre}${retard}`, wi, wb, boutons:quand + boutons}) + `</li>`;
  }
  /* Le geste d'abord, le constat dessous ; la raison derrière le ⓘ. */
  const constat = titre, prixCourt = prix ? gabMontants(prix) + payable : '';
  const [wi, wb] = detailCarte(cle || 'conseil:' + l.what, {dit:[l.why]});
  return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)}>`
    + gabDuo({sev:l.sev, titre:l.action ? esc(l.action) : constat, ligne:[tete ? esc(tete) : '', l.action ? constat : '', prixCourt], wi, wb, boutons}) + `</li>`;
}
