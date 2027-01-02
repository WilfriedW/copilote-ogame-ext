/* ---------- la carte Prévu (ENH-445) ----------
   Le chemin de chaque cible, tel que le plan simulé le prévoit sur plusieurs
   jours (`previsionnel`, ENH-444) : ses préalables, ses convois, son
   lancement, son heure de fin. Puis ce que le plan monte ensuite sans cible.
   Le joueur y voit ce que Plan ne montre qu'une connexion à la fois. La carte
   vit dans Recherche / Cibles depuis ENH-678 : là où les cibles se posent.

   Le calcul coûte plusieurs centaines de millisecondes : il ne se fait que
   quand cette page est ouverte, jamais pour rien à chaque relevé. */
import { S } from '../core/etat.js';
import { B_SHORT, T } from '../core/formules.js';
import { esc, planetRef, planetTag } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { previsionnel, previsionPrete, previsionPlusTard, planDecoupable } from '../plan/journee.js';
import { prios, priosLf } from '../plan/priorites.js';
import { ETAPES } from '../plan/chemin.js';
import { cleCible } from '../plan/derive.js';
import { save } from '../synchro/synchro.js';
import { previsionnelReglages } from '../regles/moteur.js';
import { colorie } from './couleurs.js';
import { chargeTexte } from './itineraire.js';
import { lignePlanete, fold, choixPlanete } from './navigation.js';
import { donneesPerimees } from './entete.js';
import { planetesEnOrdre } from './ordre-planetes.js';
import { nomCible } from '../plan/ordre-cibles.js';
import { veilleCibles, propositionHtml } from './proposition.js';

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
  else if(e.type === 'hors'){
    /* Le joueur décide de ce qu'on vise (choix de Wilfried, 2026-12-09) : un
       chantier prévu devant sa cible se repousse d'un clic. Un chantier déjà
       lancé dans le jeu, lui, ne se retire plus. */
    const pl = S.planets[e.p];
    sous = 'Passe avant, dans la même file';
    if(e.etat === 'prévue' && e.k && pl) sous += ` <button class="btn sm ghost" data-pas-avant="${esc(pl.id)}|${esc(e.k)}" title="Le plan ne le propose plus sur cette planète tant que ta cible n'est pas atteinte">Pas avant ma cible</button>`;
  }
  const cls = [e.type === 'cible' ? 'fin' : '', e.type === 'hors' ? 'hors' : '', e.etat === 'en cours' ? 'fait' : '', e.etat === 'prochaine' ? 'prochaine' : ''].filter(Boolean).join(' ');
  return `<li${cls ? ` class="${cls}"` : ''}><span class="h">${quand}</span><span class="pt"></span><span class="t"><span class="tag">${ETAPES[e.type] || e.type}</span>${quoi}${sous ? `<small>${sous}</small>` : ''}</span></li>`;
}

/* ENH-446 : ce que la dérive dit d'une cible, sous sa pastille. En retard :
   l'écart, la date engagée, la cause quand on la connaît, et de quoi prendre
   la nouvelle date. En avance : l'écart seul. */
/* Un écart en heures et minutes arrondies : « 3 h 10 », « 40 min ». Pas de
   secondes, qui feraient croire à une précision que le prévisionnel n'a pas. */
const ecartTxt = ms => { const m = Math.round(Math.abs(ms) / 60e3), h = Math.floor(m / 60); return h ? `${h} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}` : `${m} min`; };
export function deriveHtml(c, s){
  if(!s || s.etat === 'heure' || s.etat === 'libre') return '';
  const h = ecartTxt(s.ecart);
  if(s.etat === 'avance') return ` <span class="etat ok">en avance de ${h}</span>`;
  let cause = '';
  if(s.cause && s.cause.convoi){
    const de = S.planets[s.cause.convoi.de];
    cause = ` Le convoi${de ? ' depuis ' + esc(planetRef(de)) : ''} prévu à ${esc(formatTime(s.cause.convoi.at))} n'est pas parti : le plan le replace à ${esc(formatTime(s.cause.plusTard.at))}.`;
  }else if(s.cause && s.cause.hors) cause = ` ${esc(s.cause.hors.quoi)} passe maintenant avant elle dans la même file.`;
  return ` <span class="etat retard">en retard de ${h}</span><p class="note derive">Engagée pour ${esc(formatTime(s.engagee))}.${cause} <button class="btn sm ghost" data-chemin-prendre="${esc(cleCible(c))}">Prendre la nouvelle date</button></p>`;
}

