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
import { fold, lignePlanete, plierTout, unePlanete } from './navigation.js';
import { conseilLignes, conseilPayable, conseilAFaire, conseilFileOccupee } from '../plan/a-faire.js';
import { retardTexte, cleQuandMeme } from '../plan/declasse.js';
import { planetesEnOrdre } from './ordre-planetes.js';

/* ---------- les règles du moteur : le bloc des conseils ---------- */
/** La planète ouverte dans le jeu : `S.cur` est le gid que chaque instantané reprend. */
function planeteOuverte(){
  const ps = S.planets || [];
  return ps.find(p => S.cur != null && p.gid != null && String(p.gid) === String(S.cur)) || ps[0] || null;
}
/**
 * Le bouton qui écarte un constat. « Non » dans Maintenant, comme les cartes du
 * plan ; « Ignorer » ailleurs. Les deux masquent jusqu'à ce que la situation
 * change, ou le délai des Réglages.
 * @param {string} cle ignKey du constat
 * @param {boolean} [non]
 */
export function ignBouton(cle, non){
  return non ? `<button class="btn sm ghost" data-ign="${esc(cle)}" title="Ne plus proposer ça tant que la situation ne change pas : se remet depuis De côté">Non</button>`
    : `<button class="btn sm ghost" data-ign="${esc(cle)}" title="Masqué jusqu'à ce que la situation change, ou 24 h">Ignorer</button>`;
}
/**
 * Une ligne du moteur de règles, en carte. Dans Maintenant (ENH-419), son
 * bouton s'appelle « Non » comme celui des cartes du plan, et la ligne écartée
 * se remet depuis De côté.
 * @param {Object} l une ligne de conseilLignes
 * @param {boolean} avecPlanete nommer la planète dans l'en-tête
 * @param {{non?:boolean}} [o]
 */
