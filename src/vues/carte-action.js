/* ---------- le rendu d'une action ----------
   Vue de l'issue #49 : une carte d'action du plan (`actHtml`), ses pourquoi
   repliés (`whyParts`), ses pastilles à recopier (`copyChips`), son « Non »
   et la liste de ce qui est de côté (`noBtn`, `noListe`), le compte à rebours
   (`rebours`, `majRebours`), et la ligne de ce qui est de côté. Les noms des niveaux (`SEV_LABEL`) vivent dans carte.js. */
import { S } from '../core/etat.js';
import { esc, qHtml, fmtLigne, planetRef, planetTag } from '../core/format.js';
import { dur, formatTime } from '../core/temps.js';
import { SHIPS, parseC, SHIP_PLURAL, planeteEn, volsSelonVitesse } from '../flotte/vaisseaux.js';
import { fleetUrl, commandeUrl, goAttr, goNote } from '../jeu/liens.js';
import { clock } from '../minuteurs/minuteurs.js';
import { whyLead } from '../plan/journee.js';
import { dailyMissions, NO_KINDS, actKey, noLabel, noCourt } from '../plan/missions.js';
import { NIVEAU_SEV, constatsIgnores } from '../regles/moteur.js';
import { uiOuvert, uiVu } from './navigation.js';
import { vitessesHtml, vaisseauxTexte } from './itineraire.js';
import { gabCarte, gabPuces, gabNiv, gabLigne } from './carte.js';
/* Les valeurs à retaper dans le jeu, en pastilles cliquables. Le presse-papier
   reste du côté du joueur : c'est lui qui colle, l'extension ne remplit aucun
   champ — ce serait jouer à sa place, et c'est ce qui fait bannir un compte.
   Les coordonnées sont découpées comme les trois champs du jeu. */
export function copyChips(a){
  const out = [];
  // Ce que le lien fait remplir par le jeu n'a pas à être retapé. Les
  // ressources, la page Flotte les pose elle-même (ENH-145) ; leurs
  // pastilles restent pour le cas où le jeu aurait changé ses champs.
  if(!fleetUrl(a)){
    for(const [k,n] of Object.entries((a && a.ships) || {})) if(n>0) out.push([SHIPS[k] ? SHIPS[k].n : SHIP_PLURAL[k] || k, String(n)]);
    const c = a && a.dest ? parseC(a.dest) : null;
    if(c) [['galaxie',c[0]],['système',c[1]],['position',c[2]]].forEach(x=>out.push([x[0], String(x[1])]));
  }
  const RES = ['métal','cristal','deutérium'];
  // ENH-339 : chaque ressource à sa couleur, ici aussi.
  ((a && a.res) || []).forEach((x,j)=>{ if(x>0) out.push([RES[j], String(Math.floor(x)), ' c-' + 'mcd'[j]]); });
  if(!out.length) return '';
  return `<div class="cp"><span class="cpl">À recopier</span>` + out.map(([l,v,c])=>`<button class="chip${c || ''}" data-copy="${esc(v)}" aria-label="Copier ${esc(v)}" title="Copier ${esc(v)}">${esc(l)} <b>${esc(v)}</b><span class="ci" aria-hidden="true">⧉</span></button>`).join('') + `</div>`;
}
/* Une carte dit d'abord quoi faire, ce que ça coûte et quand c'est fini : le
   reste — pourquoi cette action, d'où viennent les chiffres, ce que le lien
   fait vraiment — se lit à la demande derrière le ⓘ. Ces phrases restent
   vraies et atteignables ; les empiler sur la carte les rendait illisibles.
   Le ⓘ se pose sur la ligne du type de carte, son texte s'ouvre sous la carte :
   un <details> ne sait pas séparer son résumé de son corps, d'où ce repli à la
   main. `button` est déjà exclu du clic qui ouvre le jeu : le ⓘ ne navigue pas. */
let whyN = 0;
/**
 * @param {string[]} parts les pourquoi, le premier porte la raison
 * @param {string} [key] la carte qui les porte : le ⓘ ouvert le reste au rendu suivant
 * @param {{how?: string[], complet?: boolean}} [opt] `how` : les étapes « Comment
 *   faire », en HTML déjà échappé ; `complet` : la carte ne pose pas la raison
 *   sur sa face, le repli la garde donc
 * @returns {string[]} [le bouton ⓘ, le texte replié, la raison en une phrase].
 */
