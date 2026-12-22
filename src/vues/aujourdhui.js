/* ---------- la page Plan ----------
   Ce que la page dessine (`VIEWS_AUJOURDHUI`) et ce qu'elle rafraîchit sans
   tout redessiner (`REFRESH_AUJOURDHUI`) : l'attaque, la mise à l'abri du
   soir, chaque planète d'une traite (page-plan.js, ENH-678), les priorités,
   les flottes en vol et ce qui est mis de côté.

   Module des vues (issue #49), calé sur l'issue #72. app.js réassemble `VIEWS` et
   `REFRESH` à partir des morceaux de chaque onglet. Ce module emprunte encore
   à app.js le rendu et les calculs qui n'ont pas de module : ce cycle-là est
   toléré tant qu'app.js existe, et rien n'y est lu au chargement. */
import { LF_MODE, lfMode } from '../plan/place-formes-de-vie.js';
import { lfCandidates } from '../formes-de-vie/formes-de-vie.js';
import { S } from '../core/etat.js';
import { fmtLigne, fmt, esc, planetRef, planetTag, qHtml, fmtK, majus } from '../core/format.js';
import { B_SHORT, T } from '../core/formules.js';
import { planetById } from '../core/planetes.js';
import { IS_EXT } from '../core/serveur.js';
import { dur, formatTime } from '../core/temps.js';
import { surplusNote, surplusCompte } from '../economie/debordements.js';
import { NOM_RES } from '../economie/production.js';
import { flotteCible, flotteAjout } from '../flotte/cible.js';
import { shipCourt, mcd, mouvements, volsSelonVitesse, emplacementsPleins, prendUnEmplacement, planeteEn } from '../flotte/vaisseaux.js';
import { envoiEnAttente } from '../flotte/envois.js';
import { finisHtml } from '../minuteurs/minuteurs.js';
import { LF_NAMES } from '../formes-de-vie/cases.js';
import { LUNE_B, luneNomDe, priosLune } from '../lunes/lunes.js';
import { routeHtml, vitessesHtml, vaisseauxTexte, chargeTexte } from './itineraire.js';
import { trieAuSol } from '../plan/confronte.js';
import { gabCarte, gabRemede, gabPuces, gabNiv, gabLigne } from './carte.js';
import { fleetUrl, missionGo, coordLink, goAttr, goUrl, commandeUrl, prioUrl, enCoursUrl } from '../jeu/liens.js';
import { meteoVoit } from '../meteo.js';
import { donneesPerimees } from './entete.js';
import { simulateDay, statutFinancement, refused } from '../plan/journee.js';
import { dailyMissions, missionKey, missionDone, missionPage } from '../plan/missions.js';
import {
  prios, priosLf, PRIO_ATTENTE, prioDemandes, prioAttend, prioOrdre,
  prioSuite, prioRef, prioEnTete
} from '../plan/priorites.js';
import {
  classeSuggeree, classeEcart, catActe, catMission, profilLigne,
  profilFocusHtml, profilEtape, profilFlotteHtml
} from '../plan/profil.js';
import { livraisonsEnRoute } from '../plan/livraisons.js';
import { NIVEAU_SEV, regleParam, publieCritiques, ignKey, abriReglages } from '../regles/moteur.js';
import { espionnagesEntrants, planSecurite } from '../securite/securite.js';
import { attaquants } from '../securite/attaquant.js';
import {
  copyChips, whyParts, actHtml, rebours, noBtn, noListe, coteN, rubrique
} from './carte-action.js';
import { conseilHtml, ignBouton } from './conseils.js';
import { aFaire, niveauSurplus, niveauCompte, conseilUtile, surplusUtile, attenteDe, FILES_A_L_ARRET } from '../plan/a-faire.js';
import { planetesHtml, soirHtml } from './page-plan.js';
import { uiVu, fold, cardLayout, listeCartes, carteHtml } from './navigation.js';
import { veilleCibles, propositionHtml } from './proposition.js';
import { gameSkin, publieSkin } from './page-du-jeu.js';
import { on } from '../../app.js';
import { planetesEnOrdre } from './ordre-planetes.js';
import { expoCompte } from './expedition.js';

/* Ce qu'une ligne de forme de vie dit d'elle-même. Cinq états, et aucun ne se
   confond avec un autre : le relevé n'a jamais vu la case (le joueur a posé
   avant que la page de sa forme de vie soit parcourue), elle est verrouillée,
   elle n'est pas encore chiffrée (état normal juste après la pose : le prix ne
   vient qu'en ouvrant la case dans le jeu), elle est en tête de sa file, ou
   elle attend son tour. Dans les deux derniers, le réglage des formes de vie
   est nommé : c'est lui qui décide du moment, et le taire laisserait croire
   à une priorité ignorée. Un sixième, la population trop faible, dit où aller
   la chercher : rien d'autre dans le panneau ne relie cette case au bouton des
   paliers. */
export function prioLfEtat(p, x, nuit){
  const v = (p.lf || {})[x.k];
  if(!v) return 'Le relevé n\'a jamais vu cette case : ouvre la page de ta forme de vie dans le jeu pour qu\'elle apparaisse.';
  if(v.state === 'locked') return 'Verrouillée : un prérequis manque dans le jeu.';
  if(v.state === 'pop') return 'La population de la planète est trop faible : le jeu refuse de la construire, et le plan ne sait pas dire quand ça changera. Monte la nourriture puis le logement — le bouton « Poser les paliers de population », sous les niveaux de cette planète, pose les deux.';
  const l = lfCandidates(p, lfQueue(x.k));
  if(!l.some(c => c.id === x.k)) return 'Pas encore chiffrée : ouvre-la dans le jeu pour que le plan connaisse son prix.';
  if(nuit) return '';
  const reglage = `Formes de vie : « ${LF_MODE[lfMode()]} », d'après la case Formes de vie de ton profil`;
  if(lfMode() === 'off') return `${reglage} — le plan n'y touche pas.`;
  /* Le planificateur saute une file de forme de vie tant qu'un chantier y
     tourne (même lecture que simulateDay : minuteur de jeu 'x', file, pas fini) :
     annoncer « servie » par-dessus serait promettre ce qu'il ne fait pas. */
  const fin = (S.timers || []).reduce((m, t) => t.kind === 'x' && t.queue === lfQueue(x.k) && t.pid === p.id && !t.done && t.end > Date.now() ? Math.max(m, t.end) : m, 0);
  if(fin) return `Sa file de forme de vie est occupée : le plan la lancera quand le chantier en cours finira, dans ${dur((fin - Date.now())/1000)}. ${reglage}.`;
  if(l[0].id !== x.k) return `Attend son tour dans sa file : une case posée avant elle passe d'abord. ${reglage}.`;
  return lfMode() === 'first' ? `En tête de sa file : le plan la sert avant les bâtiments. ${reglage}.`
    : `En tête de sa file, mais le réglage la fait passer après les bâtiments. ${reglage}.`;
}
const prioRangHtml = (kind, pid, k) => { const r = prioOrdre(kind, pid, k); return r ? ` <span class="note">rang ${r.i + 1} sur ${r.n}</span>` : ''; };
/* L'état d'une ligne est celui que le plan lui a donné à la première session,
   jamais son rang dans la liste : une priorité que rien ne sert — labo
   manquant, prérequis absent, tour pas venu — l'annonçait quand même en
   premier, ce qui est le contraire de ce que ce bloc doit dire.
   Le bloc ne promet rien la nuit : le plan du jour ne tourne pas. */
/* Le bloc reste là même vide. Les deux champs où l'on pose vivent dans des
   volets repliés — « Niveaux des bâtiments » sur la carte d'une planète,
   « Recherches » plus bas — et un panneau fraîchement ouvert ne montrait donc
   rien de cette fonctionnalité, nulle part : ni champ, ni bloc, ni mot. Dire
   où aller coûte trois lignes ; un joueur qui ne trouve pas le champ ne pose
   jamais rien, et tout le reste de ce travail ne sert à personne. */
