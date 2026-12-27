/* ---------- l'onglet Réglages ----------
   Le compte, le plan du jour, la sécurité, les formes de vie, les règles du
   moteur, les cases masquées et la version (`VIEWS_REGLAGES`,
   `REFRESH_REGLAGES`).

   Module des vues (issue #49), calé sur l'issue #9. app.js réassemble `VIEWS` et
   `REFRESH` à partir des morceaux de chaque onglet. Ce module emprunte encore
   à app.js le rendu et les calculs qui n'ont pas de module : ce cycle-là est
   toléré tant qu'app.js existe, et rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { esc, num, fmt } from '../core/format.js';
import {
  DEF, DEF_RATIO, defRatio, defAncre, DEF_DUREES, DEF_PLANCHERS,
  defPalierOpts
} from '../defense/defense.js';
import { raceDe, LIFEFORMS, lfIds } from '../formes-de-vie/cases.js';
import { RACE_SRC, nomRace, readLifeforms } from '../formes-de-vie/formes-de-vie.js';
import { simulateDay } from '../plan/journee.js';
import { hhmmDe, heureTxt, nightLen } from '../plan/nuit.js';
import { timeMode, srvOffSec, LOCAL_TZ, formatTime } from '../core/temps.js';
import { syncTemoin } from '../synchro/synchro.js';
import { FOCUS } from '../plan/priorites.js';
import { classeEcart, profilLigne, profilFocusHtml, profilFlotteHtml, profilAideHtml } from '../plan/profil.js';
import { REGLES_PAR_ID, NIVEAU_SEV, DOMAINES, regle, ignorerHeures, convoiSeuils, abriReglages, statutPill } from '../regles/moteur.js';
import { REGLES_ERR } from '../regles/fichier.js';
import { secu } from '../securite/securite.js';
import { actsVus, profilCard } from './aujourdhui.js';
import { SEV_LABEL } from './carte.js';
import { bascule, infoBulle } from './commun.js';
import { defModeleCarte, defPicker } from './defense.js';
import { MASQUE_CLES, masque, toutMasque, RELEVE_CONFIANCE } from './entete.js';
import { fold, cardLayout, carteHtml, PAGES_RANGEES, HABILLAGES, habillage } from './navigation.js';
import { VERSIONS, MAJ, plusRecente } from './version.js';
import { SONS } from '../minuteurs/sons.js';
import { SHIP_COURT } from '../flotte/vaisseaux.js';
import { APP_VERSION, VIEWS } from '../../app.js';
import { ORDRES_PLANETES, ordrePlanetesChoisi, planetesEnOrdre } from './ordre-planetes.js';
import { specialites, VOC_KEYS, VOC_NOM } from '../plan/vocations.js';
/* ENH-462 : chaque carte des Réglages se plie comme le reste du panneau, et
   garde son état d'une session à l'autre (`carteHtml`). */
const pli = (cle, titre, corps, ouvert = false) => carteHtml('reg:' + cle, titre, corps, {pliable:true, ouvert});
/** Réglages › Formes de vie : la race de chaque planète, d'où elle vient, et de quoi la corriger. */
function raceRows(){
  const ps = (S.planets || []).filter(p => lfIds(p).length || p.race);
  if(!ps.length) return '';
  return `<p class="note mt-2 mb-1"><b>Race par planète</b> — corrige-la si la lecture se trompe : la valeur posée à la main l'emporte.</p><ul class="list">${ps.map(p => {
    const r = raceDe(p), etat = r.conflit ? 'contradictoire' : r.race ? `${nomRace(r.race)} · ${RACE_SRC[r.src] || ''}` : 'inconnue';
    return `<li><span><b>${esc(p.name)}</b> <span class="note">${esc(etat)}</span></span><select data-race="${esc(p.id)}" class="w-auto"><option value="">Lire dans le jeu</option>${Object.entries(LIFEFORMS).map(([k, l]) => `<option value="${k}" ${p.race === k ? 'selected' : ''}>${esc(l.n)}</option>`).join('')}</select></li>`;
  }).join('')}</ul><div class="row mt-2"><button class="btn sm ghost" data-rescan="1" title="Oublie les noms lus et relance les conseils : utile après une mise à jour du jeu">Rescanner</button><span class="note">Les noms se relisent à la prochaine visite des pages Formes de vie.</span></div>`;
}