export function whyParts(parts, key, opt = {}){
  const p = parts.filter(Boolean), how = (opt.how || []).filter(Boolean);
  if(!p.length && !how.length) return ['', '', ''];
  const lead = p.length ? whyLead(p[0]) : '';
  // Un ⓘ qui rouvrirait la phrase déjà lue sur la carte ne sert à rien.
  if(!how.length && !opt.complet && p.length === 1 && lead === p[0]) return ['', '', lead];
  const id = 'why' + (++whyN);
  /* Le repli ne redit pas la phrase que la carte porte déjà : il reprend le
     premier pourquoi à partir d'où elle s'arrête. Sans ça, ouvrir le ⓘ relit
     la même ligne avant d'arriver aux chiffres, et c'est pour les chiffres
     qu'on l'ouvre. */
  const reste = !p.length ? '' : opt.complet ? p[0]
    : p[0].startsWith(lead) ? p[0].slice(lead.length).replace(/^[\s·.]+/, '') : p[0];
  const corps = (reste ? [reste] : []).concat(p.slice(1));
  /* ENH-205 : « Comment faire » se lit derrière le même ⓘ que le pourquoi. Un
     volet de plus en bas de carte, c'était deux aides à deux endroits et une
     ligne prise sur chaque carte. Les étapes portent un <b> voulu : leurs
     auteurs échappent ce qui vient du jeu. */
  const etapes = how.length ? `<p class="how-t">Comment faire</p><ol>${how.map(x=>`<li>${x}</li>`).join('')}</ol>` : '';
  /* L'identifiant du DOM reste un compteur : la même carte peut se dessiner
     deux fois (maintenant et plus tard dans la journée). L'état, lui, suit la
     carte. */
  const sec = key ? key + '.pourquoi' : '', ouvert = sec && uiOuvert(sec, false);
  return [`<button class="i" type="button" aria-expanded="${ouvert ? 'true' : 'false'}" aria-controls="${id}"${sec ? ` data-ui="${esc(sec)}"` : ''} aria-label="${how.length ? 'Pourquoi et comment faire' : 'Pourquoi cette action'}">ⓘ</button>`,
    `<div class="why" id="${id}"${ouvert ? '' : ' hidden'}>${corps.map(x=>`<p>${esc(x)}</p>`).join('')}${etapes}</div>`,
    lead];
}
/**
 * Une carte d'action du plan, au gabarit A (ENH-325, revue des cartes) : le
 * niveau au liseré, la rubrique en sur-titre, Lancé et Non en haut à droite,
 * le titre, puis une ligne de faits (coût en puces étiquetées, durée, fin).
 * La raison se lit entière derrière le ⓘ : coupée sur la carte, elle
 * s'arrêtait au milieu d'une phrase (« pour ne pas perdre la… »).
 * @param {object} a l'action
 * @param {boolean} withBtn avec ses boutons
 * @param {{sousPlanete?: boolean}} [opt] la carte se lit sous la ligne de sa
 *   planète : la rubrique ne la renomme pas
 */
export function actHtml(a, withBtn, opt = {}){
  if(a && a.kind === 'transfer' && a.dest && S.planets[a.p]) return volHtml(a, withBtn);
  const ck = actKey(a); uiVu(ck);
  const sources = [a.why,
    a.src==='estimé' ? 'Prix et durée estimés d\'après les niveaux déjà vus, pas lus sur le jeu ; la durée est probablement sous-estimée.' : a.src==='lu' && a.at ? `Prix lu à ${formatTime(a.at)}.` : '',
    goNote(a)];
  /* Ce que Préparer pose déjà n'a pas à se lire sur la carte : « À recopier »
     reste derrière le ⓘ, pour le jour où le jeu changerait ses champs. */
  const cp = copyChips(a);
  /* La raison en entier sur la carte, sa première phrase sans coupe : coupée
     à 120 signes, elle s'arrêtait en plein milieu (« pour ne pas perdre
     la… »). Le ⓘ garde la suite, sans redire cette phrase. */
  const why = String(a.why || '').trim(), fin = why.search(/(?:[.!?](?=\s)|\s·\s)/);
  const lead = fin > 0 ? why.slice(0, fin + 1).replace(/[\s·]+$/, '') : why;
  sources[0] = fin > 0 ? why.slice(fin + 1).replace(/^[\s·.]+/, '') : '';
  let [wi, wb] = whyParts(sources, ck, {complet:true});
  if(cp) { if(!wi) [wi, wb] = whyParts(['Si la page du jeu ne reprend pas les valeurs :'], ck, {complet:true}); wb = wb.replace(/<\/div>$/, cp + '</div>'); }
  const faits = [a.cost ? gabPuces(a.cost) : '', a.dur ? `<span class="mono">${dur(a.dur)}</span>` : '', a.end ? `<span>fin ${formatTime(a.end)}</span>` : '',
    lead ? `<div class="but">${esc(lead)}</div>` : ''].filter(Boolean).join('');
  const sev = a.niveau ? NIVEAU_SEV[a.niveau] : '';
  /* Le même lien que Ressources en trop : la case ouverte, et la quantité
     ou le niveau visé que la page sait poser ou entourer. */
  return `<li data-ck="${esc(ck)}"${gabNiv(sev)}${goAttr(commandeUrl(a))}${envoiAttr(a)}>`
    + gabCarte({sev, sur:rubrique(a.q, opt.sousPlanete), titre:esc(a.titre || a.what), faits, wi, wb, boutons:boutonsAct(a, withBtn)}) + `</li>`;
}
/**
 * La rubrique d'une carte : « Bâtiment · Planète mère » nomme sa planète, que
 * la ligne de planète au-dessus nomme déjà (revue des cartes).
 * @param {string} q
 * @param {boolean} [sousPlanete]
 */