function prioHtml(plan){
  veilleCibles();
  const l = prios(), lf = priosLf(), lu = priosLune(), at = prioDemandes(), loin = prioAttend();
  if(!l.length && !lf.length && !lu.length && !at.length && !loin.length) return carteHtml('prios', 'Tes priorités', `<p class="note">Aucune pour l'instant. Dans le jeu, fais un <b>clic droit</b> sur la case d'un bâtiment, d'une recherche ou d'une forme de vie : elle devient une priorité, et le plan la sert. Ici, dans l'onglet <b>Recherche / Cibles</b>, écris le niveau que tu vises dans le petit champ <b>→</b>, à droite du niveau actuel. Le plan épargnera pour l'atteindre, et le dira sur ses cartes.</p>`, {pliable:true, note:' <span class="note">aucune</span>'});
  const nuit = !!S.day.night;
  const dits = new Map((((plan || simulateDay()).sessions[0] || {}).prio || []).map(e => [e.id, e]));
  /* « Passer devant » n'apparaît que sur une ligne qui attend : sur la
     première de sa file, il ne ferait rien, et un bouton qui ne fait rien est
     un bouton qu'on essaie une fois puis qu'on cesse de croire. */
  /* Comme les cartes d'Alertes (2026-12-01) : la ligne ouvre la page de sa
     case, et sa planète porte sa couleur. */
  const li = (pill, what, why, ref, attend, url) => `<li${goAttr(url)}>${pill}<span class="what">${what}</span>${why ? `<span class="why">${esc(why)}</span>` : ''}<span class="actes">${attend ? `<button class="btn sm ghost" data-prio-up="${esc(ref)}" title="Met cette priorité en tête de la file de sa planète. Celle qui épargnait aujourd'hui lui cède la place et passe derrière.">En tête</button>` : ''}${S.day.uneCible && !prioEnTete(ref) ? `<button class="btn sm ghost" data-prio-focus="${esc(ref)}" title="La place en tête de toutes tes cibles : avec « Une cible à la fois », c'est elle que l'empire sert d'abord.">Focus</button>` : ''}<button class="btn sm ghost" data-prio-del="${esc(ref)}">Retirer</button></span></li>`;
  const neutre = t => `<span class="pill">${esc(t)}</span>`;
  const attendSonTour = (kind, pid, k) => ((prioOrdre(kind, pid, k) || {}).i || 0) > 0;
  const lignes = l.map(x => {
    const p = planetById(x.pid), d = dits.get(`${x.kind}:${x.pid}:${x.k}`) || {};
    const nom = x.kind === 'b' ? B_SHORT[x.k] : T[x.k].n;
    const etat = nuit ? '' : [d.etat, d.recoit ? 'Les rapatriements de l\'empire vont vers elle.' : ''].filter(Boolean).join(' ');
    return li(x.kind === 'b' ? planetTag(planetRef(p)) : neutre('Recherche'), `${esc(nom)} ${x.lvl}${prioSuite(x.kind, x.pid, x.k, x.lvl)}${prioRangHtml(x.kind, x.pid, x.k)}`, etat, x.kind === 'b' ? prioRef('b', x.pid, x.k) : prioRef('t', x.k), attendSonTour(x.kind, x.pid, x.k), prioUrl(x.kind, x.pid, x.k, x.lvl));
  }).concat(lf.map(x => {
    const p = planetById(x.pid), v = (p.lf || {})[x.k] || {};
    const nom = v.nom || v.name || LF_NAMES[x.k] || `Forme de vie ${x.k}`;
    // le convoi de palier qui la sert, ou pourquoi aucun ne part
    const convoi = nuit ? '' : (dits.get(`lf:${x.pid}:${x.k}`) || {}).convoi || '';
    return li(planetTag(planetRef(p)), `${esc(nom)} ${x.lvl}${prioSuite('lf', x.pid, x.k, x.lvl)}${prioRangHtml('lf', x.pid, x.k)}`, [prioLfEtat(p, x, nuit), convoi].filter(Boolean).join(' '), prioRef('lf', x.pid, x.k), attendSonTour('lf', x.pid, x.k), prioUrl('lf', x.pid, x.k, x.lvl));
  }), lu.map(x => {
    const p = planetById(x.pid);
    return li(planetTag(planetRef(p)), `${esc(LUNE_B[x.k].court)} ${x.lvl} <span class="note">sur ${esc(luneNomDe(p))}</span>${prioSuite('lune', x.pid, x.k, x.lvl)}${prioRangHtml('lune', x.pid, x.k)}`, '', prioRef('lune', x.pid, x.k), attendSonTour('lune', x.pid, x.k), prioUrl('lune', x.pid, x.k, x.lvl));
  }), at.map(d => {
    /* nom est du texte lu dans le DOM du jeu : il passe par esc, comme tout ce qui vient de là. */
    const quoi = d.lvl === 0 ? 'Retrait demandé' : `Niveau ${d.lvl} demandé`;
    return li(neutre('En attente'), esc(d.nom || `Case ${d.tech}`), `${quoi}, mais aucune de tes planètes relevées ne porte cette case. Si c'est une colonie jamais parcourue, ouvre-la dans le jeu : la demande sera placée alors. Si c'est une lune, elle sera placée dès que le copilote aura vu son lien dans la liste des planètes du jeu. Sinon elle s'efface dans ${dur((d.at + PRIO_ATTENTE - Date.now())/1000)}.`, prioRef('ask', d.gid, d.tech));
  }), loin.map(e => {
    const nom = e.kind === 'b' ? (B_SHORT[e.k] || e.k) : e.kind === 'lf' ? (LF_NAMES[e.k] || `Forme de vie ${e.k}`) : ((T[e.k] || {}).n || e.k);
    return li(neutre('Autre poste'), `${esc(String(nom))} ${e.lvl}`, `Posée sur ton autre ordinateur, sur une planète que celui-ci n'a pas encore relevée. Ouvre-la dans le jeu : elle rejoindra la liste et le plan la servira.`, prioRef('gid', e.gid, e.k));
  }));
  /* Repliée (ENH-678) : elle se consulte, elle ne demande rien. Une
     proposition d'ordre, elle, attend une réponse : la carte s'ouvre. */
  const ordre = propositionHtml(), dates = l.length || lf.length ? '<p class="note">Leurs dates, jour par jour : <button class="btn sm ghost" data-goto="niveaux">Recherche / Cibles</button></p>' : '';
  return carteHtml('prios', 'Tes priorités', `${ordre}<ul class="advice prios">${lignes.join('')}</ul>${dates}`, {ouvert:!!ordre, pliable:true, resume:{count:lignes.length, maxLevel:'info'}});
}
/**
 * La carte Ressources en trop : une entrée par ressource au plafond ou qui va
 * l'atteindre, la production perdue en tête, puis jusqu'à trois solutions
 * dans l'ordre — dépenser sur place, transférer, monter le hangar. Rien ne
 * part tout seul : « Préparer » ouvre le formulaire du jeu, l'envoi reste le
 * clic du joueur. Baisser la production n'y figure jamais.
 * @returns {{html:string, items:{sev:string, key:string}[]}}
 */
/**
 * Les cartes de lune (demande de Wilfried, 2026-12-21) : une lune n'est pas
 * l'empire entier. Elles ont leur section, après les planètes, dans l'ordre
 * de leurs planètes.
 * @param {{html:string, luneDe:string}[]} cartes
 */
function lunesHtml(cartes){
  if(!cartes.length) return '';
  const rang = new Map(planetesEnOrdre().map((p, i) => [p.id, i]));
  const l = cartes.slice().sort((a, b) => (rang.get(a.luneDe) ?? 1e9) - (rang.get(b.luneDe) ?? 1e9));
  return `<div class="card"><p class="plan-t">Lunes</p>${listeCartes(l, 'advice cartes')}</div>`;
}
/**
 * La carte de rappel d'une livraison en route (ENH-311) : d'où, quoi, quand,
 * et le chantier à lancer à l'arrivée. Son clic ouvre la case de ce chantier,
 * comme une carte de Maintenant.
 * @param {object} l une ligne de livraisonsEnRoute
 */
function livraisonHtml(l){
  const a = l.chantier, url = a ? commandeUrl(a) : null;
  /* ENH-325 : une ligne d'état (gabarit C). « En route » se disait deux fois
     (« EN ROUTE » puis « Livraison en route ») ; le chantier à lancer à
     l'arrivée et l'heure prévue se lisent derrière le ⓘ. */
  const quand = l.at && l.at > l.arrivee + 60e3 ? ` Prévu à ${formatTime(l.at)}.` : '';
  const suite = a ? `À l'arrivée : ${a.titre || a.what}${a.q ? ` (${a.q})` : ''}.${quand}`
    : 'Aucun chantier prévu ici pour l\'instant : la charge rejoint le stock.';
  const [wi, wb] = whyParts([suite], 'livraison:' + l.arrivee, {complet:true});
  const charge = l.cargo.map((x, j) => x > 0 ? `${fmtLigne(x)} ${NOM_RES[j]}` : '').filter(Boolean).join(' · ');
  return `<li class="livraison"${gabNiv('info')}${goAttr(url)}>` + gabLigne({nom:`<span class="note">Livraison en route</span> de ${esc(l.de.name)} : ${esc(charge)}`, wi, wb,
    echeance:`${formatTime(l.arrivee)} · <span data-impact="${l.arrivee}">${rebours(l.arrivee)}</span>`}) + `</li>`;
}
/* ---------- les ressources au plafond ----------
   Une ressource au plafond qui a un remède est une carte d'À faire, sous sa
   planète (ENH-419) ; sans remède, elle ne se lit que si elle explique
   pourquoi (`surplusUtile`, ENH-678). Le pourquoi se lit au survol (ENH-160).
   Les boutons passent par data-prep, qui ouvre la page sans que le clic de
   carte s'en mêle. */
/** Un remède d'une ressource au plafond, en ligne : dépenser, envoyer, agrandir. */
function solHtml(s, x){
  if(s.type === 'depense'){
    /* Une recherche payée ailleurs se lance depuis la planète qui paie :
       actGo mènerait au labo, qui n'a pas le stock. */
    const url = s.kind === 't' ? goUrl('research', s.p) : commandeUrl(s);
    return gabRemede({verbe:'Dépenser', objet:`<b title="${esc(`${fmt(s.cost[x.k])} de ${NOM_RES[x.k]} d'un coup, déjà dans ton plan.`)}">${esc(s.what)}</b>`, faits:gabPuces(s.cost),
      bouton:url ? `<button class="btn sm" data-prep="${esc(url)}" title="Ouvre la page du jeu où le lancer">Ouvrir</button>` : ''});
  }
  if(s.type === 'transfert'){
    /* Préparer a été cliqué, le jeu n'a pas encore montré le départ : la
       carte le dit, pour qu'on sache que le clic a porté (ISS-161). */
    const att = envoiEnAttente(x.p.coords, s.dest.coords);
    return envoiRemede(s, 'Envoyer', `surplus:${x.p.id}:${x.k}`, att ? `<p class="note sol-etat"><span class="pill info">Préparé à ${formatTime(att.at)}</span> Il reste à cliquer Envoyer dans le jeu : la carte se met à jour quand les vaisseaux sont partis.</p>` : '');
  }
  const url = goUrl('supplies', S.planets.indexOf(x.p));
  return gabRemede({verbe:'Agrandir', objet:`<b title="${esc(`${majus(s.pourquoi)}.`)}">${esc(s.what)}</b>`, faits:`${gabPuces(s.cost)}<span>${dur(s.duree)} de chantier</span>`,
    bouton:url ? `<button class="btn sm" data-prep="${esc(url)}" title="Ouvre la page Ressources du jeu">Ouvrir</button>` : ''});
}
/**
 * Une ressource au plafond, en carte (gabarit B, ENH-326) : le constat une
 * fois, puis ses remèdes à plat.
 * @param {Object} x une ligne de surplusListe, `aFaire` posé
 */
