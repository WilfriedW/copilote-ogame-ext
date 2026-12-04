/* ---------- les conseils ----------
   Le bloc des conseils d'Aujourd'hui : les constats du moteur que le plan ne
   sert pas déjà par une carte (`conseilLignes`, src/plan/a-faire.js), leur rendu (`conseilHtml`,
   `conseilsHtml`) et la planète ouverte dans le jeu, qui passe en tête.

   Module des vues (issue #49), calé sur l'issue #16. Il emprunte encore à app.js
   ce qui n'a pas de module : ce cycle-là est toléré tant qu'app.js existe, et
   rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { esc } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { planetById } from '../core/planetes.js';
import { meteoVoit } from '../meteo.js';
import {
  NIVEAUX, NIVEAU_SEV, DOMAINES, ignKey, statutPill
} from '../regles/moteur.js';
import { goAttr, conseilUrl } from '../jeu/liens.js';
import { whyParts } from './carte-action.js';
import { gabCarte, gabRemede, gabLigne, gabPuces, gabNiv, gabNiveau, SEV_LABEL } from './carte.js';
import { fold, lignePlanete, plierTout } from './navigation.js';
import { conseilLignes, conseilPayable, conseilAFaire } from '../plan/a-faire.js';
import { planetesEnOrdre } from './ordre-planetes.js';

/* ---------- les règles du moteur : le bloc des conseils ---------- */
/** La planète ouverte dans le jeu : `S.cur` est le gid que chaque instantané reprend. */
function planeteOuverte(){
  const ps = S.planets || [];
  return ps.find(p => S.cur != null && p.gid != null && String(p.gid) === String(S.cur)) || ps[0] || null;
}
function conseilHtml(l, avecPlanete){
  const p = planetById(l.pid);
  const prix = l.cost;
  const payable = prix ? ` <span class="note">${conseilPayable(l) ? 'payable maintenant' : 'pas encore payable'}</span>` : '';
  const tete = [l.domaine ? DOMAINES[l.domaine] || l.domaine : '', avecPlanete && p && S.planets.length > 1 ? p.name : ''].filter(Boolean).join(' · ');
  /* Plus de lien « source » : il menait presque toujours au même article du
     wiki, et la carte dit déjà quoi faire et où. */
  /* « Scanner » ouvre la page à relire, d'un clic du joueur, comme toutes les
     cartes : le copilote ne navigue jamais seul. */
  const boutons = `${l.vars && l.vars.url ? `<button class="btn sm" data-prep="${esc(l.vars.url)}">Scanner</button>` : ''}`
    + `${l.regle ? `<button class="btn sm ghost" data-ign="${esc(ignKey(l))}" title="Masqué jusqu'à ce que la situation change, ou 24 h">Ignorer</button>` : ''}`;
  /* ENH-324 (revue des cartes) : le remède se lit à plat sous le constat, le
     coût en puces étiquetées. ISS-368 : sans bouton « Ouvrir » — la carte
     entière mène déjà au jeu (ENH-291), le bouton ne faisait que la répéter. */
  const remede = l.action ? gabRemede({objet:`<b>${esc(l.action)}</b>`, faits:prix ? gabPuces(prix) + payable : ''}) : '';
  const titre = `${esc(l.what)}${statutPill(l.statut)}`;
  // l'état ouvert ou fermé du ⓘ suit le conseil, comme son « Ignorer »
  const cle = l.regle ? ignKey(l) : '';
  /* ENH-335 : déjà lancé, la ligne dit ce qui tourne et quand il finit,
     comme « Déjà en cours » de Maintenant. Rien à faire, rien ne compte, rien
     à ignorer : elle part d'elle-même à la fin du chantier. */
  if(l.enCours){
    const [wi, wb] = whyParts([l.why], cle, {complet:true});
    return `<li${goAttr(conseilUrl(l))}${gabNiv('good')} class="en-cours" title="Déjà lancé : cette ligne ne compte pas.">`
      + gabLigne({nom:`<span class="pill good">En cours</span> ${esc(l.enCours.what)} <span class="note">· ${titre}</span>`, echeance:`fin ${formatTime(l.enCours.end)}`, wi, wb}) + `</li>`;
  }
  /* Une ligne sans geste possible se lit en retrait, en une ligne (gabarit C) :
     elle ne compte pas, sa raison et son remède attendent derrière le ⓘ. */
  if(!conseilAFaire(l)){
    let [wi, wb] = whyParts([l.why || (remede ? 'Quand il deviendra possible :' : '')], cle, {complet:true});
    if(remede && wb) wb = wb.replace(/<\/div>$/, remede + '</div>');
    return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)} class="pour-info" title="Pour info : rien à faire maintenant, cette ligne ne compte pas.">`
      + gabLigne({nom:`${gabNiveau(l.sev)}${tete ? `<span class="note">${esc(tete)}</span> ` : ''}${titre}`, wi, wb, boutons}) + `</li>`;
  }
  /* La raison tient en une phrase sur la carte ; la suite dans le ⓘ (ENH-324). */
  const [wi, wb, lead] = whyParts([l.why], cle);
  return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)}>`
    + gabCarte({sev:l.sev, sur:tete ? esc(tete) : '', titre, faits:lead ? esc(lead) : '', wi, wb, boutons, remedes:[remede]}) + `</li>`;
}
/**
 * Le bloc des conseils d'Aujourd'hui, planète par planète (ENH-279) : une
 * ligne repliable par planète, au format d'Empire, avec le nombre de ce qui
 * s'y fait maintenant ; dedans, ce qui se fait d'abord, puis ce qui se lit
 * pour information. Les filtres valent pour toutes les lignes. Rien quand il
 * n'y a rien à dire.
 */