export function rubrique(q, sousPlanete){
  const i = String(q || '').indexOf(' · ');
  return sousPlanete && i >= 0 ? esc(q.slice(0, i)) : qHtml(q);
}

/** « Lancé » et « Non » d'une carte du plan. */
function boutonsAct(a, withBtn){
  if(!withBtn) return '';
  if(a.kind==='fleet') return `<button class="btn sm" data-sent="1">Envoyé</button>`;
  const btn = `<button class="btn sm primary" data-launch='${esc(JSON.stringify({kind:a.kind,k:a.k,lvl:a.lvl,pid:(S.planets[a.p]||{}).id,n:a.n,id:a.id,ships:a.ships,cost:a.cost,coords:a.coords,dest:a.dest,mission:a.mission,dur:Math.round(a.dur),what:a.what}))}'>Lancé</button>`;
  return NO_KINDS[a.kind] ? btn + noBtn(actKey(a)) : btn;
}
/* ENH-311 : ouvrir une carte de transport la retient comme « Préparer »
   (ISS-161) : le vol compte dès que ses vaisseaux ont quitté le quai, et
   Maintenant peut rappeler la livraison sans attendre que le jeu la montre. */
function envoiAttr(a){
  const de = S.planets[a.p];
  return a.kind === 'transfer' && (a.mission === 3 || a.mission === 4) && de && de.coords && (a.res || []).some(x => x > 0) && fleetUrl(a)
    ? ` data-envoi="${esc(JSON.stringify({de:de.coords, dest:a.dest, mission:a.mission, ships:a.ships, charge:a.res}))}"` : '';
}
const RES_COURT = ['métal', 'cristal', 'deut'];
/* La carte de flotte de Maintenant tient en un titre et une ligne (maquette
   B, choisie par Wilfried) : elle se lit sous la ligne de sa planète, qui
   nomme déjà le départ ; la redire en pastille deux fois, puis recopier la
   charge en bas, faisait trois lignes pour une seule information. Ce qui sert
   rarement (les valeurs à copier, que le lien pose déjà, et le tableau des
   vitesses) passe derrière le ⓘ. La raison et les heures prennent toute la
   largeur, au lieu de laisser la moitié droite vide sous les boutons. */
