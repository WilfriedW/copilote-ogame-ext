/* ---------- l'onglet Empire ----------
   Les planètes, leurs jauges et leur vocation, le centre, les niveaux et les
   priorités qu'on y pose, puis les recherches (`VIEWS_EMPIRE`,
   `REFRESH_EMPIRE`).

   Module des vues (issue #49), calé sur l'issue #74. app.js réassemble `VIEWS` et
   `REFRESH` à partir des morceaux de chaque onglet. Ce module emprunte encore
   à app.js le rendu et les calculs qui n'ont pas de module : ce cycle-là est
   toléré tant qu'app.js existe, et rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { fmtLigne, fmtPlancher, fmt, nf, esc, num, costHtml, planetRef, planetHue, PLANET_COLORS } from '../core/format.js';
import {
  B, B_SHORT, T, levelCost, crawlerMax, crawlerBonus
} from '../core/formules.js';
import { IS_EXT } from '../core/serveur.js';
import { dur, formatTime } from '../core/temps.js';
import {
  labLevel, labEffectif, researchTime, reqOk
} from '../economie/centre.js';
import { production, NOM_RES, stockNow } from '../economie/production.js';
import { SHIPS, SHIP_ONE, SHIP_PLURAL } from '../flotte/vaisseaux.js';
import { lfNom, poseLfCles, lfIds } from '../formes-de-vie/cases.js';
import { LF_PALIER, lfPopNourriture } from '../formes-de-vie/formes-de-vie.js';
import { meteoVoit, meteoFiltre } from '../meteo.js';
import {
  lvLu, prioCount, prioLvl, prios, priosLf, poseK, poseVise, poseLignes, poseRien,
  poseNom
} from '../plan/priorites.js';
import { besoinEmpire } from '../plan/vocations.js';
import { LUNE_B, luneCases, luneEnCours, luneNomDe } from '../lunes/lunes.js';
import { REGLES_PAR_ID, regleParam } from '../regles/moteur.js';
import { gauge, infoBulle } from './commun.js';
import { fold, foldPlanete, foldVolet, plierTout, cardLayout, carteHtml, lignePlanete, unePlanete } from './navigation.js';
import { aSoi } from '../regles/fichier.js';
import { VIEWS, REFRESH } from '../../app.js';
import { prevuCompte, dessinePrevu } from './prevu.js';
import { planetesEnOrdre } from './ordre-planetes.js';
import { donneesPerimees } from './entete.js';

/**
 * Les réglages propres à une planète, posés avant qu'Empire cesse de les
 * proposer (ENH-703). Wilfried ne s'en servait pas, mais une valeur déjà
 * enregistrée, ou venue de l'autre poste, agit encore sur le plan : elle se
 * montre et se retire ici, au lieu de jouer dans l'ombre.
 * @returns {Array<{cle:string, txt:string}>} vide pour une planète sans réglage à elle
 */
function reglagesPropres(p){
  const l = [];
  if(p.satsOk != null) l.push({cle:'sats', txt:`Satellites ${p.satsOk ? 'autorisés' : 'refusés'}`});
  if(S.centre === p.id) l.push({cle:'centre', txt:'Centre des recherches choisi à la main'});
  for(const id of Object.keys(p.regOff || {})) if(p.regOff[id] === true && aSoi(REGLES_PAR_ID, id)) l.push({cle:'regle:' + id, txt:`Règle « ${REGLES_PAR_ID[id].nom || id} » coupée`});
  return l;
}
function propresHtml(p){
  const l = reglagesPropres(p);
  return l.length ? `<div class="propres"><p class="note"><b>Réglé à la main pour cette planète</b></p>${l.map(x =>
    `<div class="row gap-2"><span>${esc(x.txt)}</span><button class="btn sm ghost" data-propre="${esc(p.id)}|${esc(x.cle)}">Par défaut</button></div>`).join('')}</div>` : '';
}
/** Rend une planète au réglage commun, pour un des choix de `reglagesPropres`. */
export function propreRetire(p, cle){
  if(cle === 'sats') p.satsOk = null;
  else if(cle === 'centre'){ if(S.centre === p.id) S.centre = null; }
  else if(cle.startsWith('regle:')){ const o = Object.assign({}, p.regOff); delete o[cle.slice(6)]; p.regOff = o; }
}
/**
 * Des niveaux qui se lisent, dans le même cadre que la flotte (demande de
 * Wilfried, 2026-12-23) mais sur trois colonnes, deux au panneau étroit : la
 * liste tient en six lignes au lieu de dix-sept.
 * @param {Array<[string, number]>} l nom et niveau
 */
