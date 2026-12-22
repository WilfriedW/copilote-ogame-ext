/* ---------- la page Plan, planète par planète (ENH-678) ----------
   Maintenant, Conseils et Sécurité disaient la même planète à trois endroits,
   parfois en se contredisant. Une planète se lit désormais d'une traite : ce
   qui se fait, ce que le plan attend et jusqu'à quand, ce qui tourne, ce qui
   partira ce soir, puis les seuls conseils qui servent.

   Ce module met en page ; REFRESH.today (aujourdhui.js) calcule et lui passe
   des lignes `{html, p, crit?, court?}` déjà dessinées. */
import { S } from '../core/etat.js';
import { esc } from '../core/format.js';
import { formatTime } from '../core/temps.js';
import { meteoVoit } from '../meteo.js';
import { fsRappelActif, prochaineHeure } from '../securite/securite.js';
import { isNight, wakeTime, nuitCoupee, hhmmDe } from '../plan/nuit.js';
import { fold, choixPlanete, lignePlanete, ligneOuverte, listeCartes, plierTout, pleinResume } from './navigation.js';
import { planetesEnOrdre } from './ordre-planetes.js';

/* L'ordre des sections : ce que le joueur peut faire d'abord. */
const SECTIONS = [['afaire', 'À faire'], ['attente', 'En attente'], ['encours', 'En cours'], ['soir', 'Ce soir'], ['conseils', 'Conseils']];
/* Ce qui ne demande aucun geste tout de suite attend replié, son nombre
   visible : dépliées, ces sections noyaient À faire (demande de Wilfried).
   En cours reste ouvert : c'est lui qui mène au chantier. */
const REPLIEES = new Set(['attente', 'soir', 'conseils']);

/**
 * Les sections d'une planète (ou de l'empire), vides omises.
 * @param {Object<string, Object[]>} l les lignes par section
 * @param {string} [vide] ce que dit À faire quand il n'y a rien
 * @param {string} [pid] la planète, pour retenir ce que le joueur y a déplié
 */
export function sectionsHtml(l, vide = '', pid = ''){
  return SECTIONS.map(([k, nom]) => {
    const x = l[k] || [];
    if(!x.length) return k === 'afaire' && vide ? `<div class="plan-sec" data-sec="afaire"><p class="note">${vide}</p></div>` : '';
    const liste = listeCartes(x, 'advice cartes'), cle = `sec:${k}:${pid}`;
    if(!REPLIEES.has(k)) return `<div class="plan-sec" data-sec="${k}"><p class="plan-t">${nom} <span>${x.length}</span></p>${liste}</div>`;
    /* Repliée, une section ne doit pas taire un conseil critique : son nombre le porte. */
    return `<div class="plan-sec" data-sec="${k}"><details class="volet plan-rep"${fold(cle, false)}><summary class="plan-t" data-fold="${esc(cle)}">${nom} <span${x.some(c => c.crit) ? ' class="crit"' : ''}>${x.length}</span></summary>${liste}</details></div>`;
  }).join('');
}
/** Le résumé d'une ligne repliée : les gestes en clair, puis l'attente, ce qui tourne et l'abri du soir. */
function resumeLigne(l){
  const gestes = l.afaire.map(c => c.court).filter(Boolean);
  const att = l.attente[0], n = l.attente.length - 1;
  const reste = [att ? `attend ${esc(att.court || '')}${att.quand ? ` (${att.quand})` : ''}${n > 0 ? `, +${n}` : ''}` : '',
    l.encours.length ? `${l.encours.length} en cours` : '',
    l.soir.length ? `abri à ${l.soir[0].quand}` : '',
    l.conseils.length ? `${l.conseils.length} conseil${l.conseils.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  return gestes.map(g => `<b>${esc(g)}</b>`).join('') + (reste || !gestes.length ? `<span>${reste || 'rien à signaler'}</span>` : '');
}
/**
 * Toutes les planètes, une à la fois ou en lignes repliées (« Toutes les
 * planètes »), à la planète choisie pour tout le panneau.
 * @param {Object<string, Object[]>} vues les lignes de chaque section, `p` l'indice de leur planète
 * @param {(p:Object)=>string} vide ce que dit une planète sans rien à faire
 */
export function planetesHtml(vues, vide){
  const ps = planetesEnOrdre().filter(p => meteoVoit({pid:p.id}));
  const par = new Map(ps.map(p => { const i = S.planets.indexOf(p);
    return [p, Object.fromEntries(SECTIONS.map(([k]) => [k, (vues[k] || []).filter(c => c.p === i && !c.luneDe)]))]; }));
  const n = p => par.get(p).afaire.length, crit = p => par.get(p).afaire.some(c => c.crit);
  const total = ps.reduce((a, p) => a + n(p), 0);
  const {p:choisie, barre} = choixPlanete(ps, p => ({n:n(p), crit:crit(p), txt:n(p) ? `${n(p)} à faire` : 'rien à faire'}), {tous:total ? `${total} à faire` : 'rien à faire'});
  const ligne = p => lignePlanete({p, cle:'maintenant', resume:'', sous:resumeLigne(par.get(p)), n:n(p), crit:crit(p), sobre:true,
    /* La ligne masque son titre quand elle est seule : le sélecteur juste
       au-dessus nomme déjà la planète. Les hangars presque pleins, eux, n'y
       sont pas : ils se redisent en tête. */
    corps:`<div class="plan-pleins">${pleinResume(p)}</div>` + sectionsHtml(par.get(p), vide(p), p.id)});
  if(!choisie) return barre + plierTout('maintenant', ps.length) + ps.map(ligne).join('');
  /* Sans sélecteur (une seule planète), la ligne garde son titre. */
  return barre + ps.map(p => p === choisie ? ligneOuverte(ligne(p)).replace('pl-onglet', ps.length > 1 ? 'pl-onglet seule' : 'pl-onglet')
    : ligne(p).replace(/^(\s*<details\b[^>]*?)>/, '$1 hidden>')).join('');
}
/**
 * Le bandeau du soir : dès le rappel, ou quand des planètes ont leur mise à
 * l'abri à lancer. Rien un soir où le joueur a coupé le mode nuit.
 * @param {number} n combien de mises à l'abri attendent un clic
 * @param {number} now
 */
export function soirHtml(n, now){
  const rappel = fsRappelActif();
  if(nuitCoupee(now) || !(n || rappel)) return '';
  const reveil = wakeTime(now), couche = isNight(now) || S.day.night && !(reveil > now) ? 0 : prochaineHeure(hhmmDe(S.day.nightStart), now);
  const faits = [n ? `${n} planète${n > 1 ? 's' : ''} à mettre à l'abri` : 'rien à mettre à l\'abri', couche && couche < reveil ? `coucher ${formatTime(couche)}` : '', reveil ? `réveil ${formatTime(reveil)}` : ''].filter(Boolean).join(' · ');
  return `<div class="card plan-soir"><b>🌙 Ce soir</b> <span class="note">${faits}</span>${rappel ? '<button class="btn sm ghost" data-fsvu="1" title="Éteint le rappel « FS » de l\'icône">Vu</button>' : ''}</div>`;
}
