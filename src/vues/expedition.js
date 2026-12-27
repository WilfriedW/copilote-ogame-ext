/* ---------- la page Expédition (ENH-676) ----------
   Les expéditions étaient un sous-onglet d'Aujourd'hui ; Wilfried les ouvre
   assez souvent pour qu'elles aient leur entrée dans la barre du haut. La page
   porte les envois à faire, puis leur configuration (ENH-384). */
import { EXPO_FRET, S } from '../core/etat.js';
import { fmt, fmtLigne, esc, num, planetRef, planetTag } from '../core/format.js';
import { dur, formatTime } from '../core/temps.js';
import { EXPO_LABELS, top1Tier, expoPts, expoRes, expoPropose, expoEtat, expoSlotsBoost, expoVitesses } from '../flotte/expeditions.js';
import { SHIPS, SHIP_COURT, shipList } from '../flotte/vaisseaux.js';
import { coordLink, fleetUrl, goAttr, missionGo } from '../jeu/liens.js';
import { luneNomDe } from '../lunes/lunes.js';
import { FS_MISSION } from '../securite/securite.js';
import { whyParts } from './carte-action.js';
import { gabCarte, gabLigne } from './carte.js';
import { dailyMissions, missionDone, missionPage } from '../plan/missions.js';
import { refused } from '../plan/journee.js';
import { donneesPerimees } from './entete.js';
import { expoReglagesHtml, expoPlafondRefresh, expoTransporteursRefresh } from './expeditions-reglages.js';
import { vitessesHtml } from './itineraire.js';
import { carteHtml, RESUMES } from './navigation.js';

/**
 * Le bloc Expéditions : combien d'emplacements sont pris, quand le prochain se
 * libère, et pour chacun de ceux qui sont libres d'où partir et avec quoi.
 *
 * Le bouton Préparer ouvre le formulaire du jeu avec la planète, les
 * vaisseaux, la destination et la mission déjà posés — c'est ce que la page
 * Galaxie du jeu fait elle-même avec ses propres liens. L'envoi reste un clic
 * du joueur : le copilote ne clique jamais à sa place.
 *
 * La durée d'exploration, elle, s'annonce comme ce que le plan VISE. Sur une
 * page ouverte par un lien qui porte déjà la mission, l'état interne du jeu
 * garde une durée à zéro pendant que le menu affiche 1, et c'est lui qui part
 * dans la requête : le jeu refusait l'envoi (ISS-164). Le lien transmet donc
 * la durée visée (`cpexpo`) et la page Flotte la pose dans le menu, puis fait
 * relire le jeu. Ce réglage n'a pas été vu prendre en jeu : le texte invite à
 * vérifier la durée avant d'envoyer.
 * @returns {{sum:string, html:string}} le résumé du titre replié, et le corps
 */
