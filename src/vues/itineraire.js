/* ---------- l'itinéraire d'une carte de flotte (ENH-83) ----------
   D'où, vers où, quoi, quand : quatre lignes que toutes les cartes qui
   déplacent des vaisseaux d'une planète à l'autre dessinent de la même façon.
   Le rapatriement du plan, le transfert d'excédent, la mise à l'abri et le
   rééquilibrage avaient chacun la leur, et le joueur décodait la source dans
   une pastille, la destination dans le titre et la cargaison au milieu. */
import { esc, fmt, fmtLigne, planetRef, planetTag } from '../core/format.js';
import { dur, formatTime } from '../core/temps.js';
import { SHIP_COURT, planeteEn, volsSelonVitesse } from '../flotte/vaisseaux.js';

const NOMS = ['Métal', 'Cristal', 'Deutérium'];

/** « Cristal 1 725 693 · Deutérium 64 556 » : un seul format, les zéros omis. */
export function chargeTexte(res){
  return (res || []).map((x, j) => x > 0 ? `${NOMS[j]} ${fmtLigne(x)}` : '').filter(Boolean).join(' · ');
}
/** « 12 GT · 3 PT » */
export function vaisseauxTexte(ships){
  return Object.entries(ships || {}).filter(([, n]) => n > 0).map(([k, n]) => `${fmtLigne(n)} ${SHIP_COURT[k] || k}`).join(' · ');
}
/** Une planète du joueur en pastille, ses coordonnées à côté ; une cible hors empire, ses coordonnées seules. */
function bout(p, coords){
  const c = (p && p.coords) || coords || '';
  return `<span class="bout">${p ? planetTag(planetRef(p)) + ' ' : ''}<span class="mono">${esc(c)}</span></span>`;
}

/**
 * Le tableau repliable « Selon la vitesse » : vol, arrivée, retour et
 * deutérium à chaque réglage du jeu (ENH-240). La colonne Retour n'existe que
 * pour une mission qui revient.
 * @param {ReturnType<typeof volsSelonVitesse>} v
 * @param {number} [pct] la vitesse que la carte conseille, mise en avant
 * @returns {string}
 */
export function vitessesHtml(v, pct){
  if(!v || !v.length) return '';
  const ret = v[0].retour != null;
  const lignes = v.map(r=>`<tr${r.pct === pct ? ' class="choisie"' : ''}><td>${r.pct} %</td><td class="n">${dur(r.total)}</td><td>${formatTime(r.arrivee)}</td>${ret ? `<td>${formatTime(r.retour)}</td>` : ''}<td class="n">${fmt(r.fuel)}</td></tr>`).join('');
  return `<details class="vitesses"><summary>Selon la vitesse</summary>
        <div class="tbl-wrap"><table><thead><tr><th>Vitesse</th><th class="n">Vol</th><th>Arrivée</th>${ret ? '<th>Retour</th>' : ''}<th class="n">Deut.</th></tr></thead><tbody>${lignes}</tbody></table></div>
        <p class="note">La vitesse se règle dans le formulaire Flotte du jeu : le copilote ne la pose pas.</p>
      </details>`;
}

/**
 * Le bloc d'itinéraire d'une carte de flotte.
 * @param {{src:object, dest:string, ships?:object, res?:number[], dur?:number, end?:number, retour?:number, suite?:string, mission?:string, pct?:number}} r
 *   `dur` en secondes, `end` et `retour` en millisecondes ; `suite` annonce
 *   une seconde étape (le Transporter chargé après un Stationner à vide) ;
 *   `mission` se nomme quand le titre de la carte ne le fait pas ; `pct`, la
 *   vitesse conseillée, se met en avant dans le tableau des vitesses.
 * @returns {string}
 */
export function routeHtml(r){
  if(!r || !r.src || !r.dest) return '';
  const charge = chargeTexte(r.res), vx = vaisseauxTexte(r.ships);
  const temps = [r.mission || '', r.dur ? `Vol ${dur(r.dur)}` : '', r.end ? `arrivée ${formatTime(r.end)}` : '', r.retour ? `retour ${formatTime(r.retour)}` : ''].filter(Boolean).join(' · ');
  return `<div class="route"><div class="iti">${bout(r.src)}<span class="fleche" aria-label="vers">→</span>${bout(planeteEn(r.dest), r.dest)}</div>`
    + (charge || vx ? `<div class="cargo">${charge ? `<span>${esc(charge)}</span>` : ''}${vx ? `<span class="vx">${esc(vx)}</span>` : ''}</div>` : '')
    + (temps ? `<div class="temps">${esc(temps)}</div>` : '')
    + (r.suite ? `<div class="note">${esc(r.suite)}</div>` : '') + vitessesRoute(r) + `</div>`;
}
/* Le départ se déduit de l'arrivée et du vol que la carte annonce : un envoi
   du soir part à l'heure prévue, pas maintenant. Une mission qui revient se
   reconnaît à son retour annoncé. */
function vitessesRoute(r){
  const de = r.src && r.src.coords;
  if(!de || !vaisseauxTexte(r.ships)) return '';
  const depart = r.end && r.dur ? r.end - r.dur*1000 : Date.now();
  return vitessesHtml(volsSelonVitesse(de, r.dest, r.ships, {depart, retour:!!r.retour}), r.pct);
}