export function surplusCarte(x){
  const c = x.c, sev = NIVEAU_SEV[niveauSurplus(x)] || 'warn', where = S.planets.length > 1 ? ` sur ${x.p.name}` : '';
  const titre = x.plein ? `${majus(NOM_RES[x.k])} au plafond${where} : ${fmtK(x.pertes.res)} ${NOM_RES[x.k]}/h perdus`
    : `${majus(NOM_RES[x.k])} au plafond dans ${c.vars.dans}${where} : ${fmtK(x.pertes.res)} ${NOM_RES[x.k]}/h en jeu`;
  const e = x.st[x.k] - x.cap;
  const detail = (e > 0 ? `${fmt(e)} au-dessus de la capacité (${fmt(x.cap)})` : `${Math.floor(x.st[x.k] / x.cap * 100)} % de la capacité (${fmt(x.cap)})`)
    + (x.k ? ` · ≈ ${fmtK(x.pertes.eqM)} métal/h au ratio` : '') + '.';
  const n = surplusCompte(x.p.id, x.k), recur = regleParam('RES_STORAGE_FULL', 'recurrence', 3), now = Date.now();
  /* Ce qui est déjà parti de cette ressource : le joueur voit que son envoi
     a été pris en compte, et pourquoi la carte a changé (ISS-161). */
  const partis = mouvements().filter(v => v.sens === 'aller' && !v.hostile && v.origine.coords === x.p.coords && [3, 4].includes(v.mission)
    && v.arrivee > now && v.cargaison && v.cargaison[x.k] > 0)
    .map(v => `<p class="note sol-etat"><span class="pill good">En route</span> ${fmt(v.cargaison[x.k])} ${NOM_RES[x.k]} vers ${esc(v.cible.nom || v.cible.coords)}, arrivée ${formatTime(v.arrivee)}.</p>`).join('');
  /* ISS-481 : l'envoi existe, seule la place manque : le dire, plutôt que « rien à faire ». */
  const vols = (x.volsEnAttente || []).map(s => gabLigne({nom:`<span class="pill info">Plus tard</span> ${esc(s.what)}`,
    echeance:x.libreA ? `place libre à ${formatTime(x.libreA)}` : 'au prochain retour de flotte'}));
  const remedes = x.solutions.length ? x.solutions.map(s => solHtml(s, x))
    /* ISS-577 : le stock est gardé pour une cible ; le dire suffit. */
    : x.epargne ? [`<p class="note sol-etat">Gardé pour ${esc(x.epargne.map(e => String(e).replace(/\s*\([^)]*\)/g, '')).join(', '))} : ${x.plein ? 'la production reprend' : 'le plafond passe'} au lancement de la cible.</p>`]
    : x.enCours || x.hangarPlusTard || vols.length ? []
    : [`<p class="note sol-etat" title="${esc(`Rien d'utile à financer ici, et aucune planète qui en manque n'a la place. Le hangar ne se propose qu'après ${recur} débordements en 7 jours (${n} pour l'instant) : un plafond ponctuel redescend avec la prochaine dépense.`)}">Rien à faire maintenant : la prochaine dépense le fera redescendre.</p>`];
  return `<li${gabNiv(sev)}>` + gabCarte({sev, sur:`Stock · ${esc(x.p.name)}`, titre:esc(titre), faits:`${c.vars.cause ? esc(c.vars.cause) : ''}${esc(detail)}`,
    boutons:ignBouton(ignKey(c)),
    remedes:[partis, ...remedes, ...vols, x.enCours ? gabLigne({nom:`<span class="pill good">En cours</span> ${esc(x.enCours.what)}`, echeance:`fin ${formatTime(x.enCours.end)}`}) : '',
      /* Le hangar justifié mais pas payable : dit, sans bouton, avec ce qui manque. */
      x.hangarPlusTard ? gabLigne({nom:`<span class="pill info">Plus tard</span> ${esc(x.hangarPlusTard.what)} <span class="note">il manque</span> ${gabPuces(x.hangarPlusTard.manque)}`}) : '']}) + `</li>`;
}

/**
 * Une ressource au plafond qui se règle en dépensant, dans Maintenant
 * (ENH-490) : l'en-tête de la planète dit déjà « D 97 % » (ENH-488), la
 * carte ne garde que la dépense. Le constat reste au survol. Sans dépense
 * (envoi, hangar), la carte entière reste : elle porte l'itinéraire.
 * @param {Object} x une ligne de surplusListe, `aFaire` posé
 * @param {Array<Object>} [autres] les autres ressources pleines que la même dépense sert
 * @returns {string|null} null si la ressource ne se règle pas en dépensant
 */
export function depenseCarte(x, autres = []){
  const dep = x.solutions.filter(s => s.type === 'depense');
  if(!dep.length) return null;
  const sev = NIVEAU_SEV[niveauSurplus(x)] || 'warn', s = dep[0];
  const res = [x, ...autres].map(y => NOM_RES[y.k]);
  const pourquoi = [x, ...autres].map(y => `${majus(NOM_RES[y.k])} : ${y.st[y.k] > y.cap ? `${fmt(y.st[y.k] - y.cap)} au-dessus de la capacité` : `${Math.floor(y.st[y.k] / y.cap * 100)} % de la capacité`} (${fmt(y.cap)}), ${fmtK(y.pertes.res)}/h ${y.plein ? 'perdus' : 'en jeu'}`).join('. ') + '.';
  const url = s.kind === 't' ? goUrl('research', s.p) : commandeUrl(s);
  const ouvrir = url ? `<button class="btn sm" data-prep="${esc(url)}" title="Ouvre la page du jeu où le lancer">Ouvrir</button>` : '';
  return `<li${gabNiv(sev)}>` + gabCarte({sev, sur:`<span title="${esc(pourquoi)}">Dépenser · ${esc(res.join(', '))}</span>`, titre:esc(s.what), faits:gabPuces(s.cost),
    boutons:ouvrir + ignBouton(ignKey(x.c)).replace('<button ', autres.length ? `<button data-ign-plus="${esc(JSON.stringify(autres.map(y => ignKey(y.c))))}" ` : '<button '),
    remedes:[...dep.slice(1), ...x.solutions.filter(t => t.type !== 'depense')].map(t => solHtml(t, x))}) + `</li>`;
}

/* ---------- la sécurité : le bloc ---------- */
/** L'itinéraire d'un transport (le même que sur les cartes du plan, ENH-83), sa vitesse, son carburant et « Préparer ». */
function transportHtml(t){
  if(!t) return '';
  /* La charge voyage dans le lien : la page Flotte la pose dans ses champs
     (ENH-145). Sans elle, le joueur retapait les quantités à la main. */
  const url = fleetUrl({dest: t.dest.coords, mission: t.mission, ships: t.ships, p: t.pi, gid: t.gid, res: t.charge, vitesse: t.type === 'transfert' ? 0 : t.pct});
  const chips = copyChips({res: t.charge});
  return `${routeHtml({src: t.p, dest: t.dest.coords, ships: t.ships, res: t.charge, mission: t.missionNom, dur: (t.arrivee - t.depart) / 1000, end: t.arrivee, retour: t.retour, pct: t.pct})}
    <p class="note"${t.aide ? ` title="${esc(t.aide)}"` : ''}>À ${t.pct} % · ${fmt(t.fuel)} deutérium · ${esc(t.pourquoi)}${t.note ? ' ' + esc(t.note) : ''}${t.gt ? ` Il faut ${fmtLigne(t.gt)} GT pour tout lever.` : ''}</p>
    ${url || chips ? `<div class="row envoi">${url ? `<button class="btn sm primary" data-prep="${esc(url)}"${t.type === 'transfert' ? ` data-envoi="${esc(JSON.stringify({de:t.p.coords, dest:t.dest.coords, mission:t.mission, ships:t.ships, charge:t.charge}))}"` : ''} title="Ouvre le formulaire de flotte du jeu, vaisseaux, cible, mission et ressources posés. ${t.type === 'transfert' ? 'La vitesse reste à régler' : 'La vitesse est choisie'}, l'envoi reste ton clic.">Préparer</button>` : ''}${chips}</div>` : ''}`;
}

/**
 * Un envoi en ligne de remède (ENH-326, gabarit B) : « charge → destination »,
 * une ligne de faits (vaisseaux, vol, arrivée, retour, carburant) et Préparer
 * à droite. Le pourquoi, le tableau des vitesses et « À recopier » attendent
 * derrière le ⓘ : Préparer pose déjà les quantités (ENH-145).
 * @param {object} t un transport (solutionsSurplus, planAbri)
 * @param {string} verbe le mot en tête de la ligne
 * @param {string} cle l'état du ⓘ, retenu comme celui d'un volet
 * @param {string} [etat] une ligne d'état sous le remède, en HTML
 * @param {string} [plus] du HTML de plus derrière le ⓘ (l'itinéraire d'une évacuation)
 */