export function expoHtml(){
  const now = Date.now(), e = expoEtat(now);
  if(!S.tech.astro) return {sum:'Astrophysique 1 les débloque',
    html:'<p class="note">Aucune expédition avant <b>Astrophysique 1</b>.</p>'};
  const quand = e.prochain ? `Prochain retour dans ${dur((e.prochain-now)/1000)}` : '';
  const props = e.lancables > 0 ? expoPropose(now, e.lancables) : [];
  /* ISS-581 : un emplacement libre ne suffit pas, il faut une flotte au sol
     qui compose une expédition ; sinon l'en-tête dit quand une flotte rentre. */
  const etat = e.flotteBloquee ? `Emplacements de flotte pleins (${e.fs[0]}/${e.fs[1]})`
    : !e.libres ? (quand || 'Tous les emplacements sont pris')
    : props.length ? 'Prête maintenant' : (quand || 'Aucune flotte au sol');
  const bon = props.length > 0;
  /* Wilfried (2026-12-02) : le compte des emplacements se lit dans l'en-tête
     de la carte, en couleur ; le redire en tête du corps, et « Rien à lancer »
     sous lui, doublait l'en-tête. Le détail reste derrière le ⓘ. */
  const boost = expoSlotsBoost(now), finBoost = boost ? Math.min(...S.slotsBoost.liste.filter(x => +x.fin > now).map(x => +x.fin)) : 0;
  const aide = [`Emplacements : ${e.pris} utilisé${e.pris>1?'s':''} / ${e.max} disponible${e.max>1?'s':''} · ${etat}${bon && quand ? ` · ${quand}` : ''}.`,
    boost ? `Dont ${boost} par un objet de la boutique, pour encore ${dur((finBoost-now)/1000)}.` : '',
    e.flotteBloquee ? `Chaque mission en vol, découvertes comprises, prend un emplacement de flotte : le jeu refuse le départ tant qu'aucune ne rentre. Technologie Ordinateur ${S.tech.computer+1} en ajoute un.`
      : !e.libres ? 'Le jeu refuse une expédition de plus tant qu\'un emplacement ne se libère pas.' : ''];
  const parts = [];

  if(e.lancables > 0 && !props.length) parts.push('<p class="note">Aucune planète ne peut composer une expédition : il faut au moins un transporteur au sol, hors réserve.</p>');

  const ligne = x => {
    const url = fleetUrl({dest:x.tgt, mission:FS_MISSION.expedition, ships:x.f.ships, p:x.i, heures:x.heures, ...(x.lune ? {gid:x.p.lune.gid} : {})});
    /* « Lancé » pose le minuteur du retour et débite le carburant, comme le
       faisait la carte du plan. C'est la seule façon pour le panneau de savoir
       qu'un emplacement vient d'être pris quand le joueur n'ouvre pas la page
       des mouvements de flotte. */
    const lance = {kind:'expo', pid:x.p.id, ships:x.f.ships, cost:[0,0,x.fuel],
      dur:Math.round(2*x.fl.secs + x.heures*3600), what:`Expédition depuis ${x.lune ? luneNomDe(x.p) : planetRef(x.p)}`, ...(x.lune ? {lune:true} : {})};
    const ennuis = [];
    const ec = x.f.escorte, infos = [];
    /* ENH-642 : l'escorte est le choix du joueur ; la carte dit ce qui en
       manque au sol et ce qui a été ajouté, sans rien retirer. */
    if(ec){
      const manque = Object.entries(ec.manque).map(([k, n]) => `${fmtLigne(n)} ${SHIP_COURT[k] || k}`);
      if(manque.length) ennuis.push(`escorte incomplète : ${manque.join(', ')} manque${manque.length > 1 || Object.values(ec.manque)[0] > 1 ? 'nt' : ''}`);
      if(ec.auDessus) ennuis.push(`escorte au-dessus du plafond de ${fmt(ec.auDessus)} points : pas plus de trouvaille, plus de carburant`);
      for(const k of ec.ajoutes) infos.push(k === 'pf' ? 'l\'escorte n\'a pas d\'éclaireur : 1 ajouté' : 'l\'escorte n\'a pas de sonde : 1 ajoutée');
    } else if(!x.f.plein) ennuis.push(`plafond non atteint : ${fmt(x.f.pts)} points sur ${fmt(x.f.ptsCap)}, il manque des vaisseaux au sol`);
    if(!x.deut) ennuis.push(`deutérium trop juste : ${fmt(x.fuel)} demandés pour l'aller-retour${x.lune ? ', sur le stock de la lune' : ''}`);
    /* ENH-638 : partie de la planète vue, l'expédition y revient sous les yeux
       de la phalange ; la carte du quai propose de garer la flotte avant. */
    if(x.vue) ennuis.push(`le retour se posera sur ${planetRef(x.p)}, vue à la phalange de ${[...new Set(x.vue.par.map(v => v.nom))].join(', ')} : gare d'abord la flotte sur ${luneNomDe(x.p)} pour partir de la lune`);
    const alts = x.alts.map(a=>`${planetRef(a.p)} (${fmt(a.f.pts)} pts, soute ${fmt(a.f.cargo)}${a.derriere ? ` — ${a.derriere}` : ''})`).join(', ');
    /* ENH-328 : gabarit A. Le titre dit avec quoi et vers où, une ligne de
       faits dit quand et combien ; la flotte complète, les points, le pourquoi,
       les autres planètes et le tableau des vitesses passent derrière le ⓘ. */
    const v = expoVitesses(x.p.coords, x.tgt, x.f.ships, x.heures, Date.now()), v0 = v[0];
    /* Le titre nomme les porteurs (au moins un dixième de la soute, deux au
       plus) : c'est eux qui font le fret. Le reste se compte, le détail est
       derrière le ⓘ. */
    const soute = ([k, n]) => n * ((SHIPS[k] && SHIPS[k].cargo) || 0);
    const sortes = Object.entries(x.f.ships || {}).filter(([, n]) => n > 0).sort((a, b) => soute(b) - soute(a));
    const total = sortes.reduce((a, y) => a + soute(y), 0);
    const porteurs = sortes.filter((y, j) => j < 2 && (j === 0 || soute(y) >= total / 10)), reste = sortes.length - porteurs.length;
    const titre = porteurs.map(([k, n]) => `${fmtLigne(n)} ${SHIP_COURT[k] || k}`).join(' + ')
      + (reste ? ` + ${reste} autre${reste > 1 ? 's' : ''} type${reste > 1 ? 's' : ''}` : '');
    const faits = [v0 ? `vol total ${dur(v0.total)}` : '', v0 ? `arrivée ${formatTime(v0.arrivee)}` : '', `retour ${formatTime(x.retour)}`,
      `${fmtLigne(x.fuel)} deut`, `fret ${fmt(x.f.cargo)}`].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('');
    let [wi, wb] = whyParts([`Flotte : ${shipList(x.f.ships)}.`, `${fmt(x.f.pts)} / ${fmt(x.f.ptsCap)} points, fret ${fmt(x.f.cargo)} pour ${fmt(x.f.fret)} visés.`,
      v0 ? `Aller ${dur(v0.aller)}, exploration ${x.heures} h, retour ${dur(v0.aller)}.` : '',
      x.pourquoi.length ? x.pourquoi.join(' · ') + '.' : '', alts ? `Sinon ${alts}` : ''], 'expo:' + x.p.id, {complet:true});
    if(wb && v.length) wb = wb.replace(/<\/div>$/, vitessesHtml(v) + '</div>');
    const boutons = `${url ? `<button class="btn sm primary" data-prep="${esc(url)}" data-expoprep="${esc(JSON.stringify({de:x.p.coords, dest:x.tgt, ships:x.f.ships}))}">Préparer</button>` : ''}<button class="btn sm" data-launch='${esc(JSON.stringify(lance))}'>Lancé</button>`;
    return `<li data-niv="info" data-ck="expo:${esc(x.p.id)}">${gabCarte({sev:'info', sur:`Expédition depuis ${planetTag(planetRef(x.p))}${x.lune ? ', partie de sa lune' : ''} · exploration visée ${x.heures} h`, wi, boutons,
      titre:`${esc(titre)} <span class="fl">→</span> ${coordLink(x.tgt)}`, faits,
      remedes:[ennuis.length ? `<p class="note c-alerte">⚠ ${esc(ennuis.join(' · '))}</p>` : '', infos.length ? `<p class="note">${esc(infos.join(' · '))}</p>` : ''], wb})}</li>`;
  };
  /* La durée, le fret et la réserve se règlent juste dessous (ENH-384) : le
     ⓘ rappelle que ces chiffres sont des réglages, pas des lois du jeu. */
  const [ai, ab] = whyParts(aide.concat([`L'envoi reste à toi : Préparer ouvre le formulaire du jeu avec la planète, les vaisseaux, la destination et la mission, et la durée d'exploration est à choisir dans le jeu : la durée visée y est posée, vérifie-la avant d'envoyer.`,
    `Plafond de points calé sur le n°1 de l'univers (${EXPO_LABELS[top1Tier()]}) : ${fmt(expoPts())}. Facteur de fret ${fmt(num(S.settings.expoFret, EXPO_FRET))} ressources par point, réserve de ${fmt(expoRes(null))} grands transporteurs par planète, durée par défaut ${Math.max(1, Math.round(num(S.settings.expoHold,1)))} h.`]),
    'expo.aide', {complet:true});
  /* ENH-483, demande de Wilfried (2026-12-10) : plus de ligne par planète,
     seulement les expéditions à envoyer, une par emplacement libre, chacune
     avec sa planète de départ. */
  if(S.tech.astro) parts.push(`<div class="row plier-tout"><span class="note devant">Réglages plus bas${ai}</span></div>` + ab
    + (props.length ? `<ul class="advice cartes">${props.map(ligne).join('')}</ul>` : ''));
  /* L'en-tête porte le compte, à la couleur de l'état : vert quand une
     expédition part, jaune quand la flotte bloque, bleu quand on attend. */
  /* Les limites et les trouvailles qui se lisaient dans Maintenant : elles ne
     servent qu'ici (ENH-678). */
  const infos = dailyMissions().filter(m => missionPage(m) === 'expedition' && !missionDone(m) && !refused('m:' + m.id));
  const astro = (S.timers || []).find(t => t.kind === 't' && t.k === 'astro' && !t.done && t.end > now);
  if(infos.length) parts.push(`<ul class="advice cartes mt-2">${infos.map(m => { const url = missionGo(m), [wi, wb] = whyParts([m.why], 'info:' + m.id, {how:m.how, complet:true});
    const suite = astro && /^expo(max|cargo)$/.test(m.id) ? `<p class="note c-manque">Astrophysique ${esc(astro.lvl || S.tech.astro + 1)} en cours, fin ${formatTime(astro.end)}</p>` : '';
    const faits = (m.faits || []).map(f => `<p class="note">${esc(f)}</p>`).join('');
    return `<li class="pour-info"${goAttr(url)}>` + gabLigne({nom:esc(m.what), wi, wb:suite + faits + wb}) + '</li>'; }).join('')}</ul>`);
  const sum = `<span class="pill ${bon ? 'good' : e.flotteBloquee ? 'warn' : 'info'}">${e.pris}/${e.max} · ${esc(etat)}</span>${bon && quand ? ` ${esc(quand)}` : ''}`;
  return {sum, html: parts.join(''), n: props.length};
}
/**
 * Combien d'expéditions peuvent partir, pour le compteur de la barre. Un
 * relevé périmé ne compte rien : la page ne propose alors aucun envoi.
 * @param {number} [n] le nombre déjà calculé, pour ne pas le refaire
 */
export function expoCompte(n){
  if(donneesPerimees().perime) n = 0;
  else if(n == null){ const e = S.tech.astro ? expoEtat(Date.now()) : null; n = e && e.lancables > 0 ? expoPropose(Date.now(), e.lancables).length : 0; }
  RESUMES.expedition = n;
}

export const VIEWS_EXPEDITION = {
expedition(){
  return `<section class="panel">${carteHtml('expeditions', 'Expéditions <span class="note" id="expoSum"></span>', '<div id="expoBloc"></div>', {ouvert:true})}${expoReglagesHtml()}</section>`;
},
};

export const REFRESH_EXPEDITION = {
expedition(){
  /* Un envoi composé sur un vieux relevé peut être refusé par le jeu : il
     disparaît, les réglages restent. */
  const perime = donneesPerimees().perime, r = perime ? {sum:'', html:'<p class="note">Les envois reviennent après le relevé : clique Actualiser.</p>', n:0} : expoHtml();
  document.getElementById('expoBloc').innerHTML = r.html;
  document.getElementById('expoSum').innerHTML = r.sum;
  expoCompte(r.n || 0);
  expoPlafondRefresh();
  expoTransporteursRefresh();
},
};
