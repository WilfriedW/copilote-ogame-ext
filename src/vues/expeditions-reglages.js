/* ---------- la configuration des expéditions ----------
   Ce qui règle et mesure les expéditions : le plafond (taille d'expédition),
   le facteur de fret calibré sur les retours, et les résultats. ENH-384 :
   Wilfried veut les trouver là où il lance ses expéditions, sous la liste
   d'Aujourd'hui › Expéditions, plutôt que dans Outils › Flotte où il fallait
   changer d'onglet pour régler ce que la carte d'à côté appliquait.

   Les volets se dessinent avec la vue (render) et pas à chaque refresh : leurs
   champs portent des écouteurs posés au rendu, et un champ réécrit sous la
   frappe perdrait la main. Seuls le plafond chiffré et les transporteurs par
   planète (ENH-562) suivent le relevé. */
import { EXPO_FRET, S } from '../core/etat.js';
import { nf, fmt, fmtLigne, esc, num, planetRef, planetTag } from '../core/format.js';
import { API, ecoSpeed } from '../core/serveur.js';
import { formatTime } from '../core/temps.js';
import {
  EXPO_LABELS, EXPO_STATS_N, EXPO_CALIB_MIN, EXPO_EVTS, top1Tier,
  expoFind, expoPts, expoFret, expoRes, expoCap, expoStats,
  expoFretPropose, expoBoost, EXPO_XP, EXPO_MARGE,
  expoEtat, expoPropose, kitsReserves, expoClassement, expoDerriere, expoFleet
} from '../flotte/expeditions.js';
import { shipStats, planeteEn, flotteAuSol, SHIP_PLURAL } from '../flotte/vaisseaux.js';
import { flotteLibre } from '../plan/palier.js';
import { bascule, gauge, infoBulle } from './commun.js';
import { foldVolet } from './navigation.js';

/* ENH-642 : les vaisseaux qu'une escorte peut porter. Les soutes (PT, GT)
   n'y sont pas : elles restent calculées par le copilote. */
