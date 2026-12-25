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
import { luneNomDe } from '../lunes/lunes.js';
import { clock } from '../minuteurs/minuteurs.js';
import { whyLead } from '../plan/journee.js';
import { dailyMissions, NO_KINDS, actKey, noLabel, noCourt } from '../plan/missions.js';
import { NIVEAU_SEV, constatsIgnores } from '../regles/moteur.js';
import { fold, uiOuvert, uiVu } from './navigation.js';
import { vitessesHtml, vaisseauxTexte } from './itineraire.js';
import { gabDuo, gabColonnes, gabMajus, gabMontants, gabNiv, gabLigne } from './carte.js';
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
  // Un nom de colonie se colle dans le jeu : rien ne le remplit à sa place.
  ((a && a.copie) || []).forEach(x=>out.push(['Nom', x]));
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
 * Le ⓘ d'une carte à faire : des colonnes, les seules phrases qui ne tiennent
 * pas dans une colonne, et les étapes repliées. Rien de ce que la carte dit
 * déjà ne s'y répète (demande de Wilfried, 2026-12-23).
 * @param {string} key la carte : le ⓘ ouvert le reste au rendu suivant
 * @param {{cols?:Array<[string,string]>, dit?:string[], how?:string[], plus?:string}} o
 *   `cols`, `how` et `plus` en HTML déjà échappé, `dit` en texte brut
 * @returns {string[]} [le bouton ⓘ, le détail replié] ; vides sans rien à dire
 */
export function detailCarte(key, o){
  const dit = (o.dit || []).filter(Boolean), how = (o.how || []).filter(Boolean);
  const corps = gabColonnes(o.cols) + dit.map(x => `<p>${esc(gabMajus(x))}</p>`).join('')
    + (how.length ? `<details class="how c-comment"${fold(key + '.comment', false)}><summary data-fold="${esc(key + '.comment')}">Comment faire</summary><ol>${how.map(x => `<li>${x}</li>`).join('')}</ol></details>` : '')
    + (o.plus || '');
  if(!corps) return ['', ''];
  const id = 'why' + (++whyN), sec = key + '.pourquoi', ouvert = uiOuvert(sec, false);
  return [`<button class="i" type="button" aria-expanded="${ouvert ? 'true' : 'false'}" aria-controls="${id}" data-ui="${esc(sec)}" aria-label="Détail de la carte">ⓘ</button>`,
    `<div class="why" id="${id}"${ouvert ? '' : ' hidden'}>${corps}</div>`];
}
/**
 * Une carte d'action du plan, sur deux lignes : ce qu'on lance, puis son prix
 * et sa fin. La raison et la durée se lisent derrière le ⓘ.
 * @param {object} a l'action
 * @param {boolean} withBtn avec ses boutons
 * @param {{sousPlanete?: boolean}} [opt] la carte se lit sous la ligne de sa
 *   planète ; sinon elle la nomme
 */