function niveauxHtml(l){
  /* Des cases vides ferment la dernière rangée, sinon son trait s'arrête au
     milieu du cadre. Le compte dépend du nombre de colonnes à l'écran. */
  const larges = (3 - l.length % 3) % 3, etroites = l.length % 2;
  const vides = [...Array(Math.max(larges, etroites))].map((_, k) => `<div class="vide${k < larges ? '' : ' non-large'}${k < etroites ? '' : ' non-etroit'}"></div>`).join('');
  const tete = c => `<div class="tete${c}" aria-hidden="true"><span>Bâtiment</span><span>Niv.</span></div>`;
  return `<div class="tbl-wrap mt-2"><dl class="niv-lus">${tete('')}${tete('')}${tete(' non-etroit')}${l.map(([n, v]) => `<div${num(v) ? '' : ' class="nul"'}><dt>${esc(n)}</dt><dd>${fmt(num(v))}</dd></div>`).join('')}${vides}</dl></div>`;
}
/** Des vaisseaux en tableau, du plus nombreux au moins nombreux. Vide sans vaisseau. */
function flotteTable(ships){
  const nom = (k, n) => SHIPS[k] ? SHIPS[k].n : (x => x[0].toUpperCase() + x.slice(1))(String((n > 1 ? SHIP_PLURAL[k] : SHIP_ONE[k]) || SHIP_PLURAL[k] || k));
  const l = Object.entries(ships || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return l.length ? `<div class="tbl-wrap mt-2"><table class="flotte-t"><thead><tr><th>Vaisseau</th><th class="n">Nombre</th></tr></thead><tbody>${
    l.map(([k, n]) => `<tr><td>${esc(nom(k, n))}</td><td class="n">${nf.format(n)}</td></tr>`).join('')}</tbody></table></div>` : '';
}

/** Le jeu a nommé cette planète : nom, coordonnées et température viennent
    de sa liste et se relisent à chaque page. Les taper ne servirait qu'à se
    faire écraser, et ces trois cases encombraient le haut de la fiche
    (demande de Wilfried, 2026-12-21). */
function identiteLue(p){ return IS_EXT && !S.sample && p.gid != null; }
/** Les cases de forme de vie dans la grille des niveaux. Elles ne sont pas
    dans B — qui ne porte que des prix fixes, alors que ceux d'une case changent
    d'une espèce à l'autre et s'apprennent au relevé —, d'où leur absence de
    cette grille jusqu'ici. Leur niveau vient du jeu et ne se tape pas : seul
    l'objectif s'écrit, comme pour un bâtiment. */
function lfRows(p){
  return lfIds(p).map(id=>{
    const v = (p.lf || {})[id] || {}, nom = lfNom(p, id);
    return `<label class="f">${esc(nom)}<span class="lv"><input type="number" value="${num(v.lvl)}" readonly tabindex="-1" aria-label="${esc(nom)} : niveau relevé"><input class="prio" type="number" min="${num(v.lvl)+1}" data-pid="${p.id}" data-prio="${id}" data-kind="lf" value="${prioLvl('lf', p.id, id)}" placeholder="→" title="Niveau visé : le plan épargne pour l'atteindre" aria-label="${esc(nom)} : niveau visé"></span></label>`;
  }).join('');
}
/** La carte qui pose le même niveau visé sur plusieurs planètes à la fois.
    Chaque ligne dit ce que la pose ferait avant qu'on clique : le joueur ne
    pose pas en aveugle sur dix planètes, et une planète qui vise déjà plus
    haut le montre plutôt que de se faire écraser sans un mot.
    Repliée par défaut, comme la carte des recherches : elle ne sert que par
    moments, et dépliée elle pousserait l'empire hors de l'écran. */
/** La couleur d'une planète, pour un nom posé hors d'une ligne de planète. */
function pcDe(pid){
  const p = (S.planets || []).find(x => x.id === pid), hue = p ? planetHue(planetRef(p)) : null;
  return hue == null ? '' : ` style="--pc:var(--p${hue})"`;
}
function poseBloc(){
  const k = poseK(), l = poseLignes(), n = l.filter(x => x.agit).length, vise = poseVise();
  /* Le bouton de retrait n'apparaît que s'il a de quoi faire : sur une case
     vierge, il ne serait qu'un bouton mort de plus à côté de l'autre. */
  const d = l.filter(x => x.retire).length;
  const vies = poseLfCles();
  /* Les formes de vie dans leurs propres groupes, à la suite des bâtiments :
     mêlées à eux elles seraient présentes sans être trouvables — le reproche
     qui leur a déjà valu leur bloc à elles dans la grille des niveaux. */
  const groupe = (titre, cles) => cles.length
    ? `<optgroup label="${esc(titre)}">${cles.map(c => `<option value="${esc(c)}" ${c===k?'selected':''}>${esc(poseNom(c))}</option>`).join('')}</optgroup>` : '';
  const options = Object.keys(B).map(j => `<option value="${j}" ${j===k?'selected':''}>${esc(B[j].n)}</option>`).join('')
    + groupe('Formes de vie · bâtiments', vies.filter(c => c.startsWith('lfbuilding')))
    + groupe('Formes de vie · recherches', vies.filter(c => c.startsWith('lfresearch')));
  /* Une seule pastille par ligne, et elle dit pourquoi. Deux pastilles
     indépendantes — le niveau déjà visé d'un côté, la flèche de l'autre — se
     lisaient comme deux faits séparés, jamais comme « ton 50 va devenir 43 ».
     Tant qu'aucun niveau n'est tapé, pas de pastille du tout : « déjà à 14 »
     sur chaque ligne ne répétait que le nombre d'à côté. */
  const lignes = l.map(x => {
    const etat = !x.coche ? '<span class="note">décochée</span>'
      : !x.ici ? '<span class="note">pas relevée ici</span>'
      : !(vise > 0) ? ''
      : x.agit ? `<b class="mono">→ ${vise}</b>`
      : x.deja != null && x.deja >= vise ? `<span class="note">déjà visé ${x.deja}</span>`
      : `<span class="note">déjà à ${x.actuel}</span>`;
    return `<li><label class="row gap-2"><input type="checkbox" data-posep="${esc(x.pid)}" ${x.coche?'checked':''} class="w-auto">
      <span class="pl-nom"${pcDe(x.pid)}><b>${esc(x.name)}</b> <span class="note">${esc(x.coords)}</span></span></label>
      <span class="row gap-2"><span class="mono note">${esc(x.quoi || poseNom(k))} ${x.ici ? x.actuel : '—'}</span>${etat}</span></li>`;
  }).join('');
  /* « 0 planète » tant que rien n'était choisi se lisait comme la taille de
     l'empire. L'indicateur ne dit donc que ce que le bouton ferait, ou ce que
     la carte a déjà posé ; la note reste vide, pas absente, pour tenir le « + »
     à droite. */
  const indic = [n && vise > 0 ? `${poseNom(k)} ${vise} · ${n} planète${n>1?'s':''}` : '', d ? `${d} cible${d>1?'s':''} posée${d>1?'s':''}` : ''].filter(Boolean).join(' · ');
  return `<details class="card pliable"${fold('pose', false)}><summary data-fold="pose" class="posesum">Cible sur plusieurs planètes ${infoBulle('Le même niveau visé sur chaque ligne cochée, d\'un coup. Chacune garde ensuite sa priorité à elle : le clic droit dans le jeu la corrige comme avant. Les lignes décochées le restent pour cette case-là.')}<span class="note">${esc(indic)}</span></summary>
    <div class="grid mt-2">
      <label class="f">Bâtiment ou forme de vie<select data-pose="k">${options}</select></label>
      <label class="f">Niveau visé<input type="number" min="1" data-pose="lvl" value="${vise > 0 ? vise : ''}" placeholder="43"></label>
    </div>
    <ul class="list mt-2">${lignes}</ul>
    <div class="row mt-2"><button class="btn" data-posego="1" ${n?'':'disabled'}>Poser sur ${n} planète${n>1?'s':''}</button>${
      d ? `<button class="btn ghost" data-posedel="1" title="Enlève le niveau visé de cette case sur les planètes cochées. Le plan cesse d'épargner pour elle ; les niveaux déjà construits ne bougent pas.">Retirer sur ${d} planète${d>1?'s':''}</button>` : ''
    }${(()=>{ const r = poseRien(); return r ? `<span class="note">${esc(r)}</span>` : ''; })()}</div>
  </details>`;
}
/** Les formes de vie sous leur nom, et non mêlées aux bâtiments : posées à la
    suite du Dock et des Satellites, elles étaient présentes sans être
    trouvables. Rien de relevé n'est pas rien à dire non plus — sans cette
    ligne, le joueur cherche dans une grille qui ne les nomme même pas. */
function lfBloc(p){
  const r = lfPopNourriture(p);
  /* Le bouton sur sa propre ligne : au bout d'une phrase longue, au fond d'un
     volet, il ne se voyait pas — c'est exactement le reproche qui a valu son
     cadre au volet lui-même. */
  const bouton = r ? `<div class="row mt-2"><button class="btn sm" data-lfpaliers="${p.id}" title="Pose deux priorités : la nourriture au niveau ${LF_PALIER.nourriture}, puis la population au niveau ${LF_PALIER.population[0]} et enfin ${LF_PALIER.population[1]}. Les niveaux se corrigent ensuite dans les champs.">Poser les paliers de population</button><span class="note">nourriture ${LF_PALIER.nourriture}, population ${LF_PALIER.population[0]} puis ${LF_PALIER.population[1]}</span></div>` : '';
  const titre = `<p class="note mt-2"><b>Formes de vie</b> — niveaux relevés sur la page de ton espèce dans le jeu, à droite le niveau visé.</p>${bouton}`;
  if(!lfIds(p).length) return `<p class="note mt-2"><b>Formes de vie</b> — aucune case de forme de vie relevée ici : ouvre la page de ta forme de vie dans le jeu pour qu'elles apparaissent.</p>`;
  return `${titre}<div class="grid tight lfgrid mt-2">${lfRows(p)}</div>`;
}
/**
 * La ligne d'une lune, sous celle de sa planète et au même format (demande de
 * Wilfried, 2026-12-23) : c'est un lieu à part, avec son stock, ses
 * installations et sa flotte. Lecture seule : tout vient du jeu.
 * `data-suite` : elle se montre et se masque avec sa planète (unePlanete).
 * @returns {string} HTML, vide sans lune
 */
function luneLigne(p, i){
  const L = p.lune;
  if(!L) return '';
  const k = 'pl:lune:' + p.id, c = luneCases(p), ec = luneEnCours(p);
  const note = [c ? `${c.pris}/${c.max} cases` : '', ec ? `${LUNE_B[ec.k].court} ${ec.lvl} jusqu'à ${formatTime(ec.end)}` : ''].filter(Boolean).join(' · ');
  const n = Object.values(L.ships || {}).reduce((a, x) => a + (x > 0 ? x : 0), 0);
  return `<details data-suite class="card ligne" style="--pc:var(--p${i % PLANET_COLORS})"${foldVolet(k)}${meteoVoit(p.id) ? '' : ' hidden'}>
      <summary data-fold="${k}" class="plsum"><b>☾ ${esc(L.nom || 'Lune')}</b> <span class="note">${esc(p.coords)}</span><span class="mono emp" id="plune-${i}"></span></summary>
      <details class="volet"${fold('niv:lune:' + p.id, false)}><summary data-fold="niv:lune:${p.id}">Bâtiments <span class="note">${esc(note)}</span></summary>
      ${L.bLu ? niveauxHtml(Object.keys(LUNE_B).map(b => [LUNE_B[b].court, L.b[b]])) : '<p class="note mt-2">Jamais ouverte : ouvre sa page Installations dans le jeu pour que le copilote lise ses niveaux.</p>'}
      </details>
      ${n ? `<details class="volet"${fold('flotte:lune:' + p.id, false)}><summary data-fold="flotte:lune:${p.id}">Flotte <span class="note">${fmt(n)} vaisseau${n > 1 ? 'x' : ''}</span></summary>${flotteTable(L.ships)}</details>` : ''}
    </details>`;
}
/** Les niveaux visés de la lune, dans le volet de sa planète (ENH-184). */
function luneCibles(p){
  const L = p.lune;
  if(!L) return '';
  return `<p class="note mt-2"><b>${esc(luneNomDe(p))}</b></p><div class="grid tight mt-2">
    ${Object.keys(LUNE_B).map(k=>`<label class="f">${LUNE_B[k].court}<span class="lv"><input type="number" value="${num(L.b[k])}" readonly tabindex="-1" aria-label="${esc(LUNE_B[k].n)} (lune) : niveau relevé"><input class="prio" type="number" min="${num(L.b[k])+1}" data-kind="lune" data-pid="${p.id}" data-prio="${k}" value="${prioLvl('lune', p.id, k)}" placeholder="→" title="Niveau visé sur la lune" aria-label="${esc(LUNE_B[k].n)} (lune) : niveau visé"></span></label>`).join('')}
  </div>`;
}
/**
 * Les niveaux visés de chaque planète (ENH-75), un volet par planète : ses
 * bâtiments, le niveau relevé à gauche et le visé à droite, puis ses formes de
 * vie. Les champs gardent leurs attributs : bind() les trouve ici comme dans
 * Empire avant.
 */
function ciblesParPlanete(){
  /* À la couleur de la planète, comme les autres listes (demande de
     Wilfried, 2026-12-02). La ligne reste fermée par défaut : n ne compte
     pas des choses à faire, seulement des niveaux visés. */
  const lignes = new Map(planetesEnOrdre().map(p => {
    const n = prioCount(p.id);
    const ligne = lignePlanete({p, cle:'cib', resume: n ? `${n} priorité${n > 1 ? 's' : ''}` : '', classe:'cibles', corps:`
      <div class="grid tight mt-2">
        ${Object.keys(B).map(k=>`<label class="f">${B_SHORT[k]}<span class="lv"><input type="number" value="${num(p.b[k])}" readonly tabindex="-1" aria-label="${B_SHORT[k]} : niveau relevé"><input class="prio" type="number" min="${num(p.b[k])+1}" data-pid="${p.id}" data-prio="${k}" value="${prioLvl('b', p.id, k)}" placeholder="→" title="Niveau visé : le plan épargne pour l'atteindre" aria-label="${B_SHORT[k]} : niveau visé"></span></label>`).join('')}
      </div>
      ${lfBloc(p)}
      ${luneCibles(p)}`});
    return [p, meteoVoit(p.id) ? ligne : ligne.replace('<details ', '<details hidden ')];
  }));
  /* ENH-485 : une planète à la fois, celle choisie pour tout le panneau ;
     sous le filtre de la météo, la liste filtrée comme avant. */
  const ps = planetesEnOrdre();
  const corps = meteoFiltre() ? plierTout('cib', S.planets.filter(p => meteoVoit(p.id)).length) + ps.map(p => lignes.get(p)).join('')
    : unePlanete('cib', ps, p => lignes.get(p), p => { const n = prioCount(p.id); return {n, txt:n ? `${n} priorité${n > 1 ? 's' : ''}` : 'aucune cible'}; }, {tous:`${prios().length + priosLf().length} cibles`});
  return carteHtml('ciblesPl', `Cibles par planète ${infoBulle('Le niveau relevé à gauche, celui que tu vises à droite : le plan épargne pour l\'atteindre. Le clic droit dans le jeu pose les mêmes.')}`, corps, {pliable:true});
}
/* Une planète que le jeu n'a pas encore relevée (colonie ajoutée à la main,
   données d'exemple, panneau hors extension) garde ses champs : personne
   d'autre ne dirait son stock ni ses niveaux. Ailleurs, tout se lit (ENH-703). */
function stockVolet(p, i){
  return `<details class="volet"${fold('stock:' + p.id, false)}><summary data-fold="stock:${p.id}">Stock <span class="mono note" id="pstk-${i}"></span></summary>
      <p class="note mt-2">Ce que cette planète a en magasin. Il avance tout seul avec ta production ; recale-le quand tu dépenses.</p>
      <div class="grid tight mt-2">
          <label class="f">Métal<input id="sm-${p.id}" type="number" data-s="m" value="${Math.round(stockNow(p)[0])}"></label>
          <label class="f">Cristal<input id="sc-${p.id}" type="number" data-s="c" value="${Math.round(stockNow(p)[1])}"></label>
          <label class="f">Deutérium<input id="sd-${p.id}" type="number" data-s="d" value="${Math.round(stockNow(p)[2])}"></label>
      </div>
      </details>`;
}
function saisieNiveaux(p){
  return `<div class="row mt-2"><button class="btn sm ghost" data-goto="niveaux">Cibles de cette planète</button></div>
      <div class="grid tight mt-2">
        ${Object.keys(B).map(k=>`<label class="f">${B_SHORT[k]}<input id="pb-${p.id}-${k}" type="number" min="0" data-b="${k}" value="${num(p.b[k])}"></label>`).join('')}
        <label class="f">Satellites<input id="ps-${p.id}" type="number" min="0" data-p="sats" value="${num(p.sats)}"></label>
      </div>`;
}
export const VIEWS_EMPIRE = {
empire(){ return cardLayout('empire', {planetes: VIEWS.planets()}); },
/* Recherche / Cibles (ENH-75) : tout ce que le joueur vise, au même endroit —
   la recherche, un niveau sur plusieurs planètes, puis planète par planète.
   Empire n'en garde que l'état. */
niveaux(){
  return `<section class="panel">${prevuCompte() ? carteHtml('prevu', 'Prévu', '<div id="tdPrevu"></div>', {ouvert:true, pliable:true}) : ''}${VIEWS.research()}${poseBloc()}${ciblesParPlanete()}</section>`;
},
planets(){
  return `<section class="panel">
    <div id="empAge"></div>
    ${S.sample ? `<div class="example">Données d'exemple : remplace-les par tes niveaux réels (planète mère, mine de métal 1). Les cases se sauvegardent dans ce navigateur.</div>` : ''}
    ${carteHtml('empireProd', 'Empire · production / heure', `<div class="row"><span id="empireFactor"></span>${infoBulle('<span class="note" id="empireMix"></span>', 'Pourquoi ce classement')}</div><div class="res mt-2" id="empireRes"></div>`, {ouvert:true})}
    ${(()=>{ const ligne = ([p,i])=>`
    <details class="card ligne" data-pi="${i}" style="--pc:var(--p${i % PLANET_COLORS})"${foldPlanete('pl:' + p.id, p, false)}${meteoVoit(p.id) ? '' : ' hidden'}>
      <summary data-fold="pl:${p.id}" class="plsum"><b>${esc(p.name)}</b> <span class="note">${esc(p.coords)}</span><span class="mono emp" id="psum-${i}"></span></summary>
      <details class="volet"${fold('prod:' + p.id, false)}><summary data-fold="prod:${p.id}">Production <span class="mono note" id="pprod-${i}"></span></summary>
      <div class="res mt-2" id="pres-${i}"></div>
      </details>
      ${lvLu(p) ? '' : stockVolet(p, i)}
      <details class="volet"${fold('niv:' + p.id, false)}><summary data-fold="niv:${p.id}">Bâtiments <span class="note" id="pobj-${i}"></span></summary>
      ${lvLu(p) ? niveauxHtml([...Object.keys(B).map(k => [B_SHORT[k], p.b[k]]), ['Satellites', p.sats]]) : saisieNiveaux(p)}
      ${identiteLue(p) ? '' : `<div class="planet-head mt-2">
        <input id="pn-${p.id}" data-p="name" value="${esc(p.name)}" aria-label="Nom de la planète">
        <input id="pc-${p.id}" class="coords" data-p="coords" value="${esc(p.coords)}" aria-label="Coordonnées" placeholder="1:1:8">
        <input id="pt-${p.id}" class="temp" type="number" data-p="tmax" value="${num(p.tmax)}" aria-label="Température max (°C)" title="Température max en °C (vue d'ensemble)">
        <span class="note">°C max</span>
        ${S.planets.length>1?`<button class="btn sm ghost" data-del="${i}">Retirer cette planète</button>`:''}
      </div>`}
      </details>
      <details class="volet" id="pflv-${i}"${fold('flotte:' + p.id, false)}><summary data-fold="flotte:${p.id}">Flotte <span class="note" id="pflr-${i}"></span></summary>
      <div id="pfleet-${i}"></div>
      </details>
      ${propresHtml(p)}
    </details>${luneLigne(p, i)}`;
      /* ENH-485 : une planète à la fois, celle choisie pour tout le panneau ;
         sous le filtre de la météo, la liste filtrée comme avant (ISS-132). */
      const ps = planetesEnOrdre(), html = p => ligne([p, S.planets.indexOf(p)]);
      return meteoFiltre() ? plierTout('pl', S.planets.filter(p => meteoVoit(p.id)).length) + ps.map(html).join('')
        : unePlanete('pl', ps, html, () => ({txt:''}), {tous:`${ps.length} planètes`}); })()}
    ${totalLigne()}
    <div class="row"><button class="btn" id="addPlanet">Ajouter une colonie</button>
    <span class="note" id="colonyNote"></span></div>
  </section>`;
},
research(){
  return `<details class="card"${fold('recherches', true)}><summary data-fold="recherches">Recherches et niveaux visés <span class="note">labo niveau <b id="labLv"></b></span></summary>
    <div class="tbl-wrap"><table class="tech"><thead><tr><th>Technologie</th><th class="n">Niv.</th><th class="n">Visé</th><th>Coût prochain niv.</th><th class="n">Durée</th><th>État</th></tr></thead><tbody>
    ${Object.keys(T).map(k=>`<tr><td>${T[k].n}</td><td class="n"><input id="t-${k}" type="number" min="0" data-t="${k}" value="${num(S.tech[k])}"></td><td class="n"><input class="prio" type="number" min="${num(S.tech[k])+1}" data-prio="${k}" value="${prioLvl('t', null, k)}" placeholder="→" title="Niveau visé : le plan épargne pour l'atteindre" aria-label="${T[k].n} : niveau visé"></td><td id="tc-${k}"></td><td class="n" id="tt-${k}"></td><td id="ts-${k}"></td></tr>`).join('')}
    </tbody></table></div>
  </details>`;
},
};
function factorPill(f){ return f>=1 ? `<span class="pill good">Énergie OK</span>` : `<span class="pill ${f<.8?'bad':'warn'}">Rendement ${Math.round(f*100)} %</span>`; }
/* Les foreuses sont invisibles dans le jeu une fois posées : cette pastille est
   le seul endroit qui dise combien en profitent encore, et ce qu'elles ajoutent.
   La surcharge se lit sur la planète quand elle y est connue, comme le fait
   production() — sinon le pourcentage contredirait les jauges d'à côté. */
function crawlerPill(p){
  const max = crawlerMax(p.b.metal, p.b.crystal, p.b.deut); if(!max) return '';
  const have = p.crawlers||0, over = p.overload != null ? p.overload : S.settings.crawlerOverload;
  const pct = (crawlerBonus(Math.min(have,max), S.settings.cls, over)*100).toFixed(1).replace('.',',');
  return `<div class="wide"><span class="pill ${have>=max?'good':'info'}">Foreuses ${fmt(have)} / ${fmt(max)} utiles · +${pct} %</span></div>`;
}
/**
 * Les ressources d'une ligne, chacune dans sa colonne et à sa couleur : d'une
 * planète à l'autre, l'œil descend tout droit (demande de Wilfried, 2026-12-23).
 * @param {string[]} cases le HTML des trois ressources, puis de l'énergie s'il y en a une
 * @param {string} titre l'infobulle, qui garde les montants exacts
 * @returns {string} HTML
 */
const colonnesRes = (cases, titre) => `<span class="emp-res" title="${esc(titre)}">${cases.map((x, j) => `<span class="c-${'mcde'[j]}">${x}</span>`).join('')}</span>`;
const montantsExacts = st => ['Métal', 'Cristal', 'Deutérium'].map((n, j) => `${n} ${nf.format(Math.floor(st[j]))}`).join(' · ');
/**
 * Le stock d'une ligne repliée et son énergie, soulignés près du plafond.
 * Les seuils sont ceux de la règle du hangar plein : le trait annonce la
 * même chose que le constat, un peu plus tôt. Un trait et non une couleur :
 * le chiffre porte déjà celle de sa ressource.
 * @returns {string} HTML
 */
function stockResume(p, pr, st){
  /* Une planète que la liste du jeu vient de révéler porte un stock inventé :
     l'afficher le ferait passer pour lu. */
  if(p.bNeuve || !p.stock || !p.stock.at) return colonnesRes(['—', '—', '—', '—'], 'Stock pas encore relevé');
  const plein = regleParam('RES_STORAGE_FULL', 'seuil', 0.98), avertir = regleParam('RES_STORAGE_FULL', 'avertir', 0.9);
  const hauts = [];
  const cases = st.map((x, j) => {
    const r = pr.cap[j] > 0 ? x / pr.cap[j] : 0, c = r >= plein ? 'st-bad' : r >= avertir ? 'st-warn' : '';
    if(c) hauts.push(`${NOM_RES[j]} à ${Math.floor(r * 100)} % du hangar`);
    return c ? `<span class="${c}">${fmtPlancher(x)}</span>` : fmtPlancher(x);
  });
  const e = `⚡ ${pr.eBal >= 0 ? '+' : ''}${fmtPlancher(pr.eBal)}`;
  return colonnesRes([...cases, pr.eBal < 0 ? `<span class="e-bad">${e}</span>` : e],
    `Stock relevé à ${formatTime(p.stock.at)}, projeté à maintenant : ${montantsExacts(st)}${hauts.length ? ` · ${hauts.join(', ')}` : ''}`);
}
/**
 * Le stock d'une lune, dans les colonnes de sa ligne. L'énergie reste vide :
 * une lune n'a ni centrale ni mine.
 * @returns {string} HTML
 */
function luneResume(p){
  const s = p.lune && p.lune.stock;
  if(!s || !s.at) return colonnesRes(['—', '—', '—', ''], 'Stock pas encore relevé');
  const st = [+s.m || 0, +s.c || 0, +s.d || 0];
  return colonnesRes([...st.map(fmtPlancher), ''], `Stock de ${luneNomDe(p)}, relevé à ${formatTime(s.at)} : ${montantsExacts(st)}`);
}
/* ENH-193 : le total ne parle que de l'empire entier ; sous le filtre d'une
   planète il se cache comme les autres éléments d'empire. Une planète seule
   sans lune n'a rien à additionner : la ligne répéterait la sienne. */
function totalLigne(){
  const lunes = S.planets.filter(p => p.lune).length;
  if(S.planets.length < 2 && !lunes) return '';
  const quoi = `${S.planets.length} planète${S.planets.length > 1 ? 's' : ''}${lunes ? ` · ${lunes} lune${lunes > 1 ? 's' : ''}` : ''}`;
  return `<details class="card ligne"${fold('pl:total', false)}${meteoVoit(null) ? '' : ' hidden'}>
      <summary data-fold="pl:total" class="plsum"><b>Total</b> <span class="note">${quoi}</span><span class="mono emp" id="psum-total"></span></summary>
      <div class="res" id="ptot-res"></div>
      <p class="note" id="ptot-lunes"></p>
      <div id="ptot-flotte"></div>
    </details>`;
}
/**
 * Ce que la ligne Total additionne (ENH-193). La lune n'est pas une planète de
 * S.planets et sa planète ne compte pas son stock : il s'ajoute ici une fois.
 * Une lune ne produit rien, son stock relevé vaut tel quel.
 * @returns {{st:number[], cap:number[], pleins:number[], lune:number[]|null, nLu:number, hors:number, ships:object, sombres:string[]}}
 */
function totalEmpire(){
  const st = [0, 0, 0], cap = [0, 0, 0], pleins = [0, 0, 0], ships = {};
  const plein = regleParam('RES_STORAGE_FULL', 'seuil', 0.98);
  let lune = null, nLu = 0, hors = 0;
  const sombres = [];
  const flotte = o => { for(const [k, n] of Object.entries(o || {})) if(n > 0) ships[k] = (ships[k] || 0) + n; };
  for(const p of S.planets){
    flotte(p.ships);
    if(p.lune){
      flotte(p.lune.ships);
      if(p.lune.stock){ lune = lune || [0, 0, 0]; ['m', 'c', 'd'].forEach((k, j) => { lune[j] += +p.lune.stock[k] || 0; }); }
    }
    /* Le même refus que stockResume : un stock inventé n'entre pas dans une somme. */
    if(p.bNeuve || !p.stock || !p.stock.at){ hors++; continue; }
    const pr = production(p), s = stockNow(p);
    nLu++;
    if(pr.eBal < 0) sombres.push(`${planetRef(p)} ${fmtPlancher(pr.eBal)}`);
    for(let j = 0; j < 3; j++){
      st[j] += s[j]; cap[j] += pr.cap[j];
      if(pr.cap[j] > 0 && s[j] / pr.cap[j] >= plein) pleins[j]++;
    }
  }
  if(lune) for(let j = 0; j < 3; j++) st[j] += lune[j];
  return {st, cap, pleins, lune, nLu, hors, ships, sombres};
}
function totalRafraichir(){
  const ps = document.getElementById('psum-total'); if(!ps) return;
  const t = totalEmpire();
  const titre = [`Stock de ${t.nLu} planète${t.nLu > 1 ? 's' : ''}${t.lune ? ' et des lunes' : ''}, projeté à maintenant`,
    t.hors ? `${t.hors} planète${t.hors > 1 ? 's' : ''} pas encore relevée${t.hors > 1 ? 's' : ''}, hors total` : ''].filter(Boolean).join(' · ');
  /* L'énergie ne passe pas d'une planète à l'autre : une somme cacherait le
     déficit de l'une sous le surplus de l'autre. Le total compte les déficits. */
  const n = t.sombres.length;
  ps.innerHTML = colonnesRes([...t.st.map(fmtPlancher), !t.nLu ? '—' : n ? `<span class="e-bad">${n} déficit${n > 1 ? 's' : ''}</span>` : '⚡ OK'],
    `${titre} : ${montantsExacts(t.st)} · ${n ? `énergie en déficit : ${t.sombres.join(', ')}` : 'aucune planète en déficit d\'énergie'}`);
  const sous = j => `hangars ${fmt(t.cap[j])}${t.pleins[j] ? ` · ${t.pleins[j]} plein${t.pleins[j] > 1 ? 's' : ''}` : ''}`;
  const res = document.getElementById('ptot-res');
  if(res) res.innerHTML = gauge('m','m','Métal',fmt(t.st[0]),sous(0)) + gauge('c','c','Cristal',fmt(t.st[1]),sous(1)) + gauge('d','d','Deutérium',fmt(t.st[2]),sous(2));
  const lu = document.getElementById('ptot-lunes');
  if(lu) lu.innerHTML = t.lune ? `<b>Dont lunes :</b> ${t.lune.map(fmtLigne).join(' · ')}` : '';
  const fl = document.getElementById('ptot-flotte');
  if(fl){ const l = flotteTable(t.ships); fl.innerHTML = l ? `<p class="note"><b>Flotte à quai</b></p>${l}` : ''; }
}
export const REFRESH_EMPIRE = {
empire(){ REFRESH.planets(); },
niveaux(){ REFRESH.research(); dessinePrevu(); },
planets(){
  /* Les stocks se recalculent par la production, mais un relevé trop vieux
     ignore ce qui s'est passé depuis : on le dit en tête (2026-12-10). */
  const ea = document.getElementById('empAge');
  if(ea){ const d = donneesPerimees(), h = Math.floor(d.age / 3600e3), m = Math.floor(d.age / 60e3) % 60;
    ea.innerHTML = d.perime ? `<div class="example">Stocks ${isFinite(d.age) ? `relevés il y a ${h ? `${h} h` : `${m} min`}` : 'jamais relevés en entier'} : clique <button class="btn sm" data-maj>Actualiser</button> pour les relire.</div>` : ''; }
  let tm=0,tc=0,td=0, worst=1;
  S.planets.forEach((p,i)=>{
    const pr=production(p); tm+=pr.m; tc+=pr.c; td+=pr.d; worst=Math.min(worst,pr.factor);
    const st=stockNow(p), full = i2 => { const r=[pr.m,pr.c,pr.d][i2]; return r>0 && st[i2]<pr.cap[i2] ? `plein dans ${dur((pr.cap[i2]-st[i2])/r*3600)}` : (st[i2]>=pr.cap[i2]?'hangar plein':''); };
    document.getElementById('pres-'+i).innerHTML =
      gauge('m','m','Métal',fmt(pr.m),full(0)) + gauge('c','c','Cristal',fmt(pr.c),full(1)) + gauge('d','d','Deutérium',fmt(pr.d),full(2)) +
      gauge('e','e','Énergie',(pr.eBal>=0?'+':'')+fmt(pr.eBal), `${fmt(pr.eProd)} produits / ${fmt(pr.eCons)}${p.eAdj<0?` · dont ${fmt(p.eAdj)} formes de vie`:''}${pr.eBoost>0?` · dont ${fmt(pr.eBoost)} de boosteur jusqu'à ${formatTime(p.boostE.fin)}`:''}`) +
      crawlerPill(p);
    /* La production se lit sur la ligne du volet, comme le stock : on ne
       l'ouvre que pour le détail (demande de Wilfried, 2026-12-21). */
    const pp = document.getElementById('pprod-'+i);
    if(pp) pp.innerHTML = `${[pr.m, pr.c, pr.d].map(fmtLigne).join(' · ')} /h · ${pr.eBal < 0 ? `<span class="st-bad">⚡ ${fmt(pr.eBal)}</span>` : `⚡ +${fmt(pr.eBal)}`}`;
    /* Le stock dans le résumé : la production se lit dans les jauges du
       détail, le stock obligeait à ouvrir le jeu (ENH-74). */
    const ps = document.getElementById('psum-'+i); if(ps) ps.innerHTML = stockResume(p, pr, st);
    const pl = document.getElementById('plune-'+i); if(pl) pl.innerHTML = luneResume(p);
    /* Seule une planète pas encore relevée garde ce volet. */
    const pk = document.getElementById('pstk-'+i); if(pk) pk.innerHTML = st.map(fmtLigne).join(' · ');
    /* La flotte d'une planète se regarde rarement : elle vit dans un petit
       volet fermé, qui se cache quand il n'a rien à montrer (2026-12-21). */
    const l = flotteTable(p.ships), fv = document.getElementById('pflv-'+i);
    if(fv) fv.hidden = !l;
    const fl = document.getElementById('pfleet-'+i); if(fl) fl.innerHTML = l;
    const fr = document.getElementById('pflr-'+i);
    if(fr){ const n = Object.values(p.ships || {}).reduce((a, x) => a + (x > 0 ? x : 0), 0); fr.textContent = n ? `${fmt(n)} vaisseau${n > 1 ? 'x' : ''}` : ''; }
    const nb = prioCount(p.id);
    const po = document.getElementById('pobj-'+i); if(po) po.textContent = nb ? `${nb} priorité${nb > 1 ? 's' : ''}` : '';
  });
  totalRafraichir();
  document.getElementById('empireRes').innerHTML = gauge('m','m','Métal',fmt(tm),fmt(tm*24)+' / jour')+gauge('c','c','Cristal',fmt(tc),fmt(tc*24)+' / jour')+gauge('d','d','Deutérium',fmt(td),fmt(td*24)+' / jour')+gauge('e','e','Planètes',S.planets.length,`Max ${1+Math.ceil(S.tech.astro/2)} (Astro ${S.tech.astro})`);
  document.getElementById('empireFactor').innerHTML = factorPill(worst);
  /* Le mélange, en clair : c'est lui qui décide quelle mine passe devant, et
     tant qu'il ne se lisait nulle part le classement avait l'air arbitraire.
     Il vit dans le ⓘ (demande de Wilfried, 2026-12-01) : un volet ouvert
     poussait les jauges sous un paragraphe. */
  const mix = document.getElementById('empireMix');
  if(mix){
    const w = besoinEmpire(), r = S.settings.ratio, som = r[0]+r[1]+r[2];
    const tot = Math.max(0,tm)+Math.max(0,tc)+Math.max(0,td);
    const part = tot > 0 ? [tm,tc,td].map(x=>Math.round(Math.max(0,x)/tot*100)) : null;
    mix.innerHTML = part
      ? `Mélange produit <b>${part.join(' / ')} %</b> de métal / cristal / deutérium, pour une cible de <b>${[0,1,2].map(i=>Math.round(r[i]/som*100)).join(' / ')} %</b> — ton ratio d'échange ${r.join(':')} lu comme des quantités. Le classement des mines en tient compte : ${[0,1,2].map(i=>`${NOM_RES[i]} ×${w[i].toFixed(2)}`).join(', ')}. Un facteur sous 1 veut dire que tu en produis déjà plus que ta part, donc qu'un niveau de plus vaut moins qu'au cours.`
      : 'Aucune production : rien à mélanger pour l\'instant.';
  }
  document.getElementById('colonyNote').textContent = S.tech.astro ? '' : 'Les colonies demandent Astrophysique 1.';
},
research(){
  /* Le labo de la planète, et ce que le Réseau en fait quand il y en a un :
     c'est le premier qui débloque, le second qui donne les durées de la
     colonne d'à côté. Les afficher ensemble évite de lire l'un pour l'autre. */
  const lv = labLevel(), eff = labEffectif();
  document.getElementById('labLv').textContent = eff > lv ? `${lv} · réseau ${eff}` : lv;
  for(const k of Object.keys(T)){
    const L=S.tech[k]+1, miss=reqOk(T[k].req, null);
    document.getElementById('tc-'+k).innerHTML = costHtml(levelCost(T[k],L));
    document.getElementById('tt-'+k).textContent = dur(researchTime(k,L));
    document.getElementById('ts-'+k).innerHTML = miss.length?`<span class="pill bad">${miss.join(', ')}</span>`:`<span class="pill good">disponible</span>`;
  }
},
};
