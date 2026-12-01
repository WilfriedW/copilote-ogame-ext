/* ---------- les conseils ----------
   Le bloc des conseils d'Aujourd'hui : les constats du moteur que le plan ne
   sert pas déjà par une carte (`conseilLignes`, src/plan/a-faire.js), leur rendu (`conseilHtml`,
   `conseilsHtml`) et la planète ouverte dans le jeu, qui passe en tête.

   Module des vues (issue #49), calé sur l'issue #16. Il emprunte encore à app.js
   ce qui n'a pas de module : ce cycle-là est toléré tant qu'app.js existe, et
   rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { esc, costHtml } from '../core/format.js';
import { planetById } from '../core/planetes.js';
import { meteoFiltre, meteoVoit } from '../meteo.js';
import {
  NIVEAUX, NIVEAU_SEV, DOMAINES, ignKey, statutPill
} from '../regles/moteur.js';
import { goUrl, goAttr } from '../jeu/liens.js';
import { SEV_LABEL } from './carte-action.js';
import { fold } from './navigation.js';
import { conseilLignes, conseilPayable, conseilAFaire } from '../plan/a-faire.js';

/* ---------- les règles du moteur : le bloc des conseils ---------- */
/** La planète ouverte dans le jeu : `S.cur` est le gid que chaque instantané reprend. */
function planeteOuverte(){
  const ps = S.planets || [];
  return ps.find(p => S.cur != null && p.gid != null && String(p.gid) === String(S.cur)) || ps[0] || null;
}
/* La carte mène à la planète du constat, d'un clic du joueur. Plus vers la
   page d'un chantier en attente : rien n'y était payable (ISS-166). */
function conseilGo(l, p){
  // un conseil de lune mène à la lune (ENH-184)
  if(l.vars && typeof l.vars.go === 'string' && l.vars.go) return l.vars.go;
  const pi = p ? S.planets.indexOf(p) : -1;
  return pi >= 0 ? goUrl('overview', pi) : null;
}
function conseilHtml(l, avecPlanete){
  const p = planetById(l.pid);
  const prix = l.cost;
  const cout = prix ? ` ${costHtml(prix)} <span class="note">${conseilPayable(l) ? 'payable maintenant' : 'pas encore payable'}</span>` : '';
  const tete = [l.domaine ? DOMAINES[l.domaine] || l.domaine : '', avecPlanete && p && S.planets.length > 1 ? p.name : ''].filter(Boolean).join(' · ');
  /* Plus de lien « source » : il menait presque toujours au même article du
     wiki, et la carte dit déjà quoi faire et où. */
  /* Une ligne sans geste possible se lit en retrait : elle ne compte pas. */
  return `<li${goAttr(conseilGo(l, p))}${conseilAFaire(l) ? '' : ' class="pour-info" title="Pour info : rien à faire maintenant, cette ligne ne compte pas."'}><span class="pill ${l.sev}">${SEV_LABEL[l.sev] || ''}</span><span class="what">${tete ? `<span class="note">${esc(tete)}</span> ` : ''}${esc(l.what)}${statutPill(l.statut)}</span>`
    + `<span class="why">${esc(l.why)}${l.action ? `<br>→ <b>${esc(l.action)}</b>${cout}` : ''}`
    /* « Scanner » ouvre la page à relire, d'un clic du joueur, comme toutes les
       cartes : le copilote ne navigue jamais seul. */
    + `${l.vars && l.vars.url ? ` <button class="btn sm" data-prep="${esc(l.vars.url)}">Scanner</button>` : ''}`
    + `${l.regle ? ` <button class="btn sm ghost" data-ign="${esc(ignKey(l))}" title="Masqué jusqu'à ce que la situation change, ou 24 h">Ignorer</button>` : ''}</span></li>`;
}
/** « Voir tout » : ce qui se fait d'abord, puis ce qui se lit pour information. */
function triHtml(faire, info){
  return (faire.length ? `<ul class="advice">${faire.map(x => conseilHtml(x, true)).join('')}</ul>` : '')
    + (info.length ? `<p class="note pour-info mt-2" title="Un conseil, ou rien de faisable maintenant : ces lignes ne comptent ni dans le chiffre de l'onglet ni dans la météo.">Pour info · rien à faire maintenant (${info.length})</p>`
      + `<ul class="advice">${info.map(x => conseilHtml(x, true)).join('')}</ul>` : '');
}
/**
 * Le bloc des conseils d'Aujourd'hui : trois lignes de la planète ouverte dans
 * le jeu, puis l'empire entier, filtrable. Rien quand il n'y a rien à dire.
 */