export function conseilsHtml(plan){
  const toutes = conseilLignes(plan).filter(x => typeof meteoVoit !== 'function' || meteoVoit(x));
  if(!toutes.length) return '';
  const f = (S.ui && S.ui.cf) || {};
  const tri = toutes.filter(x => (!f.domaine || x.domaine === f.domaine) && (!f.niveau || x.niveau === f.niveau)
    && (!f.manque || x.regle === 'FDV_DATA_MISSING'));
  const sel = (k, vide, opts) => `<select data-cf="${k}" class="w-auto"><option value="">${esc(vide)}</option>${opts.map(([v, n]) => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  /* Les filtres partagent la ligne de Tout ouvrir / Tout fermer
     (demande de Wilfried, 2026-12-02) : une ligne de gagnée. */
  const filtres = `<span class="row gap-2 filtres">`
    + sel('domaine', 'Tous les domaines', Object.entries(DOMAINES))
    + sel('niveau', 'Tous les niveaux', NIVEAUX.map(n => [n, SEV_LABEL[NIVEAU_SEV[n]]]))
    + `<label class="note row gap-1"><input type="checkbox" data-cf="manque" ${f.manque ? 'checked' : ''} class="interrupteur">Données manquantes</label></span>`;
  /* Demande de Wilfried (2026-12-01) : les planètes dans l'ordre du jeu,
     partout le même. La planète ouverte ne passe plus en tête : sa ligne
     s'ouvre au relevé, c'est assez pour la trouver. */
  const ps = planetesEnOrdre().filter(p => typeof meteoVoit !== 'function' || meteoVoit({pid:p.id}));
  const lignes = ps.map(p => {
    const siennes = tri.filter(x => x.pid === p.id), faire = siennes.filter(conseilAFaire), cours = siennes.filter(x => x.enCours),
      info = siennes.filter(x => !faire.includes(x) && !cours.includes(x));
    const resume = siennes.length ? [faire.length ? `${faire.length} à faire` : '', cours.length ? `${cours.length} en cours` : '', info.length ? `${info.length} pour info` : ''].filter(Boolean).join(' · ') : 'rien à signaler';
    const corps = (faire.length ? `<ul class="advice cartes">${faire.map(x => conseilHtml(x, false)).join('')}</ul>` : '')
      + (cours.length ? `<p class="note mt-2">En cours (${cours.length})</p><ul class="advice cartes">${cours.map(x => conseilHtml(x, false)).join('')}</ul>` : '')
      + (info.length ? `<p class="note pour-info mt-2" title="Un conseil, ou rien de faisable maintenant : ces lignes ne comptent ni dans le chiffre de l'onglet ni dans la météo.">Pour info · rien à faire maintenant (${info.length})</p>`
        + `<ul class="advice cartes">${info.map(x => conseilHtml(x, false)).join('')}</ul>` : '');
    return lignePlanete({p, cle:'conseils', resume, n:faire.length, crit:faire.some(x => x.sev === 'bad'), corps});
  });
  /* Une ligne qui ne dit pas sa planète parle de l'empire entier. */
  const empire = tri.filter(x => !ps.some(p => p.id === x.pid) && !(S.planets || []).some(p => p.id === x.pid));
  if(empire.length) lignes.push(`<ul class="advice cartes mt-2">${empire.map(x => conseilHtml(x, true)).join('')}</ul>`);
  const n = toutes.filter(conseilAFaire).length;
  /* Repliable comme toute carte titrée (ENH-75) ; un critique la garde ouverte. */
  return `<details class="card pliable"${fold('alertes', true, toutes.some(x => x.sev === 'bad' && conseilAFaire(x)))}><summary data-fold="alertes">Conseils${n ? ` <span class="note">(${n})</span>` : ''}</summary>`
    + plierTout('conseils', tri.length ? ps.length : 0, filtres) + (tri.length ? lignes.join('') : '<p class="note">Aucun conseil pour ces filtres.</p>')
    + `</details>`;
}