/**
 * Réglages › Règles : une ligne par règle, groupées par domaine, dans l'ordre
 * du fichier. Une règle à verrou garde sa case grisée et dit pourquoi : une case
 * qui ne fait rien sans le dire est un mensonge par omission.
 */
function reglesCard(){
  const ids = Object.keys(REGLES_PAR_ID);
  if(REGLES_ERR || !ids.length) return `<div class="card"><h2>Règles du moteur</h2><p class="note">${esc(REGLES_ERR || 'Aucune règle dans rules.json.')}</p></div>`;
  const ligne = id => {
    const r = regle(id);
    const champs = Object.keys(r.parametres || {}).map(k => `<label class="note row gap-1">${esc(k)}<input type="number" step="any" data-rg-p="${esc(id)}:${esc(k)}" value="${esc(r.parametres[k])}" class="court"></label>`).join('');
    return `<li><label class="ligne-interrupteur"><input type="checkbox" data-rg-on="${esc(id)}" ${r.on ? 'checked' : ''} ${r.verrou ? 'disabled' : ''} class="interrupteur">`
      + `<span><span class="pill ${NIVEAU_SEV[r.niveau] || 'info'}">${esc(SEV_LABEL[NIVEAU_SEV[r.niveau]] || r.niveau)}</span> <b>${esc(r.nom || id)}</b> <span class="note mono">${esc(id)}</span>`
      + statutPill(r.statut)
      + `${r.verrou ? `<br><span class="note">Toujours active : ${esc(r.pourquoi_verrou || 'la simulation en a besoin.')}</span>` : ''}</span></label>`
      + `${champs ? `<span class="row gap-2">${champs}</span>` : ''}</li>`;
  };
  /* Un volet par domaine (ENH-133) : à plat, vingt règles sous de petits titres
     gris ne montraient pas où finissait « Ressources » et où commençait
     « Installations ». Fermés par défaut, pour n'ouvrir que ce qu'on règle ; le
     compteur et les « à valider » restent lisibles volet fermé. */
  const groupes = Object.entries(DOMAINES).map(([d, n]) => {
    const l = ids.filter(id => REGLES_PAR_ID[id].domaine === d);
    if(!l.length) return '';
    const av = l.filter(id => regle(id).statut === 'a_valider').length;
    return `<details class="volet"${fold('regles:' + d, false)}><summary data-fold="regles:${d}"><span>${esc(n)}</span> <span class="note">${l.filter(id => regle(id).on).length} sur ${l.length} actives${av ? ` · <span class="pill info">${av} à valider</span>` : ''}</span></summary>`
      + `<ul class="list">${l.map(ligne).join('')}</ul></details>`;
  }).join('');
  return `<details class="card"${fold('regles', false)}><summary data-fold="regles">Règles du moteur <span class="note">${ids.filter(id => regle(id).on).length} sur ${ids.length} actives</span> ${infoBulle('<p class="note">Décocher une règle l\'éteint : sa carte ne sort plus, et elle ne compte plus sur l\'icône. Les seuils se changent ici ; le reste vit dans <code>rules.json</code>.</p>')}</summary>
    <p class="note mt-2">Ce que le copilote surveille sur chaque planète, et ce que le plan en fait.</p>
    <label class="note row gap-1 mt-2">« Ignorer » met une carte de côté pendant <input type="number" step="1" min="1" data-ign-h value="${esc(ignorerHeures())}" class="court"> h</label>
    <label class="note row gap-1 mt-2">Un rapatriement part s'il porte au moins <input type="number" step="50000" min="0" data-convoi-min value="${esc(convoiSeuils().min)}"> en équivalent métal, et brûle au plus <input type="number" step="1" min="0" max="100" data-convoi-carbu value="${esc(Math.round(convoiSeuils().carburant * 1000) / 10)}" class="court"> % de sa valeur en carburant</label>
    ${groupes}</details>`;
}
/* Les trois menus du haut se ressemblent et ne disent pas la même chose : le
   premier dit ce que le plan vise, les deux autres seulement quand la recherche
   et les formes de vie passent dans la journée. Rien à l'écran ne le disait, et
   on cherchait la recherche dans la priorité. Chaque menu porte donc, sous lui,
   ce que le choix en place fait vraiment — c'est la phrase, pas l'étiquette,
   qui répond à « c'est quoi ce réglage ». */