export function actHtml(a, withBtn, opt = {}){
  if(a && a.kind === 'transfer' && a.dest && S.planets[a.p]) return volHtml(a, withBtn);
  const ck = actKey(a); uiVu(ck);
  const cols = [['Durée', a.dur ? dur(a.dur) : ''],
    a.src === 'estimé' ? ['Prix et durée', 'Estimés'] : a.src === 'lu' && a.at ? ['Prix lu à', formatTime(a.at)] : null];
  const [wi, wb] = detailCarte(ck, {cols, dit:[a.why], plus:copyChips(a)});
  const sev = a.niveau ? NIVEAU_SEV[a.niveau] : '';
  /* Le même lien que Ressources en trop : la case ouverte, et la quantité
     ou le niveau visé que la page sait poser ou entourer. */
  const note = goNote(a);
  return `<li data-ck="${esc(ck)}"${gabNiv(sev)}${goAttr(commandeUrl(a))}${envoiAttr(a)}${note ? ` title="${esc(note)}"` : ''}>`
    + gabDuo({sev, titre:esc(a.titre || a.what), ligne:[opt.sousPlanete ? '' : rubrique(a.q), gabMontants(a.cost || (a.kind === 'fleet' && a.res)), a.end ? `fin ${formatTime(a.end)}` : ''],
      wi, wb, boutons:boutonsAct(a, withBtn)}) + `</li>`;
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
/**
 * Ce qu'une carte d'envoi dit de son vol, qu'elle vienne du plan ou des
 * missions : le titre (quoi, vers où) et les colonnes du ⓘ. Le départ est la
 * ligne de planète qui porte la carte ; il ne se redit pas.
 * @param {{p:number, dest:string, ships:object, res?:number[], mission:number, dur?:number, end?:number, retour?:number, pct?:number, destLune?:boolean}} v
 *   `dur` en secondes, `end` et `retour` en millisecondes
 * @returns {{titre:string, cols:Array<[string,string]>, plus:string}} HTML déjà échappé
 */
export function volCarte(v){
  const de = S.planets[v.p], dst = planeteEn(v.dest);
  const charge = gabMontants(v.res), vx = vaisseauxTexte(v.ships);
  /* Une lune partage les coordonnées de sa planète : la nommer, sinon la
     carte semble envoyer la flotte d'où elle part. */
  const vers = !dst ? `<span class="mono">${esc(v.dest)}</span>`
    : v.destLune && luneNomDe(dst) ? planetTag(planetRef(dst)).replace(esc(planetRef(dst)), () => esc(luneNomDe(dst))) : planetTag(planetRef(dst));
  const depart = v.end && v.dur ? v.end - v.dur*1000 : Date.now();
  const vols = de && de.coords && vx ? volsSelonVitesse(de.coords, v.dest, v.ships, {depart, retour:!!v.retour}) : [];
  const vol = vols.find(x => x.pct === v.pct) || vols[0];
  /* Ce que Préparer pose dans la page Flotte n'a pas à se relire ici. Sans ce
     lien, le joueur saisit tout lui-même : les valeurs et les vitesses restent. */
  const main = !fleetUrl(v);
  return {
    titre:`${charge || esc(vx) || 'Flotte'} <span class="c-vers"><span class="fleche" aria-label="vers">→</span> ${vers}</span>`,
    cols:[charge ? ['Flotte', esc(vx)] : null, v.retour ? ['Retour', formatTime(v.retour)] : null,
      vol && vol.fuel > 0 ? ['Carburant', `<span class="c-d">${fmtLigne(vol.fuel)} deut</span>`] : null],
    plus:main ? copyChips(v) + vitessesHtml(vols, v.pct) : ''
  };
}
/* Une carte d'envoi du plan : « 1,4 M cristal → Iris », puis le chantier
   qu'elle sert et son arrivée. */
function volHtml(a, withBtn){
  const ck = actKey(a); uiVu(ck);
  const v = volCarte(Object.assign({}, a, {retour:a.mission === 3 && a.end && a.dur ? a.end + a.dur*1000 : 0}));
  /* Le plan dit en deux mots ce que l'envoi sert (`but`) ; à défaut, la
     première phrase de sa raison, et la suite dans le ⓘ. */
  const [wi, wb] = detailCarte(ck, {cols:(a.detail || []).map(([t, x]) => [esc(t), esc(x)]).concat(v.cols), dit:a.but ? [a.note] : [a.why], plus:v.plus});
  const sev = a.niveau ? NIVEAU_SEV[a.niveau] : '';
  return `<li class="vol" data-ck="${esc(ck)}"${gabNiv(sev)}${goAttr(commandeUrl(a))}${envoiAttr(a)}>`
    + gabDuo({sev, titre:v.titre, ligne:[esc(a.but || whyLead(a.why)).replace(/\.$/, ''), a.end ? `arrive ${formatTime(a.end)}` : ''], wi, wb,
      boutons:boutonsAct(a, withBtn), remedes:a.suite ? [`<div class="c-sous">${esc(a.suite)}</div>`] : []}) + `</li>`;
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