/** La ligne d'une cible : repliée, elle dit la cible et son heure de fin. */
function cibleHtml(c, suivi){
  const p = S.planets[c.p];
  if(!p) return '';
  const s = (suivi || {})[cleCible(c)];
  const tourne = c.etapes.some(e => e.type === 'lancer' && e.etat === 'en cours');
  const pastille = c.fin == null
    ? `<span class="etat loin" title="Pas atteinte dans l'horizon du prévisionnel">au-delà de l'horizon</span>`
    : `<span class="etat ${tourne ? 'cours' : 'ok'}">${tourne ? 'en cours · ' : 'prête '}${esc(formatTime(c.fin))}</span>`;
  const derive = deriveHtml(c, s);
  const corps = c.etapes.length
    ? `<ol class="chemin">${c.etapes.map(etapeHtml).join('')}</ol>`
    : `<p class="note">Rien ne part pour elle dans l'horizon : le plan ne trouve ni de quoi la payer ni de quoi la livrer.</p>`;
  const apres = c.kind === 'b' ? ((S.pasAvant || {})[p.id] || []) : [];
  const repousses = apres.length
    ? `<p class="note pas-avant">Après ta cible : ${apres.map(k => `${esc(B_SHORT[k] || k)} <button class="btn sm ghost" data-pas-avant-off="${esc(p.id)}|${esc(k)}">Remettre</button>`).join(' ')}</p>` : '';
  const retard = s && s.etat === 'retard' ? ` · en retard de ${ecartTxt(s.ecart)}` : '';
  return lignePlanete({p, cle:`prevu-${c.kind}-${c.k}`, resume:`${nomCible(c)} · ${c.fin == null ? 'plus tard' : formatTime(c.fin)}${retard}`, corps:pastille + derive + corps + repousses});
}

/** Le nom court d'un chantier, sans son niveau : « Solaire », « Ordinateur ». */
function nomCourt(i){
  if(i.kind === 'b') return B_SHORT[i.k] || String(i.quoi).replace(/\s*\d+$/, '');
  if(i.kind === 't') return ((T[i.k] || {}).n || String(i.k)).replace(/^Technologie /, '');
  return String(i.quoi).replace(/\s*\d+$/, '');
}
/**
 * « Ensuite » : ce que le plan monte hors de tout chemin. Une ligne par
 * planète, et un chantier une fois, en plage de niveaux : une ligne par
 * niveau et par jour noyait la lecture (une colonie neuve montait ses
 * centrales niveau par niveau sur quarante entrées).
 */
function ensuiteHtml(jours, choisie){
  const tous = jours.flatMap(j => j.items);
  if(!tous.length) return '';
  const groupes = new Map();
  for(const i of tous){
    const g = i.kind === 't' ? 'recherche' : i.p;
    if(!groupes.has(g)) groupes.set(g, new Map());
    const m = groupes.get(g), cle = `${i.kind}:${i.k}`, x = m.get(cle);
    if(x){ x.de = Math.min(x.de, i.lvl); x.a = Math.max(x.a, i.lvl); }
    else m.set(cle, {nom:nomCourt(i), de:i.lvl, a:i.lvl});
  }
  /* Les planètes dans l'ordre du jeu (ENH-288), la recherche à la fin. */
  const ordre = [...S.planets.keys()].filter(k => groupes.has(k) && (!choisie || S.planets[k] === choisie)).concat(groupes.has('recherche') ? ['recherche'] : []);
  const lignes = ordre.map(g => {
    const nom = g === 'recherche' ? 'Recherche' : S.planets[g].name;
    const items = [...groupes.get(g).values()].map(x => `${esc(x.nom)} ${x.de === x.a ? x.a : `${x.de}→${x.a}`}`).join(' · ');
    return `<div><span class="j">${esc(nom)}</span><span>${items}</span></div>`;
  }).join('');
  const fin = formatTime(tous[tous.length - 1].at).replace(/\s*\d{1,2}[:h]\d{2}$/, '');
  return `<details class="card ligne"${fold('prevu-ensuite', false)}><summary data-fold="prevu-ensuite" class="plsum"><b>Ensuite, le plan prévoit</b> <span class="note">sans cible posée${fin ? `, d'ici ${esc(fin)}` : ''}</span></summary><div class="ensuite">${lignes}</div></details>`;
}