export function conseilsHtml(plan){
  /* Le filtre de la météo vaut ici comme ailleurs : une planète choisie dans la
     grille, et le bloc ne parle plus que d'elle. */
  const mf = typeof meteoFiltre === 'function' ? meteoFiltre() : null;
  const toutes = conseilLignes(plan).filter(x => typeof meteoVoit !== 'function' || meteoVoit(x));
  if(!toutes.length) return '';
  /* Ce qui n'a aucun geste possible (un conseil, rien de payable) ne monte
     pas en tête et se lit à part dans « Voir tout », sous « Pour info » : il
     ne se compte pas, il ne se mêle pas à ce qui se fait (ENH-279). */
  const l = toutes.filter(conseilAFaire);
  const cur = mf || planeteOuverte(), f = (S.ui && S.ui.cf) || {};
  /* La tête parle de la planète ouverte : ce qui s'y fait d'abord, puis, s'il
     reste de la place, ce qui s'y lit pour information. */
  const tete = cur ? l.filter(x => x.pid === cur.id).concat(toutes.filter(x => x.pid === cur.id && !l.includes(x))).slice(0, 3) : [];
  /* Un critique qui n'est pas dans les trois lignes de tête ouvre « Voir tout »
     de force, sans toucher au choix enregistré : passé, le volet revient comme
     le joueur l'avait laissé. */
  const critique = l.some(x => x.sev === 'bad' && !tete.includes(x));
  /* « Voir tout » montre le reste : les lignes de tête y revenaient en double. */
  const autres = l.filter(x => !tete.includes(x)).concat(toutes.filter(x => !l.includes(x) && !tete.includes(x)));
  const tri = autres.filter(x => (!f.domaine || x.domaine === f.domaine) && (!f.niveau || x.niveau === f.niveau)
    && (!f.planete || x.pid === f.planete) && (!f.manque || x.regle === 'FDV_DATA_MISSING'));
  const sel = (k, vide, opts) => `<select data-cf="${k}" class="w-auto"><option value="">${esc(vide)}</option>${opts.map(([v, n]) => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const filtres = `<div class="row gap-2 m-0 mt-2 mb-2">`
    + sel('domaine', 'Tous les domaines', Object.entries(DOMAINES))
    + sel('niveau', 'Tous les niveaux', NIVEAUX.map(n => [n, SEV_LABEL[NIVEAU_SEV[n]]]))
    + (S.planets.length > 1 && !mf ? sel('planete', 'Toutes les planètes', S.planets.map(p => [p.id, p.name])) : '')
    + `<label class="note row gap-1"><input type="checkbox" data-cf="manque" ${f.manque ? 'checked' : ''} class="interrupteur">Données manquantes</label></div>`;
  /* Repliable comme toute carte titrée (ENH-75) ; un critique la garde ouverte. */
  return `<details class="card"${fold('alertes', true, l.some(x => x.sev === 'bad'))}><summary data-fold="alertes">Conseils${cur && S.planets.length > 1 ? ` <span class="note">${esc(cur.name)}</span>` : ''}${tete.filter(x => l.includes(x)).length ? ` <span class="note">(${tete.filter(x => l.includes(x)).length})</span>` : ''}</summary>`
    + (tete.length ? `<ul class="advice">${tete.map(x => conseilHtml(x, false)).join('')}</ul>`
      : `<p class="note">Rien à signaler${cur ? ` sur ${esc(cur.name)}` : ''}.</p>`)
    + (autres.length ? `<details class="volet"${fold('conseils', false, critique)}><summary class="note" data-fold="conseils">Voir tout (${autres.length})</summary>${filtres}`
      + (tri.length ? triHtml(tri.filter(x => l.includes(x)), tri.filter(x => !l.includes(x))) : '<p class="note">Aucun conseil pour ces filtres.</p>')
      + `</details>` : '')
    + `</details>`;
}