function envoiRemede(t, verbe, cle, etat, plus){
  /* Mise à l'abri et évacuation nomment une vitesse ; un transfert de surplus non. */
  const url = fleetUrl({dest: t.dest.coords, mission: t.mission, ships: t.ships, p: t.pi, gid: t.gid, res: t.charge, vitesse: t.type === 'transfert' ? 0 : t.pct});
  /* Une seule ressource se lit en entier ; plusieurs, en puces M / C / D. */
  const nRes = (t.charge || []).filter(x => x > 0).length;
  const charge = nRes === 1 ? esc((t.charge || []).map((x, j) => x > 0 ? `${fmtLigne(x)} ${NOM_RES[j]}` : '').filter(Boolean).join('')) : gabPuces(t.charge);
  /* Peu de sortes de vaisseaux se lisent sur la ligne ; une flotte entière se compte, son détail dans le ⓘ. */
  const vx = vaisseauxTexte(t.ships), nSortes = Object.values(t.ships || {}).filter(n => n > 0).length;
  const nVx = Object.values(t.ships || {}).reduce((a, b) => a + (b || 0), 0);
  /* Une planète du joueur se nomme par sa pastille ; une cible hors empire, par ses coordonnées. */
  const vers = t.dest.name ? planetTag(planetRef(t.dest)) : `<span class="mono">${esc(t.dest.coords)}</span>`;
  const dureeVol = t.arrivee && t.depart ? (t.arrivee - t.depart) / 1000 : 0;
  const faits = [nSortes > 3 ? `${fmtLigne(nVx)} vaisseaux` : vx, t.pct && t.pct !== 100 ? `à ${t.pct} %` : '', t.depart && t.depart > Date.now() + 60e3 ? `départ ${formatTime(t.depart)}` : '',
    dureeVol ? `vol ${dur(dureeVol)}` : '', t.arrivee ? `arrivée ${formatTime(t.arrivee)}` : '', t.retour ? `retour ${formatTime(t.retour)}` : '',
    t.fuel ? `${fmtLigne(t.fuel)} deut` : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
  const vols = t.p && t.p.coords && vaisseauxTexte(t.ships) ? volsSelonVitesse(t.p.coords, t.dest.coords, t.ships, {depart:t.depart || Date.now(), retour:!!t.retour}) : [];
  const parts = [t.pourquoi, t.note, t.gt ? `Il faut ${fmtLigne(t.gt)} GT pour tout lever.` : '', t.aide, nSortes > 3 ? `Vaisseaux : ${vx}.` : ''].filter(Boolean);
  let [wi, wb] = whyParts(parts.length ? parts : [`${t.missionNom || 'Transport'} vers ${t.dest.coords}.`], cle + '.envoi', {complet:true});
  const replie = (plus || '') + vitessesHtml(vols, t.pct) + copyChips({res: t.charge});
  if(replie && wb) wb = wb.replace(/<\/div>$/, replie + '</div>');
  /* L'avertissement d'un coffre qui débordera reste en vue : il change la décision. */
  const alerte = t.deborde && t.deborde.length && t.note ? `<p class="note c-alerte">${esc(t.note.replace(/^Pars à [^.]*\.\s*/, ''))}</p>` : '';
  const bouton = url ? `<button class="btn sm primary" data-prep="${esc(url)}"${t.type === 'transfert' ? ` data-envoi="${esc(JSON.stringify({de:t.p.coords, dest:t.dest.coords, mission:t.mission, ships:t.ships, charge:t.charge}))}"` : ''} title="Ouvre le formulaire de flotte du jeu, vaisseaux, cible, mission et ressources posés. ${t.type === 'transfert' ? 'La vitesse reste à régler' : 'La vitesse est choisie'}, l'envoi reste ton clic.">Préparer</button>` : '';
  return gabRemede({verbe, objet:`<b>${charge || esc(nSortes > 3 ? `${fmtLigne(nVx)} vaisseaux` : vx) || 'Flotte'}</b> <span class="fl">→</span> ${vers}`, wi, faits, bouton, etat:alerte + (etat || ''), wb});
}

/* Wilfried (2026-12-02) : une planète du joueur garde sa couleur partout, aussi
   dans les flottes en vol ; une planète d'un autre joueur reste en texte. */
function volBout(b){
  const p = b && S.planets.find(q => q.coords === b.coords || (b.nom && q.name === b.nom));
  return p ? planetTag(planetRef(p)) : esc((b && (b.nom || b.coords)) || '');
}
/**
 * Une flotte en vol, au gabarit C (ENH-327) : mission, d'où, vers où, l'arrivée
 * à droite ; retour, vaisseaux et cargaison dans le ⓘ.
 */
function volEnCours(v, i){
  const camp = v.hostile ? '<span class="pill bad">Hostile</span> ' : v.camp === 'neutral' ? '<span class="pill info">Autre joueur</span> ' : '';
  const nom = OG_MISSIONS[v.mission] || `mission ${v.mission}`;
  const [wi, wb] = whyParts([[v.retour ? `Retour ${formatTime(v.retour)}.` : '', shipCourt(v.vaisseaux) ? `Vaisseaux : ${shipCourt(v.vaisseaux)}.` : '',
    v.cargaison && v.cargaison.some(x => x > 0) ? `Cargaison : ${mcd(v.cargaison)}.` : ''].filter(Boolean).join(' ')], '', {complet:true});
  return `<li${gabNiv(v.hostile ? 'bad' : '')}>${gabLigne({nom:`${camp}${esc(majus(nom))}${v.sens === 'retour' ? ' (retour)' : ''} · ${volBout(v.origine)} → ${volBout(v.cible)}`, echeance:formatTime(v.arrivee), wi, wb})}</li>`;
}
/** Une flotte en vol, en une ligne. */
function mouvementLigne(v){
  const camp = v.hostile ? '<span class="pill bad">Hostile</span>' : v.camp === 'neutral' ? '<span class="pill info">Autre joueur</span>' : '';
  const nom = OG_MISSIONS[v.mission] || `mission ${v.mission}`;
  const carg = v.cargaison && v.cargaison.some(x => x > 0) ? ` · ${mcd(v.cargaison)}` : '';
  return `<li>${camp}<span class="what">${esc(majus(nom))} ${v.sens === 'retour' ? '(retour)' : ''} · ${volBout(v.origine)} → ${volBout(v.cible)}</span><span class="why">Arrivée ${formatTime(v.arrivee)}${v.retour ? `, retour ${formatTime(v.retour)}` : ''} · ${esc(shipCourt(v.vaisseaux))}${carg}</span></li>`;
}

/**
 * ENH-400 — l'onglet Attaque : une carte par cible (planète ou lune), au
 * gabarit B, et les gestes dans l'ordre où ils se font. Dépenser d'abord :
 * ce qui est construit ne se pille pas, et c'est autant de moins à charger.
 * Évacuer ensuite, flotte et reste du stock, avant l'heure limite. Rappeler
 * enfin les convois qui se poseraient dans la bataille. Rien ne part seul :
 * Préparer remplit la page Flotte, l'envoi reste le clic du joueur.
 * @param {Array} att planSecurite('attaque')
 * @param {number} now
 */
function attaqueHtml(att, now){
  if(!att.length) return '';
  const {depenses:nDep} = abriReglages();
  const carte = a => {
    const pi = S.planets.indexOf(a.p), t = a.transport, cle = 'attaque:' + a.p.id + (a.lune ? ':lune' : '');
    const nVx = Object.values(a.vaisseaux || {}).reduce((x, y) => x + (y || 0), 0);
    const total = a.expose.reduce((x, y) => x + (y || 0), 0);
    const rem = []; let n = 0;
    const deps = a.depenses.slice(0, nDep);
    if(deps.length){ n++;
      deps.forEach((d, i) => { const url = commandeUrl(d);
        rem.push(gabRemede({verbe:i ? '' : `${n} · Dépenser`, objet:`<b>${esc(d.what)}</b>`, faits:gabPuces(d.cost),
          bouton:url ? `<button class="btn sm" data-prep="${esc(url)}" title="Ouvre la page du jeu où le lancer">Ouvrir</button>` : ''})); }); }
    if(t){ n++;
      /* La fenêtre de départ : au plus tôt pour que la flotte rentre après
         l'impact, au plus tard avant lui (marge de rules.json). */
      const tot = t.depart > now + 60e3;
      const fen = t.departMax == null ? '' : t.depart > t.departMax
        ? `Trop tard pour un aller-retour qui rentre après l'impact : choisis une vitesse plus lente dans le jeu.`
        : tot ? `Pars entre ${formatTime(t.depart)} et ${formatTime(t.departMax)} : plus tôt, la flotte rentrerait avant l'impact.`
        : `Pars avant ${formatTime(t.departMax)}${t.retour ? ` : la flotte rentre à ${formatTime(t.retour)}, après l'impact.` : '.'}`;
      /* L'itinéraire complet et la vitesse, derrière le ⓘ : la ligne dit déjà l'essentiel. */
      const iti = routeHtml({src: t.p, dest: t.dest.coords, ships: t.ships, res: t.charge, mission: t.missionNom, dur: (t.arrivee - t.depart) / 1000, end: t.arrivee, retour: t.retour, pct: t.pct})
        + `<p class="note">À ${t.pct} % · ${fmt(t.fuel)} deutérium${a.lune ? ' · départ de la lune' : ''}</p>`;
      rem.push(envoiRemede(t, `${n} · Évacuer`, cle, fen ? `<p class="note c-alerte">${esc(fen)}</p>` : '', iti));
    } else rem.push(`<p class="note">${nVx ? 'Aucune destination : il faut une autre planète.' : 'Aucun vaisseau à quai.'}</p>`);
    if(a.aRisque.length){ n++;
      a.aRisque.forEach((v, i) => {
        const carg = v.cargaison && v.cargaison.some(x => x > 0) ? gabPuces(v.cargaison) : '';
        const url = goUrl('movement', pi);
        rem.push(gabRemede({verbe:i ? '' : `${n} · Rappeler`, objet:`<b>${esc(majus(OG_MISSIONS[v.mission] || 'mission'))}</b> ${volBout(v.origine)} → ${volBout(v.cible)}`,
          faits:[shipCourt(v.vaisseaux) ? `<span>${esc(shipCourt(v.vaisseaux))}</span>` : '', carg, `<span>arrivée ${formatTime(v.arrivee)}</span>`].join(''),
          bouton:url ? `<button class="btn sm" data-prep="${esc(url)}" title="Ouvre la page Mouvements de flotte du jeu">Mouvements</button>` : ''}));
      });
      rem.push(`<p class="note"><span class="pill warn">À rappeler ou à laisser</span> Ils se posent avant la fin de l'attaque. La décision te revient.</p>`);
    }
    /* Ce que l'attaquant trouvera si tout est fait : le stock à l'impact
       moins la soute et le carburant de l'évacuation. Les dépenses, elles,
       sont au choix : la ligne le dit plutôt que de les soustraire. */
    const reste = t ? a.expose.map((x, j) => Math.max(0, x - t.charge[j] - (j === 2 ? t.fuel : 0))) : a.expose;
    if(reste.some(x => x > 0)) rem.push(`<p class="note">Reste au sol${t ? ' après l\'évacuation' : ''}${deps.length ? ', moins ce que tu dépenses' : ''} : ${gabPuces(reste)}</p>`);
    /* Le nom en texte : la passe de couleurs (colorie, ENH-339) le peint. */
    const lieu = `${esc(a.p.name)}${a.lune ? ' (lune)' : ''}`;
    return `<li${gabNiv('bad')}>${gabCarte({sev:'bad', sur:`Attaque sur ${lieu} <span class="mono" data-impact="${a.impact}">${rebours(a.impact)}</span>`,
      titre:`${fmtK(total)} exposés${a.lune ? ' sur la lune' : ''}, ${nVx ? `${fmtLigne(nVx)} vaisseaux à quai` : 'aucun vaisseau à quai'}`,
      faits:[`Impact ${formatTime(a.impact)}`, a.groupee ? 'attaque groupée' : '', a.nb > 1 ? `${a.nb} flottes` : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join(''),
      remedes:rem})}</li>`;
  };
  const premier = att[0].impact;
  return `<p class="attaque-tete"><b>${att.length} attaque${att.length > 1 ? 's' : ''} · premier impact ${formatTime(premier)}</b> <span class="mono" data-impact="${premier}">${rebours(premier)}</span><br>
    <span class="note">Dans l'ordre : dépenser, évacuer, rappeler. Préparer ouvre la page Flotte remplie ; l'envoi reste ton clic.</span></p>
    <ul class="advice cartes">${att.map(carte).join('')}</ul>`;
}

// les statuts de players.xml qui changent ce qu'on peut faire du joueur
const STATUT_JOUEUR = {v:'en mode vacances', o:'hors-la-loi', b:'banni', i:'inactif', I:'inactif depuis longtemps'};
/**
 * ENH-623 — qui m'attaque : une carte par joueur hostile, ses planètes et ses
 * lunes, chacune ouvrant son système dans la Galaxie. La sonde reste le clic
 * du joueur ; la carte ne dit pas quelle planète est faible, elle n'en sait rien.
 * @param {{joueurs: Array, inconnus: Array}} q attaquants()
 */
function attaquantsHtml(q){
  const now = Date.now();
  /* ENH-629 : ce que le dernier rapport d'espionnage dit d'une cible. Une
     valeur masquée faute de sondes se dit masquée, jamais 0. */
  const rap = (r, quoi) => {
    if(!r) return `<span>${quoi}pas de rapport</span>`;
    const age = `il y a ${dur((now - r.at) / 1000)}`;
    if(r.def == null) return `<span>${quoi}défense masquée, renvoie plus de sondes · ${age}</span>`;
    return `<span>${quoi}défense ${fmtK(r.def)} · flotte ${r.flotte == null ? 'masquée' : fmtK(r.flotte)} · ${age}</span>`;
  };
  const carte = j => {
    const st = [...(j.statut || '')].map(c => STATUT_JOUEUR[c]).filter(Boolean);
    const nVols = j.vols.length, nAtt = j.vols.filter(v => v.mission !== 6).length;
    const rem = j.planetes.map(p => {
      const ou = p.proche ? (p.proche.systemes == null ? 'autre galaxie' : `${fmtLigne(p.proche.systemes)} système${p.proche.systemes > 1 ? 's' : ''} de ${esc(p.proche.nom)}`) : '';
      const dep = p.depart ? `<span class="pill bad">Départ${p.departLune ? ' (lune)' : ''}</span> ` : '';
      const f = j.faible && j.faible.coords === p.coords ? j.faible : null;
      const faible = f ? `<span class="pill good">La plus faible${f.lune ? ' : sa lune' : ''}</span> ` : '';
      return gabRemede({objet:`${dep}${faible}<b>${esc(p.nom || 'Planète')}</b> ${coordLink(p.coords)}`,
        faits:[rap(p.rapport, ''), p.lune ? rap(p.rapportLune, `lune${p.lune.taille ? ` ${fmtLigne(p.lune.taille)} km` : ''} : `) : '<span>sans lune</span>', ou ? `<span>${ou}</span>` : ''].join('')});
    });
    if(!rem.length) rem.push('<p class="note">Aucune planète connue : l\'univers publié est peut-être trop ancien.</p>');
    rem.push(`<p class="note">Sans lune et plus récentes d'abord : souvent les moins défendues, sans certitude. ${j.faible ? '« La plus faible » compare défense et flotte des rapports lus ; un rapport ancien peut avoir changé.' : 'Seul un rapport d\'espionnage dit leur défense : ouvre-le dans ta messagerie pour qu\'il soit lu.'}</p>`);
    return `<li${gabNiv('warn')}>${gabCarte({sev:'warn', sur:`${nAtt ? 'Attaque' : 'Espionnage'} de <b>${esc(j.nom)}</b>`,
      titre:`${j.planetes.length} planète${j.planetes.length > 1 ? 's' : ''} connue${j.planetes.length > 1 ? 's' : ''}, ${j.planetes.filter(p => p.lune).length} lune${j.planetes.filter(p => p.lune).length > 1 ? 's' : ''}`,
      faits:[j.rang ? `classé ${fmtLigne(j.rang)}e` : '', ...st, nVols > 1 ? `${nVols} flottes` : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join(''),
      remedes:rem})}</li>`;
  };
  const inc = [...new Set(q.inconnus.map(v => v.origine.coords).filter(Boolean))];
  if(!q.joueurs.length && !inc.length) return '';
  return `<p class="attaque-tete"><b>Qui t'attaque</b></p><ul class="advice cartes">${q.joueurs.map(carte).join('')}</ul>`
    + (inc.length ? `<p class="note">Départ absent de l'univers publié (colonie trop récente ?) : ${inc.map(coordLink).join(', ')}.</p>` : '');
}

/**
 * L'attaque et l'espionnage entrants, en tête de la page. La nuit, elle, se
 * lit planète par planète (« Ce soir ») : le plan de la nuit de l'ancien
 * onglet Sécurité calculait la mise à l'abri une seconde fois, et n'en
 * donnait pas la même destination (ENH-678).
 * @param {object[]} acts les cartes de la connexion en cours, pour les dépenses d'urgence
 * @returns {{alerte:string, bloc:string}} ce qui presse, et les flottes en vol
 */
function securiteHtml(acts){
  const now = Date.now(), esp = espionnagesEntrants(now);
  return {alerte: attaqueHtml(planSecurite('attaque', now, acts), now) + attaquantsHtml(attaquants(now)) + esp.map(e => `<div class="card"><p><span class="pill warn">Important</span> Espionnage en cours sur ${esc(e.p.name)}, attaque possible <span class="note">(arrivée ${formatTime(e.v.arrivee)})</span>.</p></div>`).join(''), bloc: volsHtml()};
}
/** Les flottes en vol, repliées en bas de la page. */
function volsHtml(){
  const mv = mouvements().filter(v => v.arrivee > Date.now());
  return `<details class="card"${fold('vols', false)}><summary data-fold="vols">Flottes en vol <span class="note">${mv.length}</span></summary>${mv.length ? `<ul class="advice cartes">${mv.map(volEnCours).join('')}</ul>` : '<p class="note">Aucune flotte en vol vue. Ouvre l\'encart des événements ou la page Mouvements de flotte : le copilote ne lit que ce que le jeu affiche.</p>'}</details>`;
}

/** @param {number} [etape] 0 à 2 ; l'étape en cours par défaut. */
export function profilCard(etape){
  if(S.profil.set) return '';
  const p = S.profil, e = Math.max(0, Math.min(2, etape == null ? profilEtape : etape));
  const titres = ['Tu joues comment ?', 'Quelle classe veux-tu viser ?', 'Tu passes souvent ?'];
  const notes = [
    'Le plan ne vise pas la même chose selon ta façon de jouer, et les cartes ne se rangent pas dans le même ordre. Tu pourras en changer dans Réglages.',
    `${PROFILS.styles[p.style] ? `Pour un ${esc(PROFILS.styles[p.style].n)}, la classe conseillée est <b>${esc(PROFILS.classes[classeSuggeree()])}</b>. ` : ''}Tu peux en viser une autre : le copilote le dira, il ne t'en empêchera pas.`,
    'Ta présence décide de ce qui passe devant : qui passe peu met ses ressources à l\'abri avant tout le reste.',
  ];
  const ligne = (attr, k, lib, aide, actif) =>
    `<li><button class="btn sm ${k===actif?'primary':'ghost'} choix" data-${attr}="${k}">${esc(lib)}</button><span class="why">${aide}</span></li>`;
  const corps = e === 0
    ? Object.entries(PROFILS.styles).map(([k,s]) => ligne('pstyle', k, s.n, esc(s.aide), p.style)).join('')
    : e === 1
    ? Object.entries(PROFILS.classes).map(([k,l]) => ligne('pclasse', k, l,
        k === classeSuggeree() ? '<b>Conseillée pour ton style.</b>' : k === '' ? 'Le copilote prendra celle que ton style conseille.' : '', p.classe)).join('')
    : Object.entries(PROFILS.activites).map(([k,a]) => ligne('pactivite', k, a.n, esc(a.aide), p.activite)).join('');
  // L'écart de classe se dit là où le joueur choisit la classe, pas ailleurs.
  const ecart = e === 1 ? classeEcart() : '';
  return `<div class="card"><div class="row spread"><h2>${esc(titres[e])}</h2><span class="pill info">Étape ${e+1} sur 3</span></div>
    <p class="note">${notes[e]}</p>
    <ul class="advice mt-2">${corps}</ul>
    ${ecart ? `<p class="note">${esc(ecart)}</p>` : ''}
    ${e || p.style ? `<div class="row">${e ? `<button class="btn sm ghost" data-petape="${e-1}">Revenir</button>` : ''}${p.style
      ? `<button class="btn sm ghost" data-pferme="1">Fermer</button>` : ''}</div>` : ''}
  </div>`;
}
/* Le profil en place, là où le joueur lit ses cartes : la ligne se voit sans
   rien ouvrir, et les focus sont à un clic — c'est l'ordre des cartes qu'il
   vient vérifier en les cochant. */
function profilBloc(){
  if(!S.profil.set) return '';
  const ec = classeEcart();
  return `<details class="card ligne"${fold('profil', false)}><summary data-fold="profil"><b>Ton profil</b> <span class="note">${esc(profilLigne())}</span></summary>
    <div class="chips mt-2">${profilFocusHtml()}</div>
    <p class="note mt-2">Un focus remonte ses cartes sans remplacer ton style, et il y reste tant que tu ne le décoches pas. Les formes de vie n'en relèvent pas : leur place se règle dans Réglages.${ec ? ' ' + esc(ec) : ''}</p>
    <p class="note" id="pfMuets"></p>
    <div class="mt-2">${profilFlotteHtml()}</div>
    <div class="row mt-2"><button class="btn sm ghost" data-refaire="1">Refaire le questionnaire</button></div>
  </details>`;
}

export const VIEWS_AUJOURDHUI = {
/* ENH-678 : tout sur une page, dans l'ordre où le joueur en a besoin. Ce qui
   ne demande aucun geste (priorités, flottes, mis de côté) attend replié en bas. */
today(){
  return cardLayout('today', {plan: ['tdSecuAlerte', 'tdSoir', 'tdNow', 'tdPrios', 'tdVols', 'tdCote',
    /* ENH-409 : les fins de file, tout en bas, sans recouvrir le reste. */
    'tdFinis'].map(id => `<div id="${id}"></div>`).join('')});
},
};

/* ENH-644 : une carte recomposée sur la page lue dit ses nouveaux vaisseaux
   dans son itinéraire, pas ceux que le plan avait comptés. */
export function vaisseauxRecomposes(x){
  return x.recomposee && x.whatHtml ? Object.assign({}, x, {whatHtml: x.whatHtml.replace(/<span class="vx">[^<]*<\/span>/, `<span class="vx">${esc(vaisseauxTexte(x.ships))}</span>`)}) : x;
}
/**
 * ENH-644 : une carte que la page Flotte refuse se lit comme une attente : ce
 * que la page a montré, et le premier vol qui ramène ce qui manque.
 * @param {{x:object, v:{raison:string, libreA?:number}}} r
 * @returns {{crit:boolean, p:number, html:string}}
 */
export function attenteAuSol({x, v}){
  const quand = v.libreA ? formatTime(v.libreA) : '';
  const [wi, wb] = whyParts([v.raison + ` La carte revient dans À faire quand la page montrera ces vaisseaux${quand ? `, au plus tôt au retour de ${quand}` : ''}.`], 'sol:' + (x.id || x.p + ':' + x.dest), {complet:true});
  return {crit:false, p:x.p, html:`<li class="wait">` + gabLigne({nom:`<span class="note">Page Flotte</span> ${esc(x.what)}`, echeance:quand ? `vers ${quand}` : 'à la prochaine lecture', wi, wb}) + `</li>`};
}

/** Écrit un bloc de la page, s'il est à l'écran. */
function garnis(id, html){ const el = document.getElementById(id); if(el) el.innerHTML = html; }
/** « File vide sur C 90 3 », lu sous C 90 3, ne redit pas la planète. */
function sansPlanete(t, p){ return p ? String(t || '').replace(` sur ${p.name}`, '') : t; }
/** Une carte du plan en quelques mots, pour la ligne repliée d'une planète. */
function courtDe(x){
  const d = x.dest && planeteEn(x.dest), vers = d && !x.destLune ? ` → ${d.name}` : '';
  if(x.abri) return `Mettre à l'abri${vers}`;
  if(x.kind === 'transfer') return `Envoyer ${chargeTexte(x.res)}${vers}`;
  const tete = String(x.whatHtml || '').split('<')[0].split(' · ')[0].trim();
  return tete && vers ? tete + vers : x.titre || x.what;
}
export const REFRESH_AUJOURDHUI = {
today(){
  /* L'historique des débordements avance avec le relevé : c'est lui qui dit,
     plus bas, si le hangar se justifie (sept jours glissants). */
  try{ surplusNote(Date.now()); }catch(e){ console.error('Copilote : historique des débordements', e); }
  const night = !!S.day.night;
  /* Mode nuit : ni construction ni recherche à lancer, le panneau ne doit
     montrer que la mise à l'abri. On vide une copie : le plan est gardé
     quelques secondes (simulateDay) et sert aussi aux autres onglets, qui
     comptaient sinon sur un plan vidé ici. */
  const brut = simulateDay();
  const plan = night ? Object.assign({}, brut, {sessions: brut.sessions.map(x => Object.assign({}, x, {acts:[], waits:[]}))}) : brut;
  const s0 = plan.sessions[0];
  const nowParts = [], a0 = actsVus(s0);
  /* Un rapatriement proposé dit aussi quels vaisseaux faire suivre pour
     rapprocher l'arrivée de sa flotte cible. Copie de l'acte : le plan le garde tel quel. */
  if(!night && a0.some(a=>a.kind==='transfer')){
    const fcR = flotteCible(plan.now);
    a0.forEach((a, i) => { if(a.kind !== 'transfer') return;
      const dst = S.planets.find(p => p.coords === a.dest), aj = flotteAjout(fcR, S.planets[a.p], dst);
      if(aj) a0[i] = Object.assign({}, a, {why: [a.why, aj].filter(Boolean).join(' ')}); });
  }
  const toutes = dailyMissions(night ? undefined : plan);
  /* ENH-644 : la page Flotte que le joueur vient d'ouvrir fait foi. Une carte
     qui demande plus de vaisseaux qu'elle n'en montrait est recomposée, ou
     attend avec ce que la page a dit, au lieu de rester dans À faire. */
  const sol = trieAuSol(toutes.filter(m=>!missionDone(m) && !refused('m:'+m.id)), a0, plan.now);
  const lesMissions = sol.missions.map(vaisseauxRecomposes), refuseesSol = sol.refusees;
  a0.splice(0, a0.length, ...sol.acts);
  /* ISS-481 : tous les emplacements de flotte pris, un envoi proposé serait
     refusé par le jeu. Il attend, et revient au premier retour : le plan est
     recalculé à chaque relevé. La bande de la page du jeu ne le montre pas
     non plus. */
  const plein = emplacementsPleins(plan.now);
  const attendVol = x => !!plein && !x.info && prendUnEmplacement(x);
  const missions = lesMissions.filter(m => !attendVol(m)), missionsVol = lesMissions.filter(attendVol).filter(meteoVoit);
  /* La page du jeu surligne ce que le plan recommande et pose la bande du bas.
     Elle n'en fait rien d'autre : aucun clic, aucun envoi, ce sont des repères.
     Publié ici, après les missions, parce que la bande les porte. */
  if(IS_EXT) try{ publieSkin(gameSkin(s0.acts, missions, s0.waits, plan), Date.now()); }catch(e){}
  /* Les focus qui n'ont rien à déplacer en ce moment : leur catégorie existe,
     mais aucune carte à l'écran ne la porte. C'est dit ici et non à la
     composition de la carte, parce que seul le rafraîchissement connaît le
     plan — et dit, parce qu'une case qui ne peut rien faire sans l'annoncer
     laisse croire que le panneau ne répond pas. Le poids, lui, reste juste :
     la catégorie est bien poussée, il n'y a simplement rien à pousser. */
  const pfMuets = document.getElementById('pfMuets');
  if(pfMuets){
    const portees = new Set(missions.map(catMission)
      .concat([].concat(...plan.sessions.map(x=>x.acts.map(catActe)))).filter(Boolean));
    const muets = Object.values(PROFILS.focus)
      .filter(f=>f.cats.every(c=>!portees.has(c))).map(f=>f.court || f.n);
    pfMuets.textContent = muets.length
      ? `Rien à déplacer pour l'instant, aucune carte n'en relève : ${muets.join(', ')}.` : '';
  }
  const timed = missions.filter(meteoVoit).filter(m=>m.at && m.at > plan.now), slotMs = new Map();
  for(const m of timed){ let host = null; for(const x of plan.sessions) if(x.T <= m.at) host = x; if(host && host!==s0){ if(!slotMs.has(host)) slotMs.set(host, []); slotMs.get(host).push(m); } else m.at = 0; }
  const nowMs = missions.filter(meteoVoit).filter(m=>!m.info && !(m.at && m.at > plan.now && [...slotMs.values()].some(l=>l.includes(m))));
  /* Une information se lit là où elle sert : une limite d'expédition sur la
     page Expédition, le plafond de planètes sur Colonie (ENH-678). */
  const infoMs = missions.filter(meteoVoit).filter(m=>m.info && missionPage(m) === 'plan');
  /* Ce qui partira plus tard ce soir : l'heure et la destination, sans geste. */
  const soirMs = [].concat(...slotMs.values());
  const taskHtml = m=>{
    /* Une carte à itinéraire (ENH-83, ENH-150) ne dit plus sa phrase : les
       pastilles la remplacent. La phrase reste au survol, entière : c'est
       aussi celle que la bande de la page du jeu affiche. Le libellé est la
       rubrique affichée (`rubrique`), qui peut différer de la rubrique
       logique (`q`). */
    const ck = missionKey(m); uiVu(ck);
    // La carte de mission ne pose pas sa raison sur sa face : le ⓘ la garde entière.
    const [wi, wb] = whyParts([m.why], ck, {how: m.how, complet: true});
    /* Un itinéraire nomme déjà ses deux planètes : l'étiquette en pastille
       redisait l'une d'elles sous le vol (ENH-205). */
    const iti = /class="route"/.test(m.whatHtml || '');
    /* ENH-325 : gabarit A. Une planète nommée dans la rubrique l'est déjà par
       la ligne au-dessus ; une étiquette d'envoi garde sa pastille. « À
       recopier » passe derrière le ⓘ : Préparer pose déjà les valeurs. */
    const meta = (iti ? '' : (m.tags||[]).filter(t => !S.planets[m.p] || t !== S.planets[m.p].name).map(planetTag).join('')) + (m.sol ? `<span>${esc(m.sol)}</span>` : '');
    const cp = copyChips(m);
    let [wi2, wb2] = [wi, wb];
    if(cp){ if(!wb2) [wi2, wb2] = whyParts(['Si la page du jeu ne reprend pas les valeurs :'], ck, {complet:true}); wb2 = wb2.replace(/<\/div>$/, cp + '</div>'); }
    const btns = `<button class="btn sm" data-done="${esc(m.fait || m.id)}"${m.mark?` data-mark="${m.mark.join(',')}"`:''}>Fait</button>${noBtn(m.no || 'm:'+m.id)}`;
    return `<li class="task" data-ck="${esc(ck)}"${gabNiv(m.sev || 'info')}${goAttr(missionGo(m))}>` + gabCarte({sev:m.sev, sur:rubrique(m.rubrique||m.q||'À faire', !!S.planets[m.p]), titre:`<span${m.whatHtml ? ` title="${esc(m.what)}"` : ''}>${m.whatHtml || esc(m.what)}</span>`, faits:meta, wi:wi2, wb:wb2, boutons:btns}) + `</li>`;
  };
  /* Une carte « Urgent » passe la limite. */
  const tache = m => ({html: taskHtml(m), crit: m.sev === 'bad'});
  /* `p` : l'indice de la planète où la carte se joue, pour la ranger sous elle. */
  /* ENH-419 : tout ce qui se fait maintenant se lit dans À faire : les alertes
     que le plan ne sert pas et les ressources au plafond qui ont un remède y
     rejoignent les cartes du plan. La nuit, rien ne se lance : elles
     descendent dans Conseils. Un seul calcul de ce qui se fait (ENH-279) :
     cette page, la météo et Empire lisent le même. */
  const af = aFaire(plan), iDe = pid => S.planets.findIndex(p => p.id === pid);
  const alertesIci = night ? [] : af.alertes.filter(l => l.aFaire && meteoVoit(l));
  const plafondsIci = night ? [] : af.surplus.filter(x => x.aFaire && meteoVoit({pid:x.p.id}));
  const alerteCarte = l => { const p = iDe(l.pid); return {html: conseilHtml(l, !S.planets[p]), crit: l.sev === 'bad', p, court: sansPlanete(l.what, S.planets[p])}; };
  /* ENH-490 : une ressource qui se règle en dépensant n'est plus qu'une carte
     « Dépenser » ; deux ressources de la même planète servies par la même
     dépense n'en font qu'une. */
  const servies = new Set();
  const plafondCarte = x => {
    const sev = NIVEAU_SEV[niveauSurplus(x)] || 'warn', d = x.solutions.find(s => s.type === 'depense');
    const cle = d && `${x.p.id}|${d.what}`;
    if(cle && servies.has(cle)) return null;
    const memes = cle ? plafondsIci.filter(y => y !== x && y.p === x.p && y.solutions.some(s => s.type === 'depense' && s.what === d.what)) : [];
    if(cle) servies.add(cle);
    return {html: depenseCarte(x, memes) || surplusCarte(x), crit: sev === 'bad', p: S.planets.indexOf(x.p), court: d ? d.what : sansPlanete(x.c.what, x.p)};
  };
  const critiques = alertesIci.filter(l => l.sev === 'bad'), autres = alertesIci.filter(l => l.sev !== 'bad');
  /* Dans une planète : le critique d'abord, puis le plan dans son ordre, puis
     les plafonds, puis les autres alertes. */
  const cartesNow = critiques.map(alerteCarte)
    .concat(a0.filter(a => !attendVol(a)).map(a=>({html: actHtml(a, true, {sousPlanete: !!S.planets[a.p]}), crit: false, p: a.p, court: courtDe(a)})))
    .concat(nowMs.map(m => Object.assign(tache(m), {p: m.p, luneDe: m.luneDe, court: courtDe(m)})))
    .concat(plafondsIci.map(plafondCarte).filter(Boolean), autres.map(alerteCarte));
  /* ENH-311 : le rappel d'une livraison en route. Rien ne s'y lance avant
     l'arrivée : il vit dans En cours, en tête de sa planète (demande de
     Wilfried, 2026-12-21), pas dans À faire. */
  const livs = livraisonsEnRoute(plan, Date.now()).filter(l => meteoVoit({pid:S.planets[l.p].id}))
    .map(l => ({html: livraisonHtml(l), crit: false, p: l.p}));
  const RN = ['Métal','Cristal','Deutérium'];
  const missTxt = w => { return (w.miss||[]).map((x,j)=>x>0?`${RN[j]} ${fmt(x)}`:'').filter(Boolean).join(' · '); };
  /* Les conseils finançables plus tôt passent devant : ceux de maintenant sont
     déjà en tête, comme actions ; puis les attentes, de la plus courte à la
     plus longue. Un tri stable garde l'ordre du moteur à heure égale. Trié
     sur une copie : le plan est partagé avec les autres onglets. */
  const waits0 = s0.waits.filter(meteoVoit).sort((x,y)=>(isFinite(x.eta)?x.eta:Infinity) - (isFinite(y.eta)?y.eta:Infinity) || 0), 
    /* Une flotte lue dans le jeu a sa ligne dans Flottes en vol : la redire
       dans En cours remplissait la page de retours sans geste (ENH-678). */
    volsLus = mouvements().some(v => v.arrivee > plan.now), busy0 = plan.busy.filter(b => meteoVoit(b) && !(volsLus && b.q === 'Flotte'));
  /* Une attente, une ligne d'état (gabarit C) : le nom, l'heure à droite, ce
     qui manque dessous, le reste derrière le ⓘ. C'est la seule voix d'une file
     à l'arrêt depuis qu'elle ne se redit plus dans Conseils (ENH-678). */
  const attente = w => {
    /* Hors de portée du plan, l'heure vient de la seule production : une date
       lointaine se comprend mieux que « > 24 h ». */
    const at = w.fin && isFinite(w.fin.at) && w.fin.at > 0 ? w.fin.at : isFinite(w.eta) && w.eta > 0 ? plan.now + w.eta*1000 : 0;
    const reserve = !!(w.fin && w.fin.statut === 'maintenant'), jamais = !!(w.fin && w.fin.statut === 'jamais');
    const quand = reserve ? 'stock réservé' : at ? formatTime(at) : jamais ? '> 24 h' : 'à livrer';
    const estime = /\s*\(prix et durée estimés\)$/.test(w.what), nom = w.what.replace(/\s*\(prix et durée estimés\)$/, '');
    const detail = [w.q ? w.q.split(' · ')[0] + '.' : '', w.fin && !reserve ? statutFinancement(w.fin) + '.' : isFinite(w.eta) ? '' : 'À faire livrer, ou agrandir le hangar.', estime ? 'Prix et durée estimés.' : '',
      reserve && !w.heldBy ? 'Le stock suffit, mais il sert d\'abord ce que le plan lance avant.' : '',
      w.why || '', w.heldBy ? `Retenu : tu épargnes pour ${w.heldBy}.` : ''].filter(Boolean);
    const [wi, wb] = whyParts([detail.join(' ')], 'attente:' + (w.k || '') + ':' + w.p + ':' + (w.lvl || ''), {complet:true});
    const manque = missTxt(w), sous = [manque ? `manque ${manque}` : '', w.heldBy ? `gardé pour ${esc(w.heldBy)}` : ''].filter(Boolean).join(' · ');
    return {crit:false, p:w.p, court:nom, quand, html:`<li class="wait">` + gabLigne({nom:(S.planets[w.p] ? '' : `<span class="note">${qHtml(w.q)}</span> `) + `<b>${esc(nom)}</b>`, echeance:quand, wi, wb:(sous ? `<p class="note c-manque">${sous}</p>` : '') + wb}) + `</li>`};
  };
  /* ISS-481 : un envoi qui attend une place se lit comme une attente : ce
     qu'il ferait, et l'heure où la première flotte rentre. */
  const volAttente = (p, nom, cle) => {
    const quand = plein.libre ? formatTime(plein.libre) : '';
    const [wi, wb] = whyParts([`Les ${plein.pris}/${plein.max} emplacements de flotte sont pris : le jeu refuserait l'envoi. La carte revient dans À faire dès qu'une flotte rentre${quand ? `, la première à ${quand}` : ''}.`], 'vol:' + cle, {complet:true});
    return {crit:false, p, court:nom, quand:quand ? `place à ${quand}` : 'prochain retour', html:`<li class="wait">` + gabLigne({nom:`<span class="note">Emplacement de flotte</span> ${esc(nom)}`, echeance:quand ? `libre à ${quand}` : 'au prochain retour', wi, wb}) + `</li>`};
  };
  const vols = !plein ? [] : missionsVol.map(m => volAttente(m.p, m.what, 'm:' + m.id))
    .concat(a0.filter(attendVol).map(a => volAttente(a.p, a.what, 'a:' + a.p + ':' + a.dest)))
    .concat(night ? [] : [].concat(...af.surplus.filter(x => x.volsEnAttente && niveauCompte(x.c.niveau) && meteoVoit({pid:x.p.id}))
      .map(x => x.volsEnAttente.map(v => volAttente(S.planets.indexOf(x.p), v.what, 's:' + x.p.id + ':' + x.k)))));
  /* Une file à l'arrêt que le plan sait remplir a déjà sa ligne d'attente ;
     celle qu'il n'a pas mise dans ses attentes se dit ici, une fois. */
  const ditEnAttente = new Set(waits0.map(w => w.p + '|' + w.what.replace(/\s*\(prix et durée estimés\)$/, '')));
  const files = night ? [] : af.alertes.filter(l => FILES_A_L_ARRET[l.regle] && !l.enCours && !l.aFaire && meteoVoit(l)).map(l => ({l, a:attenteDe(l)}))
    .filter(({l, a}) => { const cle = a && iDe(l.pid) + '|' + a.quoi; if(!a || ditEnAttente.has(cle)) return false; ditEnAttente.add(cle); return true; })
    .map(({l, a}) => { const [wi, wb] = whyParts([l.why], 'file:' + l.regle + ':' + l.pid, {complet:true}), manque = a.manque.map((x, j) => x > 0 ? `${RN[j]} ${fmt(x)}` : '').filter(Boolean).join(' · ');
      return {crit:false, p:iDe(l.pid), court:a.quoi, quand:esc(a.quand), html:`<li class="wait">` + gabLigne({nom:`${S.planets[iDe(l.pid)] ? '' : `<span class="note">${esc(FILES_A_L_ARRET[l.regle])}</span> `}<b>${esc(a.quoi)}</b>`, echeance:esc(a.quand || 'à livrer'), wi, wb:(manque ? `<p class="note c-manque">manque ${manque}</p>` : '') + wb}) + `</li>`}; });
  const lignesAttente = waits0.map(attente).concat(files, vols, refuseesSol.filter(r => meteoVoit(r.x)).map(attenteAuSol));
  const ligneEnCours = b => `<li class="busy"${goAttr(enCoursUrl(b))}>` + gabLigne({nom:`<span class="note">${rubrique(b.q, !!S.planets[b.p])}</span> ${esc(S.planets[b.p] ? String(b.what || '').replace(` · ${S.planets[b.p].name}`, '') : b.what)}`, echeance:`fin ${formatTime(b.end)}`}) + `</li>`;
  /* Une info sans planète parle de l'empire : un constat (gabarit B). */
  const info = m => { const sur = !!S.planets[m.p], [wi, wb, lead] = whyParts([m.why], 'info:' + m.id, {complet:sur});
    return sur ? `<li class="busy">` + gabLigne({nom:`<span class="note">${rubrique(m.q, true)}</span> ${esc(m.what)}`, wi, wb}) + `</li>`
      : `<li class="busy"${gabNiv('info')}${goAttr(m.url ? missionGo(m) : null)}>` + gabCarte({sev:'info', sur:qHtml(m.q), titre:esc(m.what), faits:(m.faits || []).map(f => `<span>${esc(f)}</span>`).join('') + (lead ? `<span>${esc(lead)}</span>` : ''), wi, wb}) + `</li>`; };
  /* ENH-678 : les seuls conseils qui servent, plus ce que le Marchand ou un
     retour vu à la phalange demandent au joueur. */
  const plafondsEcrits = new Set(plafondsIci), alertesEcrites = new Set(alertesIci);
  const conseils = af.alertes.filter(l => !alertesEcrites.has(l) && conseilUtile(l) && meteoVoit(l)).map(alerteCarte)
    .concat(af.surplus.filter(x => !plafondsEcrits.has(x) && surplusUtile(x) && meteoVoit({pid:x.p.id})).map(x => ({html:surplusCarte(x), crit:false, p:S.planets.indexOf(x.p)})))
    .concat(infoMs.filter(m => m.id !== 'colo-fly').map(m => ({crit:false, p:m.p, html:info(m)})));
  const soir = soirMs.map(m => { const d = planeteEn(m.dest), quand = formatTime(m.at), [wi, wb] = whyParts([m.why], 'soir:' + m.id, {complet:true});
    return {crit:false, p:m.p, quand, html:`<li class="wait">` + gabLigne({nom:m.abri ? `Mise à l'abri vers <b>${esc(d ? d.name : m.dest || '')}</b>` : `<span title="${esc(m.what)}">${esc(courtDe(m))}</span>`, echeance:`à ${quand}`, wi, wb}) + `</li>`}; });
  const vues = {afaire: cartesNow, attente: lignesAttente,
    encours: livs.concat(busy0.map(b=>({crit:false, p:b.p, html:ligneEnCours(b)})), infoMs.filter(m => m.id === 'colo-fly').map(m=>({crit:false, p:m.p, html:info(m)}))), soir, conseils};
  /* Rien à lancer ici : la prochaine fois que le plan y passe, s'il y passe. */
  const vide = p => { const i = S.planets.indexOf(p), x = plan.sessions.slice(1).find(x => actsVus(x).some(a => a.p === i));
    return `Rien à lancer pour l'instant.${x ? ` Prochaine action à <b>${formatTime(x.T)}</b>.` : ''}`; };
  const deLune = c => !!c.luneDe, seul = c => !S.planets[c.p] && !deLune(c);
  const empire = [].concat(...['afaire', 'attente', 'encours', 'soir', 'conseils'].map(k => vues[k].filter(seul)));
  /* Le profil est un réglage (ENH-75) : tant qu'il n'est pas posé, une ligne
     y mène, en tête de ce que le joueur vient lire. */
  const profil = S.profil.set ? '' : `<p class="note">Ton profil n'est pas encore posé : le plan suit un style par défaut. <button class="btn sm" data-goto="settings:jeu">Répondre aux trois questions</button></p>`;
  document.getElementById('tdNow').innerHTML = profil + `<div class="card plan-pl">${planetesHtml(vues, vide)}</div>` + lunesHtml(cartesNow.filter(deLune))
    + (empire.length ? `<div class="card plan-empire"><p class="plan-t">Pour tout l'empire</p>${listeCartes(empire, 'advice cartes')}</div>` : '');
  garnis('tdSoir', soirHtml(nowMs.filter(m => m.abri).length, plan.now));
  garnis('tdPrios', prioHtml(plan));
  const remets = noListe(toutes);
  garnis('tdCote', remets ? carteHtml('cote', `Mis de côté <span class="note">${coteN()}</span>`, remets, {pliable:true}) : '');
  garnis('tdFinis', finisHtml());
  /* Le compteur d'Expédition suit chaque relevé, page ouverte ou non. */
  expoCompte();
  /* L'attaque se calcule même en mode nuit : elle ne dort pas. Les conseils
     finançables maintenant, ceux de la première connexion, nourrissent les
     dépenses d'urgence ; vidés en mode nuit, le plan retombe sur le stock. */
  try{ const sc = securiteHtml(s0.acts); garnis('tdSecuAlerte', sc.alerte); garnis('tdVols', sc.bloc); }
  catch(e){ console.error('Copilote : plan de sécurité', e); }
  publieCritiques(plan.constats);
  masqueSiPerime();
},
};
/**
 * Au-delà de la durée de confiance, Plan ne montre plus de cartes
 * (demande de Wilfried, 2026-12-10) : une carte bâtie sur un relevé d'il y a
 * des heures promet ce que le jeu ne permet peut-être plus. Le bandeau dit
 * depuis quand et porte le bouton. L'alerte d'attaque et les fins de file
 * restent : elles ne proposent rien à faire sur la foi du relevé.
 */
function masqueSiPerime(){
  const d = donneesPerimees();
  if(!d.perime) return;
  const h = Math.floor(d.age / 3600e3), m = Math.floor(d.age / 60e3) % 60;
  const age = !isFinite(d.age) ? 'jamais relevé en entier' : `relevé d'il y a ${h ? `${h} h` : `${m} min`}`;
  const tn = document.getElementById('tdNow');
  if(tn) tn.innerHTML = `<div class="actu-requise"><b>Actualisation nécessaire</b>
    <p class="note">Données ${age} : les cartes reviennent après le relevé.</p>
    <button class="btn" data-maj>Actualiser</button></div>`;
  for(const id of ['tdSoir', 'tdPrios', 'tdVols', 'tdCote']) garnis(id, '');
}
/* Sous le filtre de la météo, seules les cartes de la planète choisie restent. */
export function actsVus(x){ return x.acts.filter(a=>a.kind !== 'expo' && meteoVoit(a)); }