/** Combien de cibles ont un chemin, sans rien calculer : sans elles, pas de carte Prévu. */
export function prevuCompte(){ return prios().length + priosLf().length; }

/**
 * Le contenu de la carte Prévu.
 * @returns {string}
 */
export function prevuHtml(){
  const {chemins, ensuite, suivi, change} = previsionnel();
  // Un chemin engagé ou une bascule de dérive se garde, et part sur l'autre poste.
  if(change) save();
  if(!chemins.length) return `<p class="note">Aucune cible pour l'instant. Dans le jeu, fais un <b>clic droit</b> sur la case d'un bâtiment, d'une recherche ou d'une forme de vie : elle devient une cible, et son chemin s'affiche ici.</p>`;
  const avecFin = chemins.filter(c => c.fin != null).length;
  /* ENH-484 : une planète à la fois, celle choisie pour tout le panneau ; les
     cibles gardent l'ordre du plan, celles des autres planètes restent
     écrites, masquées. */
  const ps = planetesEnOrdre().filter(p => chemins.some(c => S.planets[c.p] === p));
  const de = p => chemins.filter(c => S.planets[c.p] === p);
  const {p:choisie, barre} = choixPlanete(ps, p => { const l = de(p), r = l.filter(c => (suivi || {})[cleCible(c)] && suivi[cleCible(c)].etat === 'retard').length;
    return {n:l.length, ok:!r, txt:`${l.length} cible${l.length > 1 ? 's' : ''}${r ? ` · ${r} en retard` : ''}`}; }, {tous:`${chemins.length} cibles`});
  const cache = h => h.replace(/^(\s*<details\b[^>]*?)>/, '$1 hidden>');
  /* ENH-589 : la proposition d'ordre, ou de quoi la demander. */
  veilleCibles();
  const ordre = propositionHtml() || (chemins.length > 1 ? `<p class="note"><button class="btn sm ghost" data-ordre-compare="1" title="Compare les dates de tes cibles servies une à une, dans ton ordre et dans celui que le copilote conseille (la plus proche d'être payée d'abord). Rien ne change sans ton accord.">Comparer l'ordre</button></p>` : '');
  return ordre + `<p class="note prev-tete">${chemins.length} cible${chemins.length > 1 ? 's' : ''}, dont ${avecFin} atteinte${avecFin > 1 ? 's' : ''} dans les ${previsionnelReglages().heures} h du prévisionnel. Les heures sont des estimations : les expéditions n'y comptent pas.</p>`
    + barre + chemins.map(c => !choisie || S.planets[c.p] === choisie ? cibleHtml(c, suivi) : cache(cibleHtml(c, suivi))).join('') + ensuiteHtml(ensuite, choisie);
}
/** Remplit la carte Prévu de Recherche / Cibles, si elle est à l'écran. */
export function dessinePrevu(dUnTrait){
  const el = document.getElementById('tdPrevu');
  if(!el) return;
  if(donneesPerimees().perime){ el.innerHTML = ''; return; }
  /* ENH-517 : le prévisionnel coûte une seconde ou plus. La page s'ouvre
     tout de suite, avec l'ancien contenu ou une ligne d'attente, et se
     remplit quand le calcul découpé finit. */
  if(!dUnTrait && !previsionPrete() && planDecoupable()){
    if(!el.innerHTML.trim()) el.innerHTML = '<p class="note">Calcul du prévisionnel…</p>';
    previsionPlusTard(() => dessinePrevu(true));
    return;
  }
  /* ISS-769 : rempli après coup, il arrive après la passe de couleurs de refresh(). */
  try{ el.innerHTML = prevuHtml(); colorie(el); }catch(e){ console.error('Copilote : prévisionnel', e); }
}