function volHtml(a, withBtn){
  const ck = actKey(a); uiVu(ck);
  const de = S.planets[a.p], dst = planeteEn(a.dest);
  const charge = (a.res || []).map((x, j) => x > 0 ? `${fmtLigne(x)} ${RES_COURT[j]}` : '').filter(Boolean).join(' · ');
  const vx = vaisseauxTexte(a.ships);
  const quoi = charge || vx || 'Flotte';
  const vers = `${dst ? planetTag(planetRef(dst)) + ' ' : ''}<span class="mono">${esc(a.dest)}</span>`;
  const retour = a.mission === 3 && a.end && a.dur ? a.end + a.dur*1000 : 0;
  const depart = a.end && a.dur ? a.end - a.dur*1000 : Date.now();
  const vols = de.coords && vx ? volsSelonVitesse(de.coords, a.dest, a.ships, {depart, retour:!!retour}) : [];
  const fuel = vols.length ? vols[0].fuel : 0;
  const temps = [charge ? vx : '', a.dur ? `vol ${dur(a.dur)}` : '', a.end ? `arrivée ${formatTime(a.end)}` : '', retour ? `retour ${formatTime(retour)}` : '',
    fuel > 0 ? `${fmtLigne(fuel)} deut de carburant` : ''].filter(Boolean).join(' · ');
  const replie = copyChips(a) + vitessesHtml(vols);
  let [wi, wb, lead] = whyParts([a.why, goNote(a)], ck);
  if(replie && !wi) [wi, wb, lead] = whyParts([a.why, goNote(a)], ck, {complet:true});
  if(replie && wb) wb = wb.replace(/<\/div>$/, replie + '</div>');
  const sev = a.niveau ? NIVEAU_SEV[a.niveau] : '';
  /* ENH-325 : au gabarit A. Le sur-titre dit le geste, le titre quoi et vers
     où ; la raison et les heures sur la ligne de faits. */
  const faits = (lead ? `<div class="but">${esc(lead)}</div>` : '') + (temps ? `<div class="vol-t">${esc(temps)}</div>` : '');
  return `<li class="vol" data-ck="${esc(ck)}"${gabNiv(sev)}${goAttr(commandeUrl(a))}${envoiAttr(a)}>`
    + gabCarte({sev, sur:esc(a.titre || 'Flotte'), titre:`${esc(quoi)} <span class="fleche" aria-label="vers">→</span> ${vers}`, faits, wi, wb,
      boutons:boutonsAct(a, withBtn), remedes:a.suite ? [`<div class="c-faits">${esc(a.suite)}</div>`] : []}) + `</li>`;
}
/** Le compte à rebours, « 1 h 02 min 05 s », relu chaque seconde. */
export function rebours(ms){ const s = Math.max(0, Math.round((ms - Date.now()) / 1000)); return clock(s); }
export function majRebours(){
  try{ document.querySelectorAll('[data-impact]').forEach(el => { el.textContent = rebours(+el.dataset.impact); }); }catch(e){}
}
export function noBtn(key){ return `<button class="btn sm ghost" data-no="${esc(key)}" title="Ne plus proposer ça">Non</button>`; }
/**
 * Ce qui est de côté, une ligne par carte, avec son propre « Remettre ».
 * Un seul bouton en bloc obligeait à tout reprendre pour récupérer une carte —
 * et surtout il ne disait pas ce qui était écarté : un compte, pas une liste.
 * @param {object[]} [missions] les missions du dessin en cours, refusées comprises
 * @returns {string} vide quand rien n'est de côté
 */
export function noListe(missions){
  const keys = Object.keys(S.daily.no), ign = constatsIgnores();
  if(!keys.length && !ign.length) return '';
  // Les missions ne se nomment qu'en les recalculant : on ne le fait que s'il
  // y en a une de côté.
  /* ISS-539 : Aujourd'hui passe celles qu'il vient de calculer ; les refaire
     ici doublait le calcul des missions à chaque dessin dès qu'une était de
     côté. */
  const miss = keys.some(k=>k.slice(0,2) === 'm:') ? (missions || dailyMissions()) : [];
  const lignes = keys.map(k=>{ const nom = noLabel(k, miss), court = noCourt(k, miss);
    // ENH-325 : une ligne d'état (gabarit C), son bouton à droite.
    return `<li class="refus">` + gabLigne({nom:`<span${court !== nom ? ` title="${esc(nom)}"` : ''}>${esc(court)}</span>`, echeance:ageDuRefus(S.daily.no[k]), boutons:`<button class="btn sm ghost" data-noone="${esc(k)}">Remettre</button>`}) + `</li>`; }).join('')
    /* ENH-419 : une alerte ou un plafond écarté par « Non » (ou « Ignorer »
       dans Conseils) se remet d'ici aussi ; avant, il ne revenait qu'à son
       délai ou quand la situation changeait. */
    + ign.map(x => `<li class="refus" title="Revient aussi seule quand la situation change, ou au bout du délai des Réglages">` + gabLigne({nom:esc(x.what), echeance:ageDuRefus(x.at), boutons:`<button class="btn sm ghost" data-ignone="${esc(x.key)}">Remettre</button>`}) + `</li>`).join('');
  /* ENH-398 : la liste est une vue de Maintenant, plus un volet. Le plan
     retire vraiment ce qui est de côté (`refused`) : un vieux « Non » peut
     tenir un bâtiment à l'écart depuis des jours, d'où son âge sur la ligne. */
  return `<ul class="advice cartes">${lignes}</ul>
    <div class="row cote-pied"><span class="note">Le plan fait sans elles ; rien ne les ramène toutes seules.</span>${keys.length + ign.length > 1 ? `<button class="btn sm ghost" data-noclear="1">Tout remettre</button>` : ''}</div>`;
}
/** Combien de cartes sont de côté : celles du plan et les constats écartés (ENH-419). */
export function coteN(){ return Object.keys(S.daily.no).length + constatsIgnores().length; }
/**
 * Depuis quand une carte est de côté, en jours au-delà d'une journée.
 * @param {number} t l'heure du « Non » ; une ancienne sauvegarde peut ne pas l'avoir
 */
function ageDuRefus(t){
  if(typeof t !== 'number' || !(t > 0)) return '';
  const h = Math.floor((Date.now() - t) / 3600e3);
  return h >= 24 ? `depuis ${Math.floor(h / 24)} j` : h >= 1 ? `depuis ${h} h` : 'à l\'instant';
}