export const ESCORTE_TYPES = ['pr','pf','lf','hf','cr','bs','bc','bb','ds','rp'];
/** Le volet « Escorte favorite » : un seul modèle pour l'empire, coupé par défaut. */
function escorteHtml(){
  const e = S.settings.expoEscorte || {}, ships = e.ships || {};
  const champs = ESCORTE_TYPES.map(k => `<label class="f"><span>${esc(SHIP_PLURAL[k] || k)}</span><input type="number" min="0" step="1" data-escorte="${k}" value="${Math.max(0, Math.floor(num(ships[k], 0)))}"></label>`).join('');
  return `<details class="card"${foldVolet('fl:escorte')}><summary data-fold="fl:escorte">Escorte favorite ${infoBulle('Ta propre escorte contre les pirates et les aliens. Activée, elle remplace la sonde, les éclaireurs, le gros vaisseau et le remplissage de combat du copilote ; les transporteurs restent calculés pour le fret visé. Une sonde et un éclaireur sont ajoutés si elle n\'en a pas. Ce qui manque au sol est signalé sur la carte, et rien n\'est retiré si elle dépasse le plafond de points. Elle compte aussi dans les kits gardés par planète et le ferrailleur.', 'Comment l\'escorte s\'applique')}</summary>
      <div class="bascules">${bascule('expoEscorteOn','data-escorte="actif"','Utiliser mon escorte', !!e.actif)}</div>
      <div class="grid bas">${champs}</div>
    </details>`;
}
/** La carte de calibrage, ou rien. */
function expoCalibHtml(){
  const p = expoFretPropose(S.expoLog, S.settings.expoFret);
  if(!p.montre) return '';
  return `<details class="card" data-ck="expo-calib"${foldVolet('fl:calib')}><summary data-fold="fl:calib">Facteur de fret calibré</summary>
    <p>Tes ${p.n} dernières expéditions à ressources suggèrent un facteur de <b>${fmt(p.prop)}</b> (réglage actuel : ${fmt(p.cur)}).</p>
    ${p.pleines ? `<p class="note">⚠ Plus de la moitié de ces soutes sont revenues pleines : ${fmt(p.prop)} est une <b>borne basse</b>, le vrai gain est peut-être plus haut.</p>` : ''}
    <p class="note">Médiane de (ressources ramenées ÷ points envoyés ÷ vitesse éco), sur les ${EXPO_STATS_N} dernières au plus. Rien ne change sans ton clic.</p>
    <span class="btns"><button class="btn sm primary" data-fretapply="${p.prop}">Appliquer</button><button class="btn sm" data-fretignore="${p.prop}">Ignorer</button></span>
  </details>`;
}
/** Le bloc « Expéditions : résultats ». */
function expoStatsHtml(){
  const st = expoStats(S.expoLog);
  if(!st.n) return `<details class="card"${foldVolet('fl:stats')}><summary data-fold="fl:stats">Expéditions : résultats</summary><p class="note">Aucun retour d'expédition lu pour l'instant. Le copilote les enregistre quand tu ouvres la vue d'ensemble ou les mouvements de flotte pendant le vol retour, et lit le type d'événement des rapports que tu ouvres dans ta messagerie.</p></details>`;
  const r = (S.settings.ratio || [3,2,1]).join(' / ');
  const rend = x => x == null ? '–' : `${fmt(x)}/h`;
  const evts = Object.entries(st.evts).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${esc(EXPO_EVTS[k]||k)} ${Math.round(100*v/st.n)} %`).join(' · ');
  const ligne = (nom, a) => `<tr><td>${nom}</td><td class="n">${a.n}</td><td class="n">${fmt(a.res[0])} / ${fmt(a.res[1])} / ${fmt(a.res[2])}</td><td class="n">${a.navires ? fmt(a.navires) : '0'}</td><td class="n">${rend(a.rendement)}</td></tr>`;
  const pl = Object.entries(st.parPlanete).map(([c,a]) => { const p = planeteEn(c); return ligne(p ? esc(planetRef(p)) : `<span class="mono">${esc(c)}</span>`, a); }).join('');
  const so = Object.entries(st.parSollicitation).sort((a,b)=>a[0]-b[0]).map(([k,a]) => ligne(+k >= 3 ? '3 ou plus' : +k === 0 ? 'aucune' : `${k}`, a)).join('');
  const tete = `<thead><tr><th></th><th class="n">Exp.</th><th class="n">M / C / D moyens</th><th class="n">Vaisseaux</th><th class="n">Rendement</th></tr></thead>`;
  const nomDe = c => { const p = planeteEn(c); return p ? esc(planetRef(p)) : `<span class="mono">${esc(c||'?')}</span>`; };
  const det = st.liste.map(e => `<tr><td class="mono">${formatTime(e.at)}</td><td>${nomDe(e.de)}</td><td>${e.evenement ? esc(EXPO_EVTS[e.evenement]||e.evenement) : '–'}${e.antimatiere ? ` <b>${nf.format(e.antimatiere)}</b>` : ''}</td><td class="n">${e.cargaison ? `${fmt(e.cargaison[0])} / ${fmt(e.cargaison[1])} / ${fmt(e.cargaison[2])}` : 'non lu'}</td><td class="n">${e.navires == null ? 'non lu' : e.navires ? fmt(e.navires) : '0'}</td><td class="n">${e.gain == null ? '–' : fmt(e.gain)}</td></tr>`).join('');
  return `<details class="card"${foldVolet('fl:stats')}><summary data-fold="fl:stats">Expéditions : résultats</summary>
    <p class="note">Sur <b>${st.n} expédition${st.n>1?'s':''}</b> au résultat connu (les ${EXPO_STATS_N} dernières au plus).</p>
    <div class="res">
      ${gauge('m','m','Métal moyen',fmt(st.res[0]))}${gauge('c','c','Cristal moyen',fmt(st.res[1]))}${gauge('d','d','Deut. moyen',fmt(st.res[2]))}
      ${gauge('e','e','Soute utilisée', st.soute == null ? '–' : `${Math.round(st.soute*100)} %`, st.nSoute ? `sur ${st.nSoute} envois connus` : 'envoi inconnu')}
    </div>
    <p>Événements : ${evts}</p>
    <p>Vaisseaux trouvés : <b>${st.trouves == null ? '–' : fmt(st.trouves)}</b> en moyenne · pertes : <b>${st.pertes == null ? '–' : fmt(st.pertes)}</b> en moyenne <span class="note">(coût de construction M+C+D, sur ${st.nSus} expédition${st.nSus>1?'s':''} à l'envoi connu)</span></p>
    ${st.nAntimatiere ? `<p>Antimatière ramenée : <b>${nf.format(st.antimatiere)}</b> en ${st.nAntimatiere} expédition${st.nAntimatiere>1?'s':''} <span class="note">(à part : ni dans le gain, ni dans le rendement)</span></p>` : ''}
    <p>Rendement : <b>${rend(st.rendement)}</b> en équivalent métal (ratio ${esc(r)}), ressources et vaisseaux trouvés moins carburant et pertes, par heure de mission.</p>
    <h3>Par planète de départ</h3><div class="tbl-wrap"><table>${tete}<tbody>${pl}</tbody></table></div>
    <h3>Selon les expéditions vers le même système dans les 24 h précédentes</h3><div class="tbl-wrap"><table>${tete}<tbody>${so}</tbody></table></div>
    <h3>Chaque expédition</h3><div class="tbl-wrap"><table><thead><tr><th>Retour</th><th>Départ</th><th>Événement</th><th class="n">M / C / D</th><th class="n">Vaisseaux</th><th class="n">Gain</th></tr></thead><tbody>${det}</tbody></table></div>
    ${st.liste.some(e => !e.cargaison) ? `<p class="note">« non lu » : aucune page du jeu n'a montré la soute après l'événement. Ouvre dans ta messagerie l'onglet Expéditions, ou les messages « Retour d'une flotte » de l'onglet Divers : le résultat s'inscrit ici.</p>` : ''}
    <p class="note"><b>Estimation.</b> Carburant et durée supposent un vol à 100 % de vitesse. Sans aller vu ni composition préparée, les vaisseaux trouvés et perdus restent inconnus. Le type d'événement vient du rapport quand tu l'as ouvert, sinon des mouvements. « Vaisseaux » : trouvés moins perdus, en équivalent métal ; « Gain » ajoute les ressources et retire le carburant.</p>
  </details>`;
}
/**
 * Les volets de configuration posés sous la liste des expéditions : taille
 * d'expédition, facteur de fret calibré (s'il y a lieu), résultats. Les clés
 * de repli `fl:*` sont celles d'avant ENH-384 : un volet que le joueur avait
 * ouvert dans Outils › Flotte arrive ouvert ici.
 * @returns {string}
 */
export function expoReglagesHtml(){
  return `<details class="card"${foldVolet('fl:expo')}><summary data-fold="fl:expo">Taille d'expédition ${infoBulle('<span id="expoNote"></span>', 'Comment le plafond se calcule')}</summary>
      <div class="grid bas">
        <label class="f"><span>Facteur de fret ${infoBulle(`Ressources ramenées par point de flotte. Le fret visé en découle : ${fmt(expoPts())} points × ce facteur × éco x${ecoSpeed()} = <b>${fmt(expoFret())}</b>. ${(p=>p.prop ? p.baisseBloquee ? `Tes ${p.n} dernières expéditions à ressources suggèrent ${fmt(p.prop)}, mais trop de soutes sont revenues pleines pour baisser : c'est la soute qui bridait le retour.` : `Tes ${p.n} dernières expéditions à ressources suggèrent ${fmt(p.prop)}${p.pleines ? ' (borne basse : soutes souvent pleines)' : ''}.` : `Calibré sur tes retours réels à partir de ${EXPO_CALIB_MIN} expéditions à ressources (${p.n} pour l'instant).`)(expoFretPropose(S.expoLog, S.settings.expoFret))}`)}</span><input id="expoFret" type="number" min="1" step="10" data-set="expoFret" value="${num(S.settings.expoFret, EXPO_FRET)}"></label>
        <label class="f"><span>GT en réserve ${infoBulle('Grands transporteurs gardés par planète, jamais pris par une expédition : ce sont ceux des convois et de la mise à l\'abri du soir.')}</span><input id="expoRes" type="number" min="0" data-set="expoRes" value="${expoRes(null)}"></label>
        <label class="f"><span>Exploration (h) ${infoBulle('Durée d\'exploration par défaut. Une heure rapporte le plus à l\'heure passée en l\'air. En mode nuit, le plan allonge de lui-même pour que la flotte rentre à ton retour.')}</span><input id="expoHold" type="number" min="1" max="24" data-set="expoHold" value="${Math.max(1, Math.round(num(S.settings.expoHold,1)))}"></label>
      </div>
      <div class="bascules">
        ${bascule('expoPf','data-expo="pf"','Éclaireur dans la flotte', S.expo.pf)}
        ${bascule('expoBoostOn','data-set="expoBoostOn"','Boosteur d\'expédition actif', S.settings.expoBoostOn)}
      </div>
      <div class="grid bas">
        <label class="f"><span>Boosteur (%) ${infoBulle('Bonus de ressources d\'expédition de ton objet de la boutique. Tant qu\'il est actif, le fret visé et la trouvaille maximale grossissent d\'autant, et les transporteurs ne sont plus bornés par le plafond de points : chaque expédition part avec assez de soute pour la plus grosse trouvaille, hors GT en réserve. Le combat reste sous le plafond.')}</span><input id="expoBoost" type="number" min="0" step="5" data-set="expoBoost" value="${num(S.settings.expoBoost, 40)}"></label>
        <label class="f"><span>Jusqu'au ${infoBulle('Dernier jour du boosteur, inclus. Le lendemain, le plan revient seul aux expéditions normales, même si la case reste cochée.')}</span><input id="expoBoostFin" type="date" data-set="expoBoostFin" value="${esc(S.settings.expoBoostFin || '')}"></label>
      </div>
      <div class="res" id="expoOut"></div>
    </details>
    ${escorteHtml()}
    <details class="card"${foldVolet('fl:transp')}><summary data-fold="fl:transp">Transporteurs : expéditions et convois ${infoBulle('Seules les planètes d\'où partent les prochaines expéditions gardent un kit d\'expédition. Partout ailleurs, les transporteurs servent les convois de tes cibles, hors « GT en réserve ». L\'ordre des départs suit un score : éclaireur à bord, plafond de points atteint, soute au fret visé, proximité de la position 16, système déjà visé dans les 24 h, deutérium du vol en caisse.', 'Comment les transporteurs se partagent')}</summary><div id="expoTransp"></div></details>
    ${expoCalibHtml()}
    ${expoStatsHtml()}`;
}
/**
 * ENH-562, demande de Wilfried (2026-12-13) : ce que chaque planète garde
 * pour l'expédition, sa réserve, et ce qui reste aux convois de ses cibles,
 * avec l'ordre des prochains départs et pourquoi. Sans ce volet, il ne voyait
 * pas pourquoi aucun convoi ne partait, ni pourquoi telle planète partait en
 * expédition plutôt qu'une autre.
 * @param {number} now
 * @param {object} e l'état des emplacements (`expoEtat`)
 * @returns {string}
 */
export function transporteursHtml(now, e){
  const props = e.libres > 0 ? expoPropose(now, e.libres) : [], kits = kitsReserves(now);
  const rangs = new Map();
  props.forEach((x, i) => { const r = rangs.get(x.p.id) || []; r.push(i + 1); rangs.set(x.p.id, r); });
  const classes = props.length ? expoClassement(now) : [];
  const ord = n => n === 1 ? '1er' : `${n}e`;
  const gp = o => `${fmtLigne((o && o.lc) || 0)} GT, ${fmtLigne((o && o.sc) || 0)} PT`;
  const lignes = S.planets.map(p => {
    const sol = flotteAuSol(p), kit = kits.get(p.id), libre = flotteLibre(p, kit || null), r = rangs.get(p.id);
    let exp;
    if(r){
      const x = props[r[0] - 1];
      exp = `<b>${r.map(ord).join(' et ')} départ</b> · kit ${esc(gp(kit))}${x.pourquoi.length ? `<br><span class="note">${esc(x.pourquoi.join(' · '))}</span>` : ''}`;
    } else if(!props.length){
      exp = `<span class="note">${e.libres ? 'aucune expédition à composer' : 'emplacements d\'expédition pris'}</span>`;
    } else {
      const c = classes.find(x => x.p === p);
      /* Le classement ne garde que les planètes qui tiennent le plafond de
         points et le deutérium du vol, quand il y en a : les autres passent
         derrière pour l'une de ces deux raisons. */
      const raison = c ? expoDerriere(c, props[0]) : expoFleet(sol, p) ? 'plafond de points non atteint ou deut trop juste' : '';
      exp = `<span class="note">${raison ? `derrière : ${esc(raison)}` : 'rien pour composer une expédition'}</span>`;
    }
    return `<tr><td>${planetTag(planetRef(p))}</td><td class="n">${esc(gp(sol))}</td><td>${exp}</td><td class="n">${fmtLigne(Math.min(sol.lc || 0, expoRes(p)))} GT</td><td class="n"><b>${esc(gp(libre))}</b></td></tr>`;
  }).join('');
  const tete = props.length ? `Prochain${props.length > 1 ? 's départs' : ' départ'} : ${props.map(x => planetTag(planetRef(x.p))).join(', puis ')}.`
    : e.libres ? 'Aucune planète ne peut composer une expédition : tous les transporteurs servent les convois, hors réserve.'
    : 'Emplacements d\'expédition pris : aucun kit n\'est gardé, tous les transporteurs servent les convois, hors réserve.';
  return `<p class="note">${tete}</p><div class="tbl-wrap mt-2"><table class="tech transporteurs"><thead><tr><th>Planète</th><th class="n">Au sol</th><th>Expédition</th><th class="n">Réserve</th><th class="n">Pour les convois</th></tr></thead><tbody>${lignes}</tbody></table></div>`;
}
/** Remplit le volet des transporteurs, s'il est affiché : il suit le relevé, comme le plafond. */
export function expoTransporteursRefresh(){
  const el = document.getElementById('expoTransp');
  if(!el) return;
  const now = Date.now();
  el.innerHTML = S.tech.astro ? transporteursHtml(now, expoEtat(now)) : '<p class="note">Aucune expédition avant <b>Astrophysique 1</b> : tous les transporteurs servent les convois, hors réserve.</p>';
}
/** Chiffre le plafond d'expédition dans le volet Taille d'expédition, s'il est affiché. */
export function expoPlafondRefresh(){
  const out = document.getElementById('expoOut'), note = document.getElementById('expoNote');
  if(!out || !note) return;
  const cap = expoFind(S.expo.pf);
  const lc=shipStats('lc'), sc=shipStats('sc'), pf=shipStats('pf');
  /* Les grands transporteurs que le plan enverra vraiment : la soute visée
     (facteur de fret, bornée par la trouvaille maximale), puis le plafond de
     points hors boosteur. Afficher la seule trouvaille maximale laissait
     croire qu'un facteur plus grand ferait partir plus de transporteurs. */
  const paquet = expoBoost() > 1;
  const need = Math.max(0, Math.min(expoFret(), cap) - (S.expo.pf?pf.cargoEff:0));
  const parSoute = Math.ceil(need/lc.cargoEff);
  const parPoints = Math.max(0, Math.floor((expoPts()*EXPO_MARGE - (S.expo.pf?EXPO_XP.pf:0) - EXPO_XP.pr - EXPO_XP.rp)/EXPO_XP.lc));
  const nGt = paquet ? parSoute : Math.min(parSoute, parPoints);
  const nExp = expoCap();
  out.innerHTML =
    gauge('m','m','Métal max',fmt(cap)) + gauge('c','c','Cristal max',fmt(cap*2/3)) + gauge('d','d','Deut. max',fmt(cap/3)) +
    gauge('e','e','Grands transp.',nf.format(nGt),
      paquet ? `boosteur +${fmt(Math.round((expoBoost()-1)*100))} %, sans plafond de points`
      : nGt < parSoute ? `plafond de points (${nf.format(parSoute)} pour le fret)` : `ou ${nf.format(Math.ceil(need/sc.cargoEff))} petits`);
  note.innerHTML = `<b>Estimation.</b> Les seuils publiés datent d'avant la version 7 du jeu ; le plafond ci-dessus est une borne haute, pas une promesse. Une expédition ne rapporte jamais plus que la soute envoyée. Plafond calé sur les points du n°1 (${EXPO_LABELS[top1Tier()]}${API && API.scores ? ', lus dans le classement public' : ', réglage manuel'}). Expéditions simultanées : <b>${nExp}</b>${S.tech.astro?'':' (il faut Astrophysique 1)'}. Les bonus Éclaireur (×2) et Explorateur (×1,5) viennent de sources communautaires.`;
}