const AIDE_JOUR = {
  focus: {t:'Ce que ton style vise', v:{
    equi: 'Les paliers qui servent l\'économie et la flotte à la fois, et d\'abord les plafonds que tu touches tous les jours : expéditions, emplacements de flotte.',
    ecocol: 'Des mines, et une planète de plus dès qu\'Astrophysique l\'autorise : une colonie rapporte alors plus qu\'un niveau de recherche.',
    eco: 'Des mines, rien d\'autre : le plan ne colonise pas, et la recherche vise la production — Énergie, Laser, Ion, Plasma.',
    fleet: 'Combustion, Impulsion, Ordinateur, Hyperespace : de quoi faire voler plus d\'expéditions et de pillages. Le plan colonise encore.',
    raid: 'Espionnage, Combustion, Impulsion 5 et Ordinateur : voir les inactifs, y aller vite, en mener plusieurs à la fois. Pas de technologie de combat — l\'onglet Cibles ne pille que ce qui ne tire pas. Le plan colonise encore.',
  }},
};
const MASQUE_NOMS = {pub: 'Masquer la pub', bandeau: 'Masquer la bannière', chat: 'Masquer le chat'};
const MASQUE_NOTES = {
  pub: 'Bannières publicitaires et encarts promotionnels.',
  bandeau: 'La barre Gameforge en haut de page : compte, lobby, liens externes.',
  chat: 'La barre de chat et ses fenêtres repliées. Un nouveau message fait sortir une pastille dans le coin ; un clic dessus rouvre le chat jusqu\'à la page suivante.'
};
/** Les trois cases, telles que les Réglages les montrent. */
function masqueCases(prefixe){
  return MASQUE_CLES.map(k=>bascule(prefixe + k, `data-masque="${k}"`, MASQUE_NOMS[k], masque[k], MASQUE_NOTES[k])).join('');
}

/* ---------- daily missions ---------- */
/**
 * Pastilles des réglages : une espèce lue sur une planète s'affiche sans case,
 * les autres restent à cocher.
 * @returns {string}
 */
function lfSettingsHtml(){
  const lues = readLifeforms();
  return Object.entries(LIFEFORMS).map(([k,l]) => lues.includes(k)
    ? `<span class="pill good choix"><input type="checkbox" checked disabled class="w-auto mr-2">${l.n} · lue sur tes planètes</span>`
    : `<label class="pill ${S.lf.found.includes(k)?'good':'info'} choix"><input type="checkbox" data-lf="${k}" ${S.lf.found.includes(k)?'checked':''} class="w-auto mr-2">${l.n}</label>`).join('');
}
/* ENH-436 : le groupe de chaque planète, Auto par défaut. Auto montre ce que
   la position donne : le joueur voit d'un coup d'œil ce qu'il corrige. */
function groupesPlanetesHtml(){
  if(!S.planets.length) return '';
  const auto = specialites(), choix = S.settings.grpPl || {};
  return `<h3 class="mt-2">Groupe de chaque planète ${infoBulle('Le carré et le rangement « Ressource » suivent ce choix. Auto suit la position : 1 à 3 cristal, 4 à 10 métal, 11 à 15 deutérium. Le plan fait monter la mine du groupe jusqu\'à la plus haute mine de la planète.')}</h3>
      <div class="grid large">${S.planets.map(p => `<label class="f">${esc(p.name)}<select data-grp-pl="${esc(p.id)}"><option value="">Auto${auto[p.id] ? ` (${VOC_NOM[auto[p.id]]})` : ''}</option>${VOC_KEYS.map(k => `<option value="${k}"${choix[p.id] === k ? ' selected' : ''}>${VOC_NOM[k]}</option>`).join('')}</select></label>`).join('')}</div>`;
}