export function conseilHtml(l, avecPlanete, o){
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
    + `${l.regle ? ignBouton(ignKey(l), o && o.non) : ''}`;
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
    /* ENH-447 : déclassée, la ligne dit ce qu'elle coûterait à la cible, et
       se fait quand même d'un clic. */
    const retard = l.retarde ? ` <span class="note retarde">· ${esc(retardTexte(l.retarde))}</span>` : '';
    const quand = l.retarde ? `<button class="btn sm ghost" data-quand-meme="${esc(cleQuandMeme(l))}" title="La remet à sa place pour aujourd'hui">Quand même</button>` : '';
    return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)} class="pour-info${l.retarde ? ' declassee' : ''}" title="${l.retarde ? 'Déclassée : elle prendrait sur ce que la planète réserve pour sa cible.' : 'Pour info : rien à faire maintenant, cette ligne ne compte pas.'}">`
      + gabLigne({nom:`${gabNiveau(l.sev)}${tete ? `<span class="note">${esc(tete)}</span> ` : ''}${titre}${retard}`, wi, wb, boutons:quand + boutons}) + `</li>`;
  }
  /* La raison tient en une phrase sur la carte ; la suite dans le ⓘ (ENH-324). */
  const [wi, wb, lead] = whyParts([l.why], cle);
  return `<li${goAttr(conseilUrl(l))}${gabNiv(l.sev)}>`
    + gabCarte({sev:l.sev, sur:tete ? esc(tete) : '', titre, faits:lead ? esc(lead) : '', wi, wb, boutons, remedes:[remede]}) + `</li>`;
}
/** Ce qui reconnaît une ligne d'un calcul à l'autre (ENH-419). */
export function cleLigne(l){ return `${l.regle || ''}|${l.pid || ''}|${l.what}`; }
/**
 * L'onglet Conseils d'Aujourd'hui, planète par planète (ENH-279) : une ligne
 * repliable par planète. Ce qui se fait maintenant vit dans Maintenant
 * (ENH-419) ; ici restent ce qui tourne déjà et ce qui se lit pour
 * information, dont les ressources au plafond sans remède. La nuit, rien ne
 * monte dans Maintenant : ce qui se ferait reste ici, en tête, et compte.
 * Les filtres valent pour toutes les lignes. Rien quand il n'y a rien à dire.
 * @param {Object} plan le plan du jour
 * @param {{dansMaint?:Set<string>, surplus?:Object[], surplusHtml?:function}} [o]
 *   dansMaint : les cleLigne des lignes montées dans Maintenant
 *   les lignes montées dans Maintenant, les plafonds à montrer ici et leur rendu
 */
export function conseilsHtml(plan, o){
  o = o || {};
  const carte = o.surplusHtml || (() => '');
  /* conseilLignes rend des objets neufs à chaque appel : une ligne se
     reconnaît à sa règle, sa planète et son texte. */
  const ici = l => !(o.dansMaint && o.dansMaint.has(cleLigne(l)));
  const toutes = conseilLignes(plan).filter(x => typeof meteoVoit !== 'function' || meteoVoit(x)).filter(ici);
  const plafonds = (o.surplus || []).filter(x => typeof meteoVoit !== 'function' || meteoVoit({pid:x.p.id}));
  if(!toutes.length && !plafonds.length) return '';
  const f = (S.ui && S.ui.cf) || {};
  const tri = toutes.filter(x => (!f.domaine || x.domaine === f.domaine) && (!f.niveau || x.niveau === f.niveau)
    && (!f.manque || x.regle === 'FDV_DATA_MISSING'));
  /* Un plafond est du domaine Ressources : les filtres le traitent comme les autres lignes. */
  const plaf = plafonds.filter(x => (!f.domaine || x.c.domaine === f.domaine) && (!f.niveau || x.c.niveau === f.niveau) && !f.manque);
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
  const infos = new Map();
  const ligneDe = p => {
    const siennes = tri.filter(x => x.pid === p.id), faire = siennes.filter(conseilAFaire), cours = siennes.filter(x => x.enCours),
      info = siennes.filter(x => !faire.includes(x) && !cours.includes(x)), sp = plaf.filter(x => x.p === p), spFaire = sp.filter(x => x.aFaire),
      spInfo = sp.filter(x => !x.aFaire), nInfo = info.length + spInfo.length;
    const resume = siennes.length || sp.length ? [faire.length + spFaire.length ? `${faire.length + spFaire.length} à faire` : '', cours.length ? `${cours.length} en cours` : '', nInfo ? `${nInfo} pour info` : ''].filter(Boolean).join(' · ') : 'rien à signaler';
    const corps = (faire.length || spFaire.length ? `<ul class="advice cartes">${spFaire.map(carte).join('')}${faire.map(x => conseilHtml(x, false)).join('')}</ul>` : '')
      + (cours.length ? `<p class="note mt-2">En cours (${cours.length})</p><ul class="advice cartes">${cours.map(x => conseilHtml(x, false)).join('')}</ul>` : '')
      + (nInfo ? `<p class="note pour-info mt-2" title="Un conseil, ou rien de faisable maintenant : ces lignes ne comptent ni dans le chiffre de l'onglet ni dans la météo.">Pour info · rien à faire maintenant (${nInfo})</p>`
        + `<ul class="advice cartes">${spInfo.map(carte).join('')}${info.map(x => conseilHtml(x, false)).join('')}</ul>` : '');
    const n = faire.length + spFaire.length;
    infos.set(p, {n, crit:faire.some(x => x.sev === 'bad'), txt:resume, vide:!siennes.length && !sp.length});
    return lignePlanete({p, cle:'conseils', resume, n, crit:faire.some(x => x.sev === 'bad'), corps});
  };
  const html = new Map(ps.map(p => [p, ligneDe(p)]));
  /* ENH-484 : une planète à la fois, parmi celles qui ont quelque chose ; la
     planète choisie l'est pour tout le panneau. */
  const avec = ps.filter(p => !infos.get(p).vide);
  /* Une ligne qui ne dit pas sa planète parle de l'empire entier. */
  const empire = tri.filter(x => !ps.some(p => p.id === x.pid) && !(S.planets || []).some(p => p.id === x.pid));
  const empireHtml = empire.length ? `<ul class="advice cartes mt-2">${empire.map(x => conseilHtml(x, true)).join('')}</ul>` : '';
  const n = toutes.filter(conseilAFaire).length + plafonds.filter(x => x.aFaire).length;
  const rien = !tri.length && !plaf.length;
  /* Repliable comme toute carte titrée (ENH-75) ; un critique la garde ouverte. */
  return `<details class="card pliable"${fold('alertes', true, toutes.some(x => x.sev === 'bad' && conseilAFaire(x)))}><summary data-fold="alertes">Conseils${n ? ` <span class="note">(${n})</span>` : ''}</summary>`
    + (rien ? plierTout('conseils', 0, filtres) + '<p class="note">Aucun conseil pour ces filtres.</p>'
      : unePlanete('conseils', avec.length ? avec : ps, p => html.get(p), p => infos.get(p), {menu:filtres, tous:n ? `${n} à faire` : ''}) + empireHtml)
    + `</details>`;
}