export const VIEWS_REGLAGES = {
settings(){
  const s=S.settings, d=S.day;
  const ecart = classeEcart();
  /* ENH-54 : treize cartes empilées faisaient une page de 5 800 px. Elles se
     rangent en cinq onglets (CARTES.settings) ; toutes restent dans le DOM,
     masquées, pour que REFRESH.settings et bind() les trouvent. */
  return cardLayout('settings', {
    jeu: `
    ${profilCard()}
    ${pli('profil', `Profil ${infoBulle('<p class="note" id="aideJour"></p>')}`, `
      <div class="note">${S.profil.set ? `Ton profil : <b>${esc(profilLigne())}</b>.` : 'Pas encore renseigné : réponds aux trois questions juste au-dessus.'}${S.profil.set ? ' ' + infoBulle(profilAideHtml(), 'Ton profil en détail') : ''}</div>
      ${S.profil.set ? `<div class="mt-2">${profilFocusHtml()}</div>` : ''}
      ${ecart ? `<p class="note">${esc(ecart)}</p>` : ''}
      <div class="mt-2">${profilFlotteHtml()}</div>
      <div class="row"><button class="btn sm ghost" data-refaire="1">Refaire le questionnaire</button></div>`, true)}
    ${pli('journee', 'Ma journée', `
      <div class="grid">
        <label class="f">Je me connecte toutes les<select id="dInt" data-day="interval">${[30,60,90,120,180].map(v=>`<option value="${v}" ${+d.interval===v?'selected':''}>${v} min</option>`).join('')}</select></label>
        <label class="f">Horizon<select id="dHz" data-day="horizon">${[12,24,48].map(v=>`<option value="${v}" ${+d.horizon===v?'selected':''}>${v} h</option>`).join('')}</select></label>
        <label class="f">Nuit : de (heure) — coucher<input id="dNs" type="time" data-day="nightStart" value="${hhmmDe(d.nightStart)}"></label>
        <label class="f">à (heure) — réveil<input id="dNe" type="time" data-day="nightEnd" value="${hhmmDe(d.nightEnd)}"></label>
      </div>
      <div class="bascules">
        ${bascule('dUneCible', 'data-day="uneCible"', 'Une cible à la fois', !!d.uneCible, 'Les stocks et les transporteurs de tout l\'empire vont d\'abord à ta cible de tête, jusqu\'à ce qu\'elle soit payée ; les suivantes attendent. Plus rapide pour elle, mais les mines des autres planètes s\'arrêtent pendant ce temps et le stock se concentre sur une seule planète. À chaque cible posée, le copilote te propose un ordre.')}
        ${bascule('dLaisser', 'data-day="laisserProduire"', 'Sans priorité : laisser produire', !!d.laisserProduire, 'Quand tu n\'as posé aucune priorité, le copilote n\'épargne plus pour ses propres choix (Astrophysique au plafond des planètes…) et n\'envoie plus de convoi pour remplir une file vide : chaque planète construit avec ce qu\'elle produit. Les hangars qui débordent et une planète à court d\'énergie restent servis. Une priorité posée, et le plan reprend la main.')}
        ${bascule('dOrion', 'data-day="orion"', 'Cartes des missions Orion', !!d.orion, 'Maintenant propose les livraisons du Scanner d\'anomalies qui rapportent plus que leur lithium, et rappelle une récompense à encaisser. Le gain par mission reste petit face à une expédition : utile surtout quand ton lithium déborde. Éteint, aucune carte Orion, récompense comprise.')}
        ${bascule('dNuitAuto', 'data-day="nuitAuto"', 'Mode nuit automatique', d.nuitAuto !== false, 'Il s\'allume seul avant le coucher, une fois par nuit ; éteint à la main (bouton 🌙 en haut), il attend la nuit suivante.')}
      </div>
      <div class="grid">
        <label class="f">Allumage avant le coucher<select id="dNuitAv" data-day="nuitAvance">${[0.5,1,2,3].map(v=>`<option value="${v}" ${+d.nuitAvance===v?'selected':''}>${v < 1 ? '30 min' : v + ' h'}</option>`).join('')}</select></label>
        <label class="f"><span>Retour vers (heure) ${infoBulle(`Vide : retour dans ${nightLen()} h, la durée de la nuit.`)}</span><input id="dBack" type="time" step="3600" data-day="backHour" value="${d.backHour==null?'':hhmmDe(d.backHour)}"></label>
      </div>
      <p class="note" id="daySum"></p>`)}
    ${pli('fdv', 'Formes de vie découvertes', `
      <div class="chips">${lfSettingsHtml()}</div>
      <p class="note">Copilote s'en sert pour te conseiller la forme de vie de tes colonies.</p>
      ${raceRows()}`)}
    ${pli('bonus', 'Bonus', `
      <div class="bascules">
        ${bascule('sGeo','data-set="geo"','Géologue (+10 % production)', s.geo)}
        ${bascule('sEng','data-set="eng"','Ingénieur (+10 % énergie)', s.eng)}
        ${bascule('sOver','data-set="crawlerOverload"','Foreuses en surcharge 150 %', s.crawlerOverload, 'Moitié plus de bonus, énergie doublée. À régler comme dans le jeu.')}
        ${bascule('sColCargo','data-set="colCargo"','Collecteur : +25 % soute transporteurs', s.colCargo)}
      </div>
      <div class="grid">
        <label class="f">Ratio d'échange M:C:D<input id="sRatio" data-set="ratio" value="${s.ratio.join(':')}"></label>
      </div>`)}
    ${pli('energie', `Énergie ${infoBulle('<p class="note">Sans cette case, le copilote ne propose que la centrale solaire et la centrale de fusion. Planète par planète, le réglage se surcharge dans l\'onglet Planètes.</p>')}`, `
      <div class="bascules">
        ${bascule('sSats','data-set="sats"','Autoriser les satellites solaires dans les recommandations', s.sats, 'Moins chers que la centrale sur une planète chaude, mais un satellite part en débris au premier raid, grossit le butin de l\'attaquant, et l\'énergie retombe avec lui. Ceux que tu as déjà posés comptent dans ta production, réglage ou non.')}
      </div>`)}`,
    affichage: `
    ${pli('allure', `Allure du panneau ${infoBulle('<p class="note">Relief suit le clair ou le sombre de ton système ; les trois autres sont sombres. Le changement se voit tout de suite, sur toutes les pages.</p><p class="note mt-2">Les cartes et les sections que tu as ouvertes ou fermées le restent, sur ce poste, d\'une page et d\'une session à l\'autre. « Réinitialiser l\'affichage des cartes » les remet comme au premier jour : alertes ouvertes, le reste fermé.</p>')}`, `
      <div class="grid large">
        <label class="f">Thème<select id="sSkin" data-set="skin">${Object.entries(HABILLAGES).map(([k,l])=>`<option value="${k}" ${habillage()===k?'selected':''}>${l}</option>`).join('')}</select></label>
        <label class="f"><span>Heures affichées${LOCAL_TZ ? ' ' + infoBulle(`Fuseau local : ${esc(LOCAL_TZ)}`) : ''}</span><select id="sTz">${[['local','Heure locale'],['server','Heure du serveur']].map(([k,l])=>`<option value="${k}" ${timeMode===k?'selected':''}>${l}</option>`).join('')}</select>${timeMode === 'server' && srvOffSec() == null ? '<span class="note">Heure du serveur pas encore lue : les heures restent en heure locale jusqu\'à la prochaine page du jeu.</span>' : S.srvTz && S.srvTz.ok === false ? '<span class="note">Décalage du serveur non vérifié sur la dernière page : le dernier connu sert.</span>' : ''}</label>
      </div>
      <div class="bascules">
        ${bascule('sMuet','data-set="muet"','Couper le son', s.muet, 'Plus de carillon à la fin d\'un minuteur, et les notifications du navigateur arrivent sans bruit.')}
      </div>
      <div class="row"><label class="f">Sons ${infoBulle('Ce que joue le panneau quand une fin demande un geste de ta part. UwU : petits bips aigus et « nya~ » kawaii. Panneau fermé, la notification du navigateur garde le son de ton système.')}<select id="sSons" data-set="sons">${Object.entries(SONS).map(([k,p])=>`<option value="${k}" ${(SONS[s.sons]?s.sons:'classique')===k?'selected':''}>${p.nom}</option>`).join('')}</select></label>
        <button class="btn sm ghost" type="button" id="sonsEcoute">Écouter</button></div>
      <div class="row"><button class="btn ghost" id="uiReset">Réinitialiser l'affichage des cartes</button></div>`)}
    ${pli('page', `Page du jeu ${infoBulle('<p class="note">Masqué, pas supprimé : les éléments restent dans la page et le jeu marche comme avant. La barre de ressources, les planètes, le menu et les alertes du jeu ne se masquent jamais. Chaque choix s\'applique tout de suite, dans tous les onglets ouverts, et se retrouve au prochain lancement.</p>')}`, `
      <div class="bascules">
        ${masqueCases('sMq')}
        ${bascule('sLean','data-set="lean"','Épurer la page du jeu', s.lean, 'En-tête et pied de page en moins ; fond sombre, menu plus grand.')}
        ${bascule('sNoShop','data-set="noshop"','Masquer les menus payants', s.noshop, 'Marchand, Mess des officiers, boutiques.')}
      </div>
      <div class="row"><button class="btn" type="button" data-masque-tout>${toutMasque() ? 'Tout afficher' : 'Tout masquer'}</button></div>
      <h3 class="mt-2">Liste des planètes ${infoBulle('Range la liste des planètes du jeu, et les listes par planète de ce panneau, autrement que dans l\'ordre du jeu. Éloignement : la planète mère, puis la distance de vol depuis elle. Ressource : métal, cristal, deutérium, puis l\'éloignement. Le jeu garde son ordre, ses flèches « planète précédente / suivante » aussi, et le plan ne change pas.')}</h3>
      <div class="grid large">
        <label class="f">Ordre<select id="sOrdrePl" data-set="ordrePl">${Object.entries(ORDRES_PLANETES).map(([k,l])=>`<option value="${k}" ${ordrePlanetesChoisi()===k?'selected':''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="bascules">
        ${bascule('sIciPl','data-set="iciPl"','Surligner la planète ouverte', s.iciPl !== false, 'Dans la liste des planètes du jeu, la planète où tu es porte un fond vert, une barre à gauche et un contour.')}
        ${bascule('sCarrePl','data-set="carrePl"','Carré de ressource', s.carrePl, 'Devant chaque nom de la liste du jeu, un carré à la couleur du groupe de la planète, choisi plus bas.')}
      </div>
      ${groupesPlanetesHtml()}
      <p class="note">Allure seulement : rien ne change dans les calculs.</p>`)}`,
    moteur: `
    ${reglesCard()}`,
    donnees: `
    ${pli('releve', 'Relevé du jeu', `
      <p class="note">${S.syncAt ? `Dernière synchro : ${esc(formatTime(S.syncAt))}.` : 'Pas encore de synchro : ouvre une page du jeu.'}</p>
      <div class="grid">
        <label class="f"><span>Données sûres pendant ${infoBulle(`Au-delà, « Actualiser » sort et Plan remplace ses cartes par « Actualisation nécessaire » : une carte bâtie sur un vieux relevé peut proposer ce que le jeu ne permet plus. Rien ne se relit tout seul : c'est ton clic qui relance le relevé.`)}</span><select id="sConfiance" data-set="confiance">${RELEVE_CONFIANCE.map(v=>`<option value="${v}" ${(RELEVE_CONFIANCE.includes(+s.confiance) ? +s.confiance : 30)===v?'selected':''}>${v < 60 ? v + ' min' : v/60 + ' h'}</option>`).join('')}</select></label>
      </div>`)}
    ${pli('sauvegarde', `Sauvegarde ${infoBulle('<p class="note">Tes choix (réglages, profil, priorités, cartes faites ou mises de côté, choix par planète) passent seuls d\'un Chrome à l\'autre quand les deux sont connectés au même compte Google, avec la synchronisation des extensions active. Le relevé du jeu reste propre à chaque poste : il se relit en jouant. « Enregistrer » écrit un fichier <code>save.json</code> que « Charger » relit ailleurs.</p>')}`, `
      <p class="note" id="syncTemoin">${syncTemoin()}</p>
      <div class="row"><button class="btn" id="ioSave">Enregistrer dans un fichier</button><button class="btn" id="ioLoad">Charger un fichier…</button><input type="file" id="ioFile" accept="application/json,.json" hidden><button class="btn ghost" id="ioReset">Réinitialiser…</button><span class="note" id="ioMsg"></span></div>
      <textarea id="ioText" aria-label="Données JSON" placeholder="Ou colle ici une sauvegarde pour l'importer"></textarea>
      <div class="row"><button class="btn" id="ioImport">Importer le texte collé</button></div>
      <h3 class="mt-2">Journal des écarts ${infoBulle('<p class="note">Chaque fois qu\'une page du jeu montre autre chose que ce que le copilote croyait (par exemple des vaisseaux au sol), une ligne s\'ajoute ici : la page, la planète, l\'estimé et le lu. Copie-le dans une issue pour corriger la cause. Il reste sur ce poste et part dans la sauvegarde.</p>')}</h3>
      ${ecartsHtml()}`)}
    ${VIEWS.server()}
    ${pli('pages', 'Pages peu utilisées', `
      <p class="note">Sorties de la barre du haut, elles marchent comme avant.</p>
      <div class="row">${PAGES_RANGEES.map(([k, i, l])=>`<button class="btn" type="button" data-goto="${esc(k)}"><span aria-hidden="true">${i}</span> ${esc(l)}</button>`).join('')}</div>`)}
    ${versionCard()}`,
  });
},
};
/* ENH-644 : les dernières lignes d'abord ; le reste se lit dans la copie. */
function ecartsHtml(){
  const j = Array.isArray(S.ecarts) ? S.ecarts : [];
  if(!j.length) return `<p class="note">Aucun écart noté : les pages lues disent ce que le copilote croyait.</p>`;
  const nom = pid => (S.planets.find(p => p.id === pid) || {}).name || '?';
  const vx = (e, l) => Object.keys(e || {}).map(k => `${SHIP_COURT[k] || k} ${fmt(e[k])} → ${fmt((l || {})[k] || 0)}`).join(', ');
  const lignes = j.slice(-20).reverse().map(x => `<li><span class="mono">${esc(formatTime(x.at))}</span> ${esc(nom(x.pid))} · page ${esc(x.page || '?')} · ${esc(vx(x.estime, x.lu))}</li>`).join('');
  return `<p class="note">${fmt(j.length)} écart${j.length > 1 ? 's' : ''} noté${j.length > 1 ? 's' : ''}, estimé → lu.</p><ul class="ecarts">${lignes}</ul>
      <div class="row"><button class="btn" id="ecartsCopie">Copier le journal</button><span class="note" id="ecartsMsg"></span></div>`;
}
export const REFRESH_REGLAGES = {
/* Le seul retour de l'écran Réglages. Sans lui, changer la priorité, l'horizon
   ou l'intervalle n'affichait rien du tout : la valeur partait bien au
   stockage et le plan s'en servait, mais il fallait passer sur Aujourd'hui
   pour savoir si le choix avait pris. Un réglage muet est un réglage dont on
   doute — et le badge du haut, lui, ne parle que de l'univers. */
settings(){
  const el = document.getElementById('daySum'); if(!el) return;
  const d = S.day;
  /* Avant le retour du mode nuit : les menus restent à l'écran la nuit, et une
     phrase qui disparaît quand le plan dort n'explique plus rien. */
  /* ENH-454 : la place de la recherche et des formes de vie se règle par les
     points des cases du profil, plus par deux menus. */
  const choix = {focus: [d.focus, FOCUS]};
  const bloc = document.getElementById('aideJour');
  if(bloc) bloc.innerHTML = Object.keys(AIDE_JOUR).map(k=>{
    const [v, table] = choix[k];
    return `<b>${esc(AIDE_JOUR[k].t)}</b> · ${esc(table[v] || '')} — ${esc(AIDE_JOUR[k].v[v] || '')}`;
  }).join('<br>');
  if(d.night){ el.textContent = 'Mode nuit : le plan est en pause, seule la mise à l\'abri compte.'; return; }
  const plan = simulateDay();
  /* Les connexions qui portent quelque chose, dites comme telles : le résumé
     d'Aujourd'hui compte aussi les missions, et deux lignes qui annoncent le
     même mot avec deux chiffres différents est le pire des deux mondes. */
  const n = plan.sessions.slice(1).filter(x=>actsVus(x).length).length;
  const gain = plan.startV>0 ? (plan.endV/plan.startV-1)*100 : 0;
  // Deux heures égales ne font pas une nuit de zéro heure : elles n'en font aucune.
  const nuit = +d.nightStart === +d.nightEnd ? 'aucune nuit' : `nuit ${heureTxt(d.nightStart)}–${heureTxt(d.nightEnd)}`;
  el.textContent = `${FOCUS[d.focus]||''} · toutes les ${d.interval} min · ${nuit} · `
    + `${n} connexion${n>1?'s':''} avec quelque chose à lancer · `
    + `production ${gain>=0?'+':''}${gain.toFixed(1).replace('.',',')} % en ${d.horizon} h`;
},
};

/**
 * La carte Réglages › Version : où en est ce panneau, et quoi taper pour le
 * déplacer. Les deux lectures sont passées en argument pour que le test puisse
 * poser un dépôt en avance sans attendre le réseau.
 */
function versionCard(maj = MAJ, vers = VERSIONS){
  const retard = maj && plusRecente(APP_VERSION, maj);
  const etat = retard ? `Le dépôt est en <b>v${esc(maj)}</b>.`
    : maj ? 'C\'est la dernière du dépôt.'
    : 'La version du dépôt n\'a pas pu être lue.';
  return pli('version', 'Version', `
    <p class="note">Ce panneau tourne en <b>v${esc(APP_VERSION)}</b>. ${etat}</p>
    ${retard ? `<p class="pill warn">v${esc(maj)} disponible</p>
    <p class="note">Depuis le dépôt : <code>git pull &amp;&amp; ./pack.sh</code>. Depuis le zip : retélécharge-le et remplace le dossier. Puis « Recharger » sur <code>chrome://extensions</code>.</p>` : ''}
    ${vers.length ? `<details class="volet"${fold('vers', false)}><summary class="note" data-fold="vers">Historique des versions (${vers.length})</summary>
      <ul class="list mt-2">${vers.map(([v,d,h,s])=>`<li><div><b>v${esc(v)}</b> <span class="note">${esc(d)}</span><br><span class="note">${esc(s)}</span></div><code>${esc(h)}</code></li>`).join('')}</ul>
      <p class="note mt-2">Revenir à l'une d'elles : <code>git checkout <i>empreinte</i> &amp;&amp; ./pack.sh</code>, puis « Recharger ». Une version plus ancienne relit un stockage écrit par la nouvelle : garde un <code>save.json</code> d'avant sous la main.</p>` : `<p class="note">L'historique arrive au prochain <code>./pack.sh</code>.</p>`}`);
}
