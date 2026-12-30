/* ---------- les missions du jour ----------
   Les missions proposées au joueur (`dailyMissions`) et ce qui les marque
   faites ou refusées (`missionKey`, `missionDone`, `noLabel`), avec les
   options d'énergie qu'elles proposent (`energyOptions`).

   Module du plan du jour (issue #49). Le rendu (`noListe`, `noBtn`,
   `expoHtml`…) reste dans app.js jusqu'à l'étape des vues. Ce module
   emprunte encore à app.js ce qu'il affiche et lit : ce cycle-là est toléré
   tant qu'app.js existe, et rien n'y est lu au chargement. */
import { colSentNow, maxPlanets, coloTarget, coloPaybackTxt, colonyCandidates } from '../colonisation/colonisation.js';
import { nomsProposes, planeteSansNom } from '../colonisation/noms.js';
import { S } from '../core/etat.js';
import { coutTexte, fmt, esc, planetRef } from '../core/format.js';
import { B, T, levelCost, rangeCost, SAT_COST } from '../core/formules.js';
import { planetById } from '../core/planetes.js';
import { IS_EXT, API } from '../core/serveur.js';
import { dur, formatTime } from '../core/temps.js';
import { DEF, defMixList } from '../defense/defense.js';
import { MISSILES } from '../defense/missiles.js';
import { production, mse, stockNow, waitFor, combustionFusion, boostPct, foreusesFin } from '../economie/production.js';
import { labPlanet, reqOk } from '../economie/centre.js';
import { flotteCible, reequilibreCartes, soutesDuSoir, flotteAjout, retourTrouvesCartes, ferrailleCartes, avantFenetreReeq, reeqAvantAbriH } from '../flotte/cible.js';
import { expoFleet, expoCap, astroForExpo, expoWanted, expoInFlight } from '../flotte/expeditions.js';
import {
  SHIPS, parseC, shipStats, flight, shipList, planeteEn, fleetSlots,
  flotteEnVol, flotteAuSol
} from '../flotte/vaisseaux.js';
import { lfNom, LIFEFORMS, speciesOfPlanet } from '../formes-de-vie/cases.js';
import { decouverteSystemes, decouverteReglages, decouvertePayeur } from '../formes-de-vie/decouverte.js';
import { orionCartes, orionRefusSain } from '../flotte/orion.js';
import { lfMode } from './place-formes-de-vie.js';
import {
  lfAOuvrirCase, lfCandidates, foundLifeforms, lfPourPos, lfRaisonPos,
  lfConseilPlanete, lfCost
} from '../formes-de-vie/formes-de-vie.js';
import { priosSansCentre, priosLf } from './priorites.js';
import { commandeUrl, goUrl } from '../jeu/liens.js';
import { REGLES } from '../regles/fichier.js';
import { debordeTexte, horizonPlein } from '../economie/debordements.js';
import { constatsDe, regleParam, convoiSeuils } from '../regles/moteur.js';
import { raidPlan } from '../pillage/pillage.js';
import { astroForPlanet, nextResearch, satsOk, cardKey, simulateDay, fileBatimentsTourne, refused, chantierBloqueLu, seuilPonctuel } from './journee.js';
import { remplacementSats, satsReglages, satsTiennent } from './satellites.js';
import { echangeMarchand, echangePourCible, marchandReglages } from './goulot.js';
import { mineurReglages } from '../flotte/surplus.js';
import { SHIP_COST, shipReqOk, shipTime } from '../flotte/coques.js';
import { calendrier } from '../flotte/file-chantier.js';
import { moonDf } from '../flotte/lune.js';
import { quaiAGarer, retourVu, stockARapatrier } from '../lunes/quai.js';
import { luneAbrite, luneAVider } from '../lunes/vider.js';
import { luneNomDe } from '../lunes/lunes.js';
import { poseHeure, heureTxt, isNight, nightLen, absenceJour, wakeTime, nuitCoupee, nuitCle } from './nuit.js';
import { poidsCat, catMission, catActe } from './profil.js';
import {
  pickCargo, FS_MISSION, FS_MISSION_N, partAbri, fleetsavePlan,
  cargoGaps, secu, prochaineHeure, seuilAbri, ralentisseursManquants, attaquesEntrantes
} from '../securite/securite.js';
import { save } from '../synchro/synchro.js';
import { occupied } from '../univers/univers.js';
/**
 * Les sources d'énergie posables sur cette planète, chiffrées, de la moins
 * chère à la plus chère par point d'énergie.
 *
 * Le gain se lit sur `production` plutôt que sur la formule : les bonus de
 * classe et d'officier, l'écart calé sur le panneau du jeu (`eAdj`) et le
 * forfait de forme de vie s'appliquent à la production d'énergie entière, et un
 * gain calculé à part les aurait tous oubliés.
 *
 * `pas` et `pasLabel` sont le premier geste de l'option, celui que le bouton
 * Ouvrir mène à lancer : le niveau suivant d'une centrale, le lot entier de
 * satellites. C'est lui qui se paie ou non sur le stock du moment.
 *
 * `prete` dit si l'option est proposable — la fusion demande ses prérequis, les
 * satellites un chantier spatial et l'accord du joueur. Une option écartée
 * reste dans la liste avec sa raison : c'est elle qui permet de dire « les
 * satellites auraient coûté moins cher » sans pour autant les proposer.
 * @param {object} p planète de S.planets
 * @returns {{kind:string, label:string, cost:number[], gain:number,
 *   perPoint:number, note:string, prete:boolean, pourquoiPas:string,
 *   pas:number[], pasLabel:string, n:number, k?:string, lvl?:number}[]}
 *   `n` : les niveaux à monter, ou les satellites du lot ; `k` et `lvl` : la
 *   centrale et le niveau visé.
 */
export function energyOptions(p){
  const base = production(p), manque = Math.max(0, base.eCons - base.eProd), out = [];
  const add = o => { if(o.gain > 0) out.push(Object.assign({note:'', prete:true, pourquoiPas:'', perPoint: mse(...o.cost)/o.gain}, o)); };
  /* Chaque option est dimensionnée sur ce qui manque. Comparer « un niveau de
     centrale » à « huit satellites » ne dirait rien : la moins chère au point
     serait toujours celle qui monte le moins — un niveau de fusion qui rend
     trente d'énergie quand il en manque deux cent cinquante. Sans manque, un
     pas de un, qui est la question que pose alors le joueur : « et si j'en
     montais une ? »  Même borne que `rankUpgrades`. */
  const palier = (k, def) => {
    const de = p.b[k] || 0;
    for(let n = 1; n <= 15; n++){
      const gain = production(p, {[k]: de + n}).eProd - base.eProd;
      if(gain >= manque || n === 15) return {lvl: de + n, n, gain, cost: rangeCost(def, de, de + n), pas: levelCost(def, de + 1), pasLvl: de + 1};
    }
  };
  const sol = palier('solar', B.solar);
  add({kind:'solar', label:`Centrale solaire ${sol.lvl}`, cost:sol.cost, gain:sol.gain, k:'solar', lvl:sol.lvl, n:sol.n,
       pas:sol.pas, pasLabel:`Centrale solaire ${sol.pasLvl}`,
       note: sol.n > 1 ? `${sol.n} niveaux à monter` : ''});
  /* La fusion brûle du deutérium tous les jours : le dire fait partie du prix,
     et `production` le retranche déjà de la production de la planète. */
  const fus = palier('fusion', B.fusion), fusMiss = reqOk(B.fusion.req, p);
  /* La seule combustion, pas l'écart de production : les mines remises à
     plein rendement font plus de deutérium que la centrale n'en brûle, et
     l'écart disait « brûle -4 266 ». */
  const brule = combustionFusion(fus.lvl) - combustionFusion(p.b.fusion || 0);
  add({kind:'fusion', label:`Centrale de fusion ${fus.lvl}`, cost:fus.cost, gain:fus.gain, k:'fusion', lvl:fus.lvl, n:fus.n,
       pas:fus.pas, pasLabel:`Centrale de fusion ${fus.pasLvl}`,
       note:[fus.n > 1 ? `${fus.n} niveaux à monter` : '', `brûle ${fmt(brule)} de deutérium par heure`].filter(Boolean).join(', '),
       prete: !fusMiss.length, pourquoiPas: fusMiss.length ? `il manque ${fusMiss.join(', ')}` : ''});
  /* Un satellite de plus se simule sur une copie : `production` lit `p.sats`,
     pas les surcharges de niveaux. */
  const avec = n => production(Object.assign({}, p, {sats:(p.sats||0)+n})).eProd - base.eProd;
  const un = avec(1);
  if(un > 0){
    const n = Math.max(1, Math.ceil(manque / un));
    const lot = `${n} satellite${n>1?'s':''} solaire${n>1?'s':''}`;
    add({kind:'sats', label:lot, n, cost:SAT_COST.map(x=>x*n), pas:SAT_COST.map(x=>x*n), pasLabel:lot,
         gain: avec(n), note:`${un} d'énergie par satellite à ${p.tmax} °C`,
         prete: satsOk(p) && p.b.shipyard >= 1,
         pourquoiPas: !satsOk(p) ? 'tu ne les autorises pas (Réglages › Énergie)' : 'il manque Chantier spatial 1'});
  }
  return out.sort((a,b)=>a.perPoint-b.perPoint);
}
/** Une option d'énergie en clair : son prix, et ce qu'elle rapporte. */
export function energyLine(o){
  return `${o.label} (${coutTexte(o.cost)}, +${Math.round(o.gain)} d'énergie${o.note ? `, ${o.note}` : ''})`;
}

/**
 * Les satellites refusés dont la planète se passe : ses centrales couvrent la
 * consommation sans eux, marge comprise. ENH-755, choix de Wilfried : une carte
 * demande un seul geste, et celui-ci ne vient qu'une fois la centrale
 * construite. Trois cas le retiennent, où vendre se retournerait contre le
 * joueur : une mine en chantier aura besoin de leur énergie, le plan vise un
 * seuil ponctuel qui en demande (il les ferait reconstruire), ou d'autres
 * sortent du chantier.
 */
function satsSuperflus(p, now){
  if(!(p.sats > 0) || satsOk(p)) return false;
  const files = (S.timers || []).filter(t => t && !t.done && t.end > now && t.pid === p.id);
  if(files.some(t => t.kind === 'x' && t.k === 'sats') || seuilPonctuel(p)) return false;
  /* Les centrales en chantier ne comptent pas d'avance : elles seules
     pourraient faire dire « superflus » trop tôt. */
  const b = Object.assign({}, p.b);
  for(const t of files) if(t.kind === 'b' && t.k !== 'solar' && t.k !== 'fusion' && t.lvl > (b[t.k] || 0)) b[t.k] = t.lvl;
  return !remplacementSats(Object.assign({}, p, {b}));
}
/**
 * ENH-245, 3e étape : des satellites refusés que les centrales ont rendus
 * superflus se vendent au ferrailleur. ENH-755 : sans attendre qu'un chantier
 * en ait besoin, puisqu'un raid les emporterait pour rien ; quand la vente en
 * avance un, la carte le dit. La vente reste un clic du joueur dans le jeu.
 * @param {object} [plan] le plan du jour déjà calculé ; recalculé au besoin
 * @param {number} [now]
 */
export function satsMargeCartes(plan, now = Date.now()){
  const taux = mineurReglages().tauxFerrailleur;
  const cand = S.planets.filter(p => satsSuperflus(p, now));
  if(!cand.length) return [];
  const waits = (((plan || simulateDay()).sessions || [])[0] || {}).waits || [];
  /* L'attente d'un manque se compte à la production de la planète, la plus
     longue des trois ressources : c'est elle qui fixe le départ. */
  const heures = (miss, r) => Math.max(0, ...miss.map((x, j) => x > 0 ? (r[j] > 0 ? x / r[j] : Infinity) : 0));
  return cand.map(p => {
    const n = p.sats, i = S.planets.indexOf(p), pr = production(p), r = [pr.m, pr.c, pr.d];
    const rendu = SAT_COST.map(x => Math.floor(x * taux * n)), st = p.stock ? stockNow(p) : [0, 0, 0];
    // Le jeu refuse un lot qui déborde des hangars, sans dire de combien.
    const plein = rendu.some((x, j) => x > 0 && st[j] + x > pr.cap[j]);
    const energie = Math.round(pr.eProd - production(Object.assign({}, p, {sats:0})).eProd);
    const debris = Math.floor(SAT_COST[1] * n * moonDf() / 100);
    let best = null;
    for(const w of waits){
      if(w.p !== i || !Array.isArray(w.miss)) continue;
      const avant = heures(w.miss, r), apres = heures(w.miss.map((x, j) => x - rendu[j]), r);
      const gain = avant === Infinity ? (apres === Infinity ? 0 : Infinity) : avant - apres;
      if(gain > 0 && (!best || gain > best.gain)) best = {w, gain};
    }
    // Sous la minute, `dur` n'a rien à montrer.
    const avance = !best || best.gain * 60 < 1 ? '' : best.gain === Infinity ? `, et ${best.w.what} devient possible`
      : `, et ${best.w.what} part ${dur(best.gain * 3600)} plus tôt`;
    const s = n > 1 ? 's' : '', g = goUrl('trader', i);
    return Object.assign({id:'sats-ferraille:' + p.id, q:'Énergie · ' + planetRef(p), every:24, sev:'info', p:i, vend:{sat:n},
      what:`Vendre ${fmt(n)} satellite${s} solaire${s} au ferrailleur`,
      why:`Tes centrales couvrent la consommation sans eux. Le ferrailleur rend environ ${coutTexte(rendu)} (${Math.round(taux * 100)} %)${avance}. Au premier raid, ils partent en débris : ${fmt(debris)} de cristal pour qui te pille.`,
      how:[`Marchand › Ferrailleur, depuis ${p.name} : vends ${n > 1 ? `les ${fmt(n)} satellites solaires` : 'le satellite solaire'}. La vente reste ton clic.`,
        `Ils apportaient ${fmt(energie)} d'énergie que le plan ne comptait plus.`,
        plein ? 'Tes hangars n\'ont pas la place de tout reprendre : vends en plusieurs fois, ou dépense d\'abord.' : null].filter(Boolean)}, g ? {url:g + '&action=scrap'} : {});
  });
}

/**
 * ISS-672 : le boosteur d'énergie s'arrête, les foreuses construites pour lui
 * consomment toujours et freineraient toutes les mines de la planète. Baisser
 * leur réglage ne coûte rien. La carte sort dans les dernières heures
 * (`foreuses.finBoosteurH` de rules.json) et reste après la fin, jusqu'à ce que
 * l'énergie relue tienne.
 * @param {number} now
 */
export function finBoosteurCartes(now){
  const v = +(REGLES.foreuses || {}).finBoosteurH, avantH = v > 0 ? v : 12, out = [];
  S.planets.forEach((p, i) => {
    const f = foreusesFin(p), actif = boostPct(p, now) > 0;
    if(!f || (actif && p.boostE.fin - now > avantH * 36e5)) return;
    out.push({id:'boosteur-fin:' + p.id, q:'Énergie · ' + planetRef(p), every:1, sev:actif ? 'info' : 'warn', p:i, url:goUrl('resourcesettings', i),
      what:`Baisser les foreuses à ${f.pct} %`,
      why:actif
        ? `Ton boosteur d'énergie s'arrête ${formatTime(p.boostE.fin)}. Sans lui, il manquerait ${fmt(f.manque)} d'énergie et toutes tes mines ralentiraient. Baisse-les à ce moment-là, ou juste avant si tu n'es pas là.`
        : `Ton boosteur d'énergie est fini : il manque ${fmt(f.manque)} d'énergie et toutes tes mines ralentissent.`,
      how:[`Ressources › Paramétrage de la production, sur ${p.name} : règle la ligne Foreuse à ${f.pct} %, puis recalcule.`,
        'Les foreuses restent là : remonte-les à 100 % au prochain boosteur.']});
  });
  return out;
}

/**
 * ENH-352 : la centrale qui remplacerait des satellites refusés, quand
 * l'énergie tient encore avec eux. Choix de Wilfried : ce n'est plus la
 * priorité, le plan ne la pose plus ; elle se propose à deux moments
 * seulement. Le soir, dans les `soirH` heures avant le coucher, parce que la
 * nuit est le moment où un raid les emporte. Et quand la planète a une
 * ressource au plafond ou bientôt pleine que le niveau suivant dépense, et
 * qu'elle le paie sur place : c'est alors une dépense, pas une épargne prise
 * à un chantier plus utile.
 * ENH-755 : la carte demande de construire, rien d'autre. Se défaire des
 * satellites est une autre carte (`satsMargeCartes`), une fois qu'ils ne
 * servent plus.
 * @param {number} now
 */
export function satsRemplaceCartes(now){
  const out = [], NOMS_RES = ['métal', 'cristal', 'deutérium'];
  const a = +S.day.nightStart, nd = poseHeure(new Date(now), a);
  if(nd.getTime() <= now) nd.setDate(nd.getDate()+1);
  const soir = a !== +S.day.nightEnd && !isNight(now) && nd.getTime() - now <= satsReglages().soirH * 3600e3;
  const plafond = regleParam('RES_STORAGE_FULL', 'seuil', .98);
  S.planets.forEach((p, i) => {
    /* File des bâtiments prise : le jeu refuse la centrale, la carte attend (ISS-500). */
    if(!(p && p.sats > 0 && p.stock) || satsOk(p) || !satsTiennent(p) || fileBatimentsTourne(p, now)) return;
    const rs = remplacementSats(p);
    if(!rs) return;
    const pas = levelCost(B[rs.k], rs.lvl), st = stockNow(p), pr = production(p), rates = [pr.m, pr.c, pr.d];
    /* ISS-583 : le soir seul faisait sortir une centrale que la planète ne
       paie pas (« Payable dans 17h35 ») : un conseil qu'on ne peut pas suivre.
       Et le stock gardé pour une cible de la planète (sa livraison comprise)
       n'est pas à dépenser ici, comme pour le plafond de stock (ISS-577). */
    const garde = gardePourCibles(p);
    if(!pas.every((x, j) => x <= st[j] - garde[j])) return;
    /* En trop : au plafond, ou plein avant le délai où un hangar sortirait —
       la même mesure que Ressources en trop. */
    const trop = [0, 1, 2].find(j => pas[j] > 0 && (st[j] >= pr.cap[j] * plafond
      || (rates[j] > 0 && (pr.cap[j] * plafond - st[j]) / rates[j] * 3600 < horizonPlein(p, j))));
    const enTrop = trop != null;
    if(!soir && !enTrop) return;
    const nom = B[rs.k].n, e = Math.round(pr.eProd - pr.eCons);
    const debris = Math.floor(SAT_COST[1] * p.sats * moonDf() / 100);
    const brule = rs.k === 'fusion' ? ` Elle brûle ${fmt(combustionFusion(rs.vise) - combustionFusion(p.b.fusion || 0))} de deutérium par heure de plus.` : '';
    const raison = enTrop ? `Tu as du ${NOMS_RES[trop]} en trop ici : la dépense le fait redescendre.`
      : `La nuit approche : un raid emporterait les ${fmt(p.sats)} satellites, soit ${fmt(debris)} de cristal en débris.`;
    out.push({id:'sats-remplace:' + p.id, q:'Énergie · ' + planetRef(p), every:12, sev:'info', p:i,
      url:commandeUrl({kind:'b', k:rs.k, lvl:rs.lvl, p:i}),
      what:`Construire ${nom} ${rs.lvl}`,
      why:`${raison} Ton énergie tient avec eux (+${fmt(e)}) ; sans eux, il manquerait ${fmt(rs.manque)}. ${nom} ${rs.vise} ${rs.couvre ? 'les couvre' : 'en comble ' + fmt(rs.gain)}.${brule} Le niveau suivant se paie ici.`,
      how:[`${nom} ${rs.lvl}${rs.n > 1 ? `, puis jusqu'au niveau ${rs.vise}` : ''}.`,
        'Le plan ne la pose pas tant que ton énergie tient avec les satellites : rien ne presse.']});
  });
  return out;
}

/**
 * ISS-728 : la soute de tout l'empire ne suffit pas au stock du soir. Aucun
 * déplacement ne le règle, et le tableau le chiffrait sans que rien ne le
 * propose. Le vaisseau se construit là où il manque : il n'a pas à voler.
 * Même fenêtre que Rééquilibrer : en journée, le stock se dépense encore et le
 * manque fond. Le lot sort du chantier avant la mise à l'abri, et se paie sans
 * toucher au stock gardé pour une cible.
 * @param {number} now
 * @param {object} r la flotte cible du moment (flotteCible)
 * @param {object} [plan] le plan du jour : ce qu'il lance déjà ne se double pas
 */
export function creeSouteCartes(now, r, plan){
  const u = shipStats('lc').cargoEff, min = convoiSeuils().min;
  if(r.fen.dedans || avantFenetreReeq(now, r) || nuitCoupee(now) || attaquesEntrantes(now).length) return [];
  if(!(u > 0) || r.manqueGT * u < min || poidsCat(catActe({kind:'shipbuild', ships:{lc:1}})) === 0) return [];
  const out = [], lance = (((plan && plan.sessions) || [])[0] || {}).acts || [];
  let reste = r.manqueGT;
  const trou = p => { const s = r.par[p.id].soute; return s.besoin - s.actuelle; };
  for(const p of S.planets.filter(p => trou(p) > 0).sort((a, b) => trou(b) - trou(a))){
    const i = S.planets.indexOf(p);
    if(!shipReqOk('lc', p) || chantierBloqueLu(p, now) || calendrier(p, p.fileChantier).lots.some(l => l.fin > now)) continue;
    if(lance.some(a => a.p === i && ['shipbuild', 'def', 'sats'].includes(a.kind))) continue;
    const st = stockNow(p), garde = gardePourCibles(p);
    const n = Math.floor(Math.min(reste, Math.ceil(trou(p) / u), (r.fen.rappel - now) / 1000 / shipTime('lc', 1, p),
      ...SHIP_COST.lc.map((x, j) => x > 0 ? (st[j] - garde[j]) / x : Infinity)));
    if(!(n * u >= min)) continue;
    reste -= n;
    const ships = {lc:n}, cout = SHIP_COST.lc.map(x => x * n);
    out.push({id:'creer-gt:' + p.id, q:'Flotte · ' + planetRef(p), every:12, sev:'info', p:i,
      url:commandeUrl({kind:'shipbuild', ships, p:i}),
      what:`Construire ${shipList(ships)}`,
      why:`Ce soir, il manque ${fmt(r.manqueGT)} grands transporteurs à l'empire pour emporter tout le stock : en déplacer ne suffit pas. Coût : ${coutTexte(cout)}.`,
      how:[`Chantier spatial de ${esc(p.name)} : ${dur(shipTime('lc', n, p))} de construction, fini avant ${formatTime(r.fen.rappel)}.`,
        'Dépenser le stock avant la nuit marche aussi : ce qui est dépensé n\'est plus à emporter.']});
    if(reste <= 0) break;
  }
  return out;
}

/* Le prochain niveau de chaque cible de bâtiment ou de forme de vie posée sur
   la planète : ce que son stock garde avant toute autre dépense. Une case de
   forme de vie sans prix connu ne retient rien plutôt que tout. */
function gardePourCibles(p){
  const g = [0, 0, 0], compte = c => c && c.forEach((x, j) => { if(j < 3) g[j] += +x || 0; });
  for(const e of priosSansCentre()) if(e.kind === 'b' && e.pid === p.id) compte(levelCost(B[e.k], (p.b[e.k] || 0) + 1));
  for(const e of priosLf()) if(e.pid === p.id){
    const v = (p.lf || {})[e.k];
    compte((lfCost(v, ((v && v.lvl) || 0) + 1) || {}).cost);
  }
  return g;
}

/* ENH-678 : une information se lit là où elle sert. Les emplacements pleins se
   disent sur l'envoi bloqué et sur la page Expédition : ils n'ont pas de carte. */
const MISSION_PAGE = {expomax:'expedition', expocargo:'expedition', 'expo-trouves':'expedition', colomax:'colonie', fleetslots:''};
/**
 * La page où se lit une mission d'information.
 * @param {{id:string}} m
 * @returns {string} 'plan', 'expedition', 'colonie', ou '' : nulle part
 */
export function missionPage(m){ return MISSION_PAGE[String(m.id).split(':')[0]] ?? 'plan'; }
/** Context-aware to-do items that sit outside the build and research queues. */
export function dailyMissions(plan){
  const now = Date.now(), out = [], h = new Date(now).getHours();
  const target = coloTarget(), lfCible = c => LIFEFORMS[lfPourPos((parseC(c)||[])[2]||0)].n;
  const colMove = (S.moves||[]).find(m=>m.mission===7 && !m.ret && m.arrival*1000>now);
  const nomVol = colMove ? nomsProposes(colMove.dest||target, 1)[0] : '';
  if(colMove) out.push({id:'colo-fly', info:true, q:'Colonie', every:24, sev:'info', what:`Colonisation en route vers ${colMove.dest||coloTarget()}`, why:`Arrivée vers ${formatTime(colMove.arrival*1000)}. Prépare la forme de vie ${lfCible(colMove.dest||target)}.${nomVol ? ` Nom proposé : ${nomVol}.` : ''}`, how:['Le kit chargé dans ce vol se dépose à l\'arrivée, et les transporteurs rentrent à vide. S\'il n\'est pas parti, garde des transporteurs libres pour le livrer.', 'À l\'arrivée, relève le nombre de cases et saisis-le dans Outils › Colonie.']});
  if(!colMove && S.colo.sentAt && now - S.colo.sentAt < 12*3600e3 && !S.colo.fields){
    out.push({id:'colo-eval', q:'Colonie', every:24, sev:'warn', what:'Évaluer ta nouvelle colonie', why:'Dès son arrivée, vérifie sa taille avant d\'y construire quoi que ce soit.',
      how:['Vue d\'ensemble de la colonie : relève le nombre de cases.', 'Outils › Colonie › Après l\'arrivée : saisis-le pour savoir si tu la gardes. Si tu l\'abandonnes, rapatrie d\'abord le kit : il serait perdu avec elle.', `Choisis la forme de vie ${lfCible(target)} — ${lfRaisonPos((parseC(target)||[])[2]||0)}. Si le kit n'est pas parti avec le vaisseau, envoie-le (mission Transporter).`]});
  }
  /* ENH-726 : une planète que le jeu a nommée attend le nom du joueur. Elle est
     lue dans le jeu (`gid`), sinon il n'y a rien à renommer. */
  S.planets.forEach((p, i) => {
    if(p.gid == null || !planeteSansNom(p)) return;
    const [nom, ...autres] = nomsProposes(p.coords);
    if(!nom) return;
    out.push({id:'colo-nom:'+p.id, q:'Colonie', every:24, sev:'info', p:i, url:goUrl('overview', i), copie:[nom, ...autres],
      what:`Nommer ta colonie [${p.coords}] : ${nom}`, bref:autres.length ? `Ou ${autres.join(', ')}` : '',
      why:'Nom choisi pour suivre ceux de tes autres planètes.',
      how:['Copie le nom, puis renomme la planète depuis sa Vue d\'ensemble.']});
  });
  const fs = fleetSlots();
  if(fs && fs[0]>=fs[1]) out.push({id:'fleetslots', info:true, q:'Flotte', every:3, sev:'warn', what:`Emplacements de flotte pleins (${fs[0]}/${fs[1]})`, why:'Chaque mission en vol (découvertes comprises) prend un emplacement. Aucune expédition possible avant un retour.', how:['Attends le premier retour (Mouvements de flotte).', 'Garde 1 emplacement libre pour les expéditions : envoie un peu moins de découvertes à la fois.', `Technologie Ordinateur ${S.tech.computer+1} ajoute un emplacement.`]});
  const nExp = expoCap(), veut = expoWanted();
  /* D'où vient le plafond, en clair : lu sur la page de flotte, ou déduit
     d'Astrophysique faute de l'avoir lue. Sans ça, les deux cas donnent la même
     carte et « rien n'a changé » est indécidable. */
  /* L'heure de la lecture, et pas seulement le chiffre : il ne vaut que trois
     heures, et le joueur doit pouvoir juger si celui-ci est encore d'actualité. */
  const sExp = S.slots && S.slots.expo
    ? `lu dans le jeu à ${formatTime(S.slots.at || S.syncAt)} : ${S.slots.expo[0]}/${S.slots.expo[1]}` : null;
  const sFl = fs ? `emplacements de flotte ${fs[0]}/${fs[1]}` : null;
  const source = sExp ? ` (${[sExp, sFl].filter(Boolean).join(`, `)})` : ` (déduit d'Astrophysique ${S.tech.astro} : la page de flotte n'a pas encore été lue)`;
  const flottes = S.planets.map(p=>expoFleet(flotteAuSol(p), p)).filter(Boolean);
  /* Une expédition ne rapporte jamais plus que la soute envoyée. Quand toutes
     les flottes sont loin de ce plafond, un emplacement de plus ne rapporte
     rien : réclamer Astrophysique enverrait dépenser pour rien. Ce sont des
     transporteurs qu'il manque. */
  if(veut <= nExp && nExp >= 1 && flottes.length && flottes.every(f=>f.cargo < f.cap*0.7)){
    const best = flottes.reduce((a,f)=>f.cargo>a.cargo?f:a);
    const manque = Math.ceil((best.cap-best.cargo)/shipStats('lc').cargoEff);
    out.push({id:'expocargo', info:true, q:'Exploration', every:24, sev:'warn',
      what:`Tes expéditions partent à ${Math.round(best.cargo/best.cap*100)} % de leur soute utile`,
      why:`Une expédition ne rapporte jamais plus que la soute envoyée : ${fmt(best.cargo)} embarqués pour ${fmt(best.cap)} ramenables. Un emplacement de plus n'y changerait rien — des transporteurs, si.`,
      how:[`Chantier spatial : environ ${manque} grands transporteurs de plus pour saturer une expédition.`,
        `Astrophysique n'ajoute un emplacement qu'au niveau ${astroForExpo()} : inutile tant que les soutes repartent à moitié vides.`,
        'Les transporteurs servent aussi au rapatriement et à la mise à l'+"'"+'abri du soir.']});
  }
  /* Le plafond des planètes, là où le joueur lit son plan. Le conseil de l'onglet
     Suivi le disait déjà, mais personne ne va l'y chercher — et une colonie vaut
     plus que n'importe quelle recherche de la feuille de route. */
  if(S.tech.astro && S.planets.length >= maxPlanets()){
    const need = astroForPlanet(), c = rangeCost(T.astro, S.tech.astro, need);
    out.push({id:'colomax', info:true, q:'Colonie', every:24, sev:'warn',
      what:`Plafond atteint : ${maxPlanets()} planètes`,
      why:`Astrophysique ${need} en autoriserait une ${maxPlanets()+1}ᵉ, pour ${fmt(c[0])} métal, ${fmt(c[1])} cristal et ${fmt(c[2])} deutérium. Une colonie ajoute une production complète : aucune recherche ne rapporte autant. ${coloPaybackTxt()}`,
      how:[`Recherche : Astrophysique ${S.tech.astro+1}${need>S.tech.astro+1 ? ` (le palier utile est ${need})` : ''}.`,
        'Puis prépare la colonie dans l\'onglet Cibles › Colonie : position, vaisseaux et ressources à emporter.',
        S.day.focus==='eco' ? 'En « Économie pure » le plan ne colonise pas de lui-même : passe en « Économie + colonie » pour qu\'il s\'en charge.' : 'Le plan construira le vaisseau de colonisation de lui-même.']});
  }
  if(veut > nExp) out.push({id:'expomax', info:true, q:'Exploration', every:12, sev:'warn',
    what:`Plafond atteint : ${nExp} expédition${nExp>1?'s':''} à la fois`,
    why:`Ta flotte au sol en remplirait au moins ${veut}. Hors objet de la boutique, le nombre d'expéditions simultanées ne dépend que d'Astrophysique : ${nExp+1} à partir du niveau ${astroForExpo()}.${source}`,
    how:[`Recherche : Astrophysique ${S.tech.astro+1}${astroForExpo()>S.tech.astro+1 ? ` (le palier utile est ${astroForExpo()})` : ''}.`,
      `Astrophysique ${astroForPlanet()} ajouterait aussi un emplacement de colonie.`,
      'En attendant, les transporteurs en trop servent au rapatriement ou à la mise à l'+"'"+'abri du soir.']});
  /* Le taux 3:2:1 sert déjà de pondération partout ; il sert aussi à échanger.
     Quand une seule ressource retient la prochaine recherche et qu'une autre
     dort en quantité, le Marchand débloque la file sans attendre la production. */
  const NOMS_RES = ['métal', 'cristal', 'deutérium'];
  const nr0 = nextResearch(), labP0 = labPlanet();
  if(nr0.k && labP0 && !nr0.labNeed){
    const c = levelCost(T[nr0.k], nr0.lvl), st = stockNow(labP0), r = S.settings.ratio;
    const manque = [0,1,2].filter(j=>c[j] > st[j]);
    if(manque.length === 1){
      const j = manque[0], besoin = c[j] - st[j];
      // Ce qu'il faudrait céder d'une autre ressource, au taux réglé.
      const source = [0,1,2].filter(k=>k!==j && st[k] - (c[k]||0) > 0)
        .map(k=>({k, donne: besoin * r[k] / r[j], reste: st[k] - (c[k]||0)}))
        .filter(x=>x.reste >= x.donne).sort((a,b)=>b.reste-a.reste)[0];
      if(source) out.push({id:'merchant', info:true, q:'Marchand', every:6, sev:'good',
        what:`Échanger du ${NOMS_RES[source.k]} contre du ${NOMS_RES[j]} pour lancer ${T[nr0.k].n} ${nr0.lvl}`,
        why:`Il manque ${fmt(besoin)} de ${NOMS_RES[j]} sur ${labP0.name}, et ${fmt(source.reste)} de ${NOMS_RES[source.k]} y dorment. Au taux ${r.join(':')}, ${fmt(source.donne)} suffisent.`,
        how:['Marchand › Échange de ressources : choisis la ressource à céder, puis celle à recevoir.',
          'Le taux du Marchand dépend de ton antimatière : vérifie qu\'il reste proche de ton taux réglé avant de valider.',
          'Sans antimatière, fais venir la ressource manquante depuis une colonie.']});
    }
  }
  /* ENH-352, élargi par ENH-597 : même geste, à l'échelle des priorités, pour
     toute ressource qui les retient. Wilfried, Astrophysique 16 : le cristal
     et le deutérium la retenaient des jours, et le métal, qui serait en trop
     bien avant, ne servait à rien. Le Marchand égalise : `echangeMarchand`
     dit quoi céder, quoi recevoir, et ce qu'on y gagne. Les planètes qui
     cèdent sont celles qui en ont le plus. */
  const ech = echangeMarchand(S.settings.ratio), mr = marchandReglages();
  let marchandPrio = false;
  if(ech && ech.avant - ech.apres >= mr.gainMinH && ech.valeur >= mr.minimum){
    const r = S.settings.ratio, liste = js => js.map(j => NOMS_RES[j]).reduce((t, x, i, l) => t + (i ? (i === l.length - 1 ? ' et du ' : ', du ') : 'du ') + x, '');
    const donne = [0, 1, 2].filter(j => ech.cede[j] > 0), recoit = [0, 1, 2].filter(j => ech.recoit[j] > 0);
    /* Qui cède : les planètes les plus riches de la ressource, jusqu'à la
       somme, trois au plus. */
    const chez = [];
    for(const j of donne){
      let reste = ech.cede[j];
      for(const x of S.planets.filter(p => p && p.stock).map(p => ({p, st:stockNow(p)[j]})).sort((a, b) => b.st - a.st)){
        if(reste <= 0 || chez.length >= 3) break;
        const n = Math.min(reste, Math.floor(x.st)); if(!(n > 0)) continue;
        chez.push({p:x.p, j, n}); reste -= n;
      }
    }
    if(chez.length){
      const lents = recoit.slice().sort((a, b) => ech.manque[b] - ech.manque[a]);
      const retient = lents.length === 1
        ? `Le ${NOMS_RES[lents[0]]} retient tes priorités : il en manque ${fmt(ech.manque[lents[0]])}, soit ${dur(ech.avant * 3600)} de production.`
        : `${lents.map((j, i) => (i ? 'le ' : 'Le ') + NOMS_RES[j]).join(' et ')} retiennent tes priorités : il manque ${lents.map(j => `${fmt(ech.manque[j])} de ${NOMS_RES[j]}`).join(' et ')}, soit ${dur(ech.avant * 3600)} de production.`;
      const cedeTxt = donne.map(j => `${fmt(ech.cede[j])} de ${NOMS_RES[j]}`).join(' et '), recoitTxt = recoit.map(j => `${fmt(ech.recoit[j])} de ${NOMS_RES[j]}`).join(' et ');
      marchandPrio = true;
      out.push({id:'merchant:' + chez[0].p.id, info:true, q:'Marchand', every:6, sev:'good', p:S.planets.indexOf(chez[0].p),
        what:`Échanger ${liste(donne)} contre ${liste(recoit)} pour tes priorités`,
        why:`${retient} Au taux ${r.join(':')}, céder ${cedeTxt} rapporte ${recoitTxt} : tes priorités payables dans ${dur(ech.apres * 3600)} au lieu de ${dur(ech.avant * 3600)}. Ce que tu cèdes dépasse ce que tes priorités demandent, et serait encore en trop à ce moment-là.`,
        how:[...chez.map(c => `Marchand › Échange de ressources, depuis ${c.p.name} : cède ${fmt(c.n)} de ${NOMS_RES[c.j]}, reçois ${liste(recoit)}.`),
          'Le taux du Marchand dépend de ton antimatière : vérifie qu\'il reste proche de ton taux réglé avant de valider.',
          'Envoie ensuite ce que tu reçois là où la priorité se paie.']});
    }
  }
  /* ISS-624 : la cible que le Marchand rend payable tout de suite, sur sa
     propre planète. Elle dit le geste exact ; celle de la prochaine recherche,
     plus vague, s'efface devant elle quand elle parle de la même recherche. La
     carte de l'empire reste : elle sert toutes les priorités à la fois. */
  const cibles = [];
  for(const e of priosSansCentre()){
    const p = e.kind === 't' ? labPlanet() : planetById(e.pid);
    if(!p || !p.stock) continue;
    const lvl = e.kind === 't' ? (S.tech[e.k] || 0) + 1 : (p.b[e.k] || 0) + 1;
    const c = levelCost(e.kind === 't' ? T[e.k] : B[e.k], lvl), nom = `${(e.kind === 't' ? T : B)[e.k].n} ${lvl}`;
    const x = echangePourCible(c, stockNow(p), S.settings.ratio);
    if(!x) continue;
    const r = S.settings.ratio || [3, 2, 1], val = x.recoit.reduce((t, v, j) => t + v * r[0] / r[j], 0);
    if(val < mr.minimum || cibles.some(y => y.p === p)) continue;
    const donne = [0, 1, 2].filter(j => x.cede[j] > 0), recoit = [0, 1, 2].filter(j => x.recoit[j] > 0);
    const txt = (l, q) => l.map(j => `${fmt(q[j])} de ${NOMS_RES[j]}`).join(' et ');
    cibles.push({p, k:e.k});
    out.push({id:`merchant-cible:${p.id}:${e.k}`, info:true, q:'Marchand', every:6, sev:'good', p:S.planets.indexOf(p),
      what:`Échanger ${txt(donne, x.cede)} contre ${txt(recoit, x.recoit)} sur ${p.name} pour lancer ${nom}`,
      why:`Il manque ${txt(recoit, x.recoit)} sur ${p.name} pour ${nom}, et ${txt(donne, x.cede)} y dépassent ce qu'elle coûte. Au taux ${r.join(':')}, l'échange la rend payable tout de suite, au lieu d'attendre la production et les convois.`,
      how:[`Marchand › Échange de ressources, depuis ${p.name} : cède ${txt(donne, x.cede)}, reçois ${txt(recoit, x.recoit)}.`,
        'Le taux du Marchand dépend de ton antimatière : vérifie qu\'il reste proche de ton taux réglé avant de valider.',
        `Puis lance ${nom}.`]});
  }
  if(cibles.length){
    const i = out.findIndex(m => m.id === 'merchant');
    if(i >= 0 && cibles.some(y => y.k === nr0.k)) out.splice(i, 1);
  }
  // La carte de la prochaine recherche dirait la même chose en plus petit.
  if(marchandPrio){ const i = out.findIndex(m => m.id === 'merchant'); if(i >= 0) out.splice(i, 1); }
  /* Une découverte prend un emplacement de flotte comme n'importe quelle autre
     mission. Tous pris, le bouton Découverte de la Galaxie est gris et dit
     « Nombre maximal de flottes atteint » : proposer la carte quand même, c'est
     envoyer le joueur cliquer sur rien. La carte des emplacements pleins, elle,
     sort déjà plus haut et explique quoi faire. */
  if(!(fs && fs[0] >= fs[1])){
    /* Les quatre races trouvées, il n'y a plus rien à découvrir de ce côté :
       promettre « de nouvelles races » et renvoyer vers les cases à cocher,
       c'est faire cliquer pour rien celui qui a déjà tout. Restent les
       artefacts, qui font tourner les technologies de forme de vie. */
    const trouvees = foundLifeforms(), toutes = trouvees.length === Object.keys(LIFEFORMS).length;
    /* ENH-394 : la carte nomme le système où aller, le plus proche d'une
       planète qui a encore des positions à explorer, et son bouton ouvre la
       Galaxie dessus. Le clic sur Découverte reste au joueur. Plus rien à
       explorer autour des planètes : rien à proposer. */
    /* « Fait » vaut pour un système, pas pour toutes les découvertes du jour :
       marqué sur l'id nu, il cachait la carte jusqu'à minuit alors que le
       système suivant attendait. Un système marqué fait laisse la place au suivant. */
    const fait = x => `discovery:${x.sys}`;
    /* « Non » vaut aussi pour un système, et pour un temps : posé sur l'id nu,
       il coupait toutes les découvertes pour toujours, et le joueur croyait
       la carte cassée. Le système suivant prend la place. */
    const ouverts = decouverteSystemes(now).filter(x => !missionDone({id:'discovery', fait:fait(x), every:24}) && !decouverteRefusee(x.sys, now));
    /* ISS-744 : la planète la plus proche du système est souvent la colonie
       toute neuve, sans de quoi payer : la carte menait à un bouton gris. Le
       départ se fait d'une voisine qui paie ; l'ordre des systèmes, lui, ne
       bouge pas, sauf quand personne ne peut payer le premier en entier. */
    let cible = null, paie = null;
    for(const x of ouverts){
      const q = decouvertePayeur(x.sys, x.left);
      if(q && (!paie || q.n >= x.left)){ cible = x; paie = q; }
      if(q && q.n >= x.left) break;
    }
    const {cout} = decouverteReglages(), prix = n => coutTexte(cout.map(x => x * n));
    if(!cible && ouverts.length){
      /* Rien à cliquer, mais se taire ferait croire qu'il n'y a plus rien à
         explorer par là : la ligne dit ce qui manque, et quand ce sera bon. */
      const x = ouverts[0], st = stockNow(x.de), w = waitFor(x.de, cout).sec;
      out.push({id:'discovery-attente', info:true, no:`${NON_DECOUVERTE}${x.sys}`, q:'Exploration', every:24, sev:'info', tags:[planetRef(x.de)],
        what:`Découverte du système ${x.sys} : pas encore payable`,
        why:`Il manque ${coutTexte(cout.map((c, i) => Math.max(0, Math.ceil(c - st[i]))))} à ${planetRef(x.de)}, et aucune planète proche ne peut payer. Une exploration coûte ${prix(1)}.${isFinite(w) ? ` La production de ${planetRef(x.de)} y suffit dans ${dur(w)}.` : ''}`,
        how:['La carte à lancer revient seule dès qu\'une planète proche peut payer.']});
    }
    if(cible){
      const libres = fs ? fs[1]-fs[0] : null, enVol = expoInFlight();
      /* Les expéditions rapportent plus : le bouton Découverte prend autant
         d'emplacements que de positions libres, il faut savoir combien en garder. */
      const garde = enVol && libres != null ? Math.min(libres, Math.max(0, expoCap() - enVol.n)) : 0;
      const ou = cible.dist === 0 ? `le système de ${planetRef(cible.de)}` : `à ${cible.dist} système${cible.dist>1?'s':''} de ${planetRef(cible.de)}`;
      const pos = `${cible.left} position${cible.left>1?'s':''}`;
      /* La découverte part de la planète ouverte dans le jeu, qui la paie : le
         lien ouvre donc la Galaxie depuis la planète la plus proche qui le peut
         (vol plus court, emplacement rendu plus vite), et non depuis la mère. */
      out.push({id:'discovery', fait:fait(cible), no:`${NON_DECOUVERTE}${cible.sys}`, q:'Exploration', every:24, sev:'info', coords:`${cible.sys}:1`, tags:[planetRef(paie.de)],
        what:`Découverte : système ${cible.sys}`,
        why:`${cible.lu ? `${pos} à explorer, lue${cible.left>1?'s':''} dans la Galaxie` : `${cible.muet ? 'Galaxie relue sans ses cases de découverte' : 'Jamais ouvert dans la Galaxie'} : jusqu'à ${pos} à explorer`}, ${ou}. ${paie.n < cible.left ? `${planetRef(paie.de)} peut en payer ${paie.n}, pour ${prix(paie.n)}` : `Coût : ${prix(cible.left)}, payé par ${planetRef(paie.de)}`}${paie.de !== cible.de ? `, car ${planetRef(cible.de)} n'a pas de quoi${paie.n < cible.left ? ' en payer autant' : ' tout payer'}` : ''}. ${toutes ? 'Tu as les quatre races : les découvertes rapportent des artefacts et l\'expérience qui monte le niveau de tes races (+1 % aux recherches de forme de vie tous les 10 niveaux).' : 'Les découvertes rapportent des artefacts et de nouvelles races.'} Chacune occupe un emplacement de flotte jusqu'à son retour.${fs?` Il t'en reste ${libres} sur ${fs[1]}.`:''}${toutes?'':` Trouvées : ${trouvees.map(k=>LIFEFORMS[k].n).join(', ')}.`}${S.artefacts!=null?` Artefacts : ${fmt(S.artefacts)}.`:''}`,
        how:[`Ouvrir mène la Galaxie sur ${cible.sys}, depuis ${planetRef(paie.de)} : clique sur <b>Découverte</b> en haut, il envoie une exploration sur chaque position libre, payée par cette planète.${paie.n < cible.left ? ` S'il est gris faute de ressources, lance-les une par une : l'icône d'exploration de chaque position, ${paie.n} au plus.` : ''}`,
          'Galaxie relue, la carte passe au système suivant.']
          .concat(garde ? [`Garde ${garde} emplacement${garde>1?'s':''} pour tes expéditions : elles rapportent plus.`] : [])
          .concat(toutes ? [] : ['Une race trouvée qui n\'est pas encore lue sur tes planètes ? Coche-la dans Réglages › Formes de vie pour que Copilote en tienne compte.'])
          // Un seul emplacement libre : la prochaine découverte bloque les expéditions.
          .concat(fs && fs[1]-fs[0] <= 1 ? [leverFlotte()] : [])});
    }
  }
  out.push(...orionCartes(now, fs));
  if(IS_EXT && S.syncAt && now - S.syncAt < 3600e3){
    // Trois situations, trois messages : page jamais ouverte, page lue mais
    // aucun prix affiché, ou tout est su — et alors c'est le plan qui parle.
    // Un prix ne s'obtient qu'en ouvrant une case : le jeu ne l'affiche pas
    // dans la liste.
    const lfState = (p, q) => {
      const cases = Object.entries(p.lf || {}).filter(([id])=>lfQueue(id)===q);
      /* Page jamais ouverte : rien de lu, donc rien de su. Page des bâtiments
         ouverte et pourtant vide : le jeu y montre les douze cases dès qu'une
         espèce habite la planète, niveau 0 compris — aucune ne sort, donc la
         planète n'a pas encore d'espèce, et c'est elle qu'il faut choisir
         avant tout le reste. La page des recherches, elle, reste vide tant que
         le bâtiment qui ouvre l'arbre manque : là, il n'y a rien à dire. */
      if(!cases.length){
        if(!(p.lfSeen||{})[q]) return {need:'page', n:0};
        return {need: q === 'lfbuilding' && !speciesOfPlanet(p) ? 'race' : null, n:0};
      }
      /* Réclamer un prix n'a de sens que pour une case qu'on ne sait pas
         chiffrer. Toutes chiffrées et aucune proposée, c'est qu'aucune ne
         sert (ENH-143) : il n'y a rien à ouvrir, et la carte revenait à
         chaque relevé sans que rien ne puisse la faire partir. */
      const aOuvrir = cases.filter(([,v])=>lfAOuvrirCase(v));
      if(lfCandidates(p, q).length) return {need:null, n:cases.length};
      return {need: aOuvrir.length ? 'prix' : null, n:aOuvrir.length};
    };
    const lfCard = (q, id, quoi, page) => {
      if(lfMode()==='off') return;
      /* Une file de recherche ne s'ouvre qu'une fois l'espèce posée et son
         bâtiment d'arbre construit. La réclamer sur une planète dont aucune
         case de bâtiment n'est lue envoyait le joueur sur une page vide — et,
         sur une colonie neuve, doublait la carte qui lui demande déjà de
         choisir son espèce. */
      const vus = S.planets.map(p=>({p, st:lfState(p,q)}))
        .filter(x=>x.st.need && (q!=='lfresearch' || Object.keys(x.p.lf||{}).some(i=>lfQueue(i)==='lfbuilding')));
      if(!vus.length) return;
      const race = vus.filter(x=>x.st.need==='race');
      const page0 = vus.filter(x=>x.st.need==='page').map(x=>planetRef(x.p));
      const prix = vus.filter(x=>x.st.need==='prix');
      /* Au-delà de deux planètes, le titre nommerait chaque espèce sur trois
         lignes : le détail est déjà dans le pourquoi, planète par planète. */
      const quoiFaire = race.length
        ? (race.length > 2
          ? `Choisis la forme de vie de ${race.length} planètes.`
          : `Choisis la forme de vie de ${race.map(x=>`${planetRef(x.p)} : ${lfConseilPlanete(x.p).n}`).join(' · ')}.`)
        : page0.length
        ? `Ouvre ${page} sur ${page0.join(', ')}, puis clique une case.`
        : `Clique une case ${quoi} sur ${prix.map(x=>planetRef(x.p)).join(', ')}.`;
      const etat = x => x.st.need==='race' ? `aucune espèce posée — ${lfConseilPlanete(x.p).why}, donc ${lfConseilPlanete(x.p).n}`
        : x.st.n ? `${x.st.n} case${x.st.n>1?'s':''} sans prix`
        : 'page jamais ouverte';
      out.push({id, q:'Formes de vie', every:12, sev:'info', tags:vus.map(x=>planetRef(x.p)),
        what:quoiFaire,
        why:`${vus.map(x=>`${planetRef(x.p)} : ${etat(x)}`).join(' · ')}. ${race.length
          ? 'Une recherche de forme de vie vaut pour tout l\'empire, un bâtiment seulement pour sa planète : une colonie porte l\'espèce qui sert sa production à elle.'
          : 'Le prix n\'apparaît qu\'en ouvrant une case ; sans lui le copilote ne sait pas quand tu pourras la payer.'}`,
        how:race.length ? [
          'Forme de vie › Bâtiments sur cette planète : choisis l\'espèce, puis clique une case pour que le copilote lise son prix.',
          'Changer d\'espèce plus tard coûte deux jours d\'attente et les bâtiments déjà posés : c\'est un choix qu\'on fait une fois.',
          'Tu comptes en faire ta base d\'expéditions, ou y tenter une lune ? Kaeleshs plutôt : eux seuls augmentent les deux.'
        ] : [
          'Le bouton Actualiser, en haut : son relevé ouvre lui-même les cases sans prix, quelques-unes par planète à chaque passage.',
          'Ou ouvre la page sur cette planète, puis clique une case.',
          'Si elle n\'a pas encore d\'espèce, le jeu te la fait choisir là : le copilote dira laquelle dès qu\'il aura vu la page.',
          'Le copilote lit le niveau, le prix et la durée affichés par le jeu.',
          'Ensuite elle entre dans le plan comme une mine, avec le « il manque » et l\'heure.']});
    };
    lfCard('lfbuilding', 'lfb', 'de bâtiment', 'les bâtiments de forme de vie');
    lfCard('lfresearch', 'lfr', 'de recherche', 'les recherches de forme de vie');
  }
  const occ = API && API.planets ? occupied() : null;
  if(occ && parseC(S.colo.target) && occ.has(S.colo.target) && occ.get(S.colo.target)!==S.me && !colSentNow()){ const alt = colonyCandidates()[0]; out.unshift({id:'colo-taken', q:'Colonie', every:6, sev:'bad', coords:S.colo.target, what:`${S.colo.target} est déjà occupée`, why:alt?`Meilleure position libre proche : ${alt.coords} (${alt.bonus||'pas de bonus'}, ~${alt.fields} cases).`:'Choisis une autre position dans Outils › Pillage.', how:['Outils › Pillage › Où coloniser : clique sur Choisir pour changer la destination.']}); }
  if(S.raid && S.raid.safe && !raidPlan().stale && (S.raid.m||S.raid.c||S.raid.d)) out.unshift({id:'raid-go', q:'Pillage', every:1, sev:'good', coords:S.raid.coords, what:`Pillage de ${S.raid.coords} prêt`, why:'Les ressources sont saisies et la cible est sans défense : lance-le depuis Outils › Pillage.', how:['Outils › Pillage : vérifie la flotte proposée, puis envoie-la en mission Attaquer.', 'Clique sur Lancé pour suivre le retour.']});
  const ns = +S.day.nightStart, nd = poseHeure(new Date(now), ns); if(nd.getTime() <= now) nd.setDate(nd.getDate()+1);
  const nightAt = nd.getTime() - 3600e3;
  /* Un rapatriement laisse les transporteurs stationnés là où ils ont chargé —
     c'est voulu, un Transporter repartirait seul et ne serait plus là pour la
     charge suivante. Mais rien ne les ramenait : au bout de quelques colonies,
     toute la soute dort sur les colonies et la planète la plus riche passe la
     nuit pleine, sans un vaisseau pour lever quoi que ce soit. L'inventaire le
     dit, cette carte le répare. */
  /* La flotte cible : une carte Rééquilibrer par paire source → cible quand
     une planète est loin de la sienne (Outils › Flotte). Elle couvre ce que
     la carte « Ramène » disait pour la même planète : on n'en garde qu'une. */
  const fcR = flotteCible(now), reeq = reequilibreCartes(now, fcR);
  out.push(...reeq);
  out.push(...creeSouteCartes(now, fcR, plan));
  // ENH-239 : en mode mineur, une expédition qui ramène des vaisseaux dit où ils vont.
  /* ENH-598 : la vente du surplus, planète par planète. La carte de retour
     d'une expédition reste à part : elle dit ce que ce retour a rapporté. */
  out.push(...ferrailleCartes(now, fcR));
  out.push(...retourTrouvesCartes(now, fcR));
  out.push(...satsMargeCartes(plan, now));
  out.push(...satsRemplaceCartes(now));
  out.push(...finBoosteurCartes(now));
  const reeqVers = new Set(reeq.map(m => m.dstId));
  /* « Ramène… » était critique dès midi pour un vol de 25 minutes : la carte
     passait devant les constructions avec dix heures d'avance. Elle ne
     devient critique qu'à l'heure où il ne reste plus que le vol et une heure
     de marge avant le rappel de fleet save. Le rappel retenu est celui qui
     précède la nuit qui vient — à 22 h 30, celui de 22 h, pas celui du
     lendemain — et jamais après le début de la nuit. Il suit les heures du
     profil : le coucher moins l'allumage du mode nuit (ENH-295). */
  const rappelAt = Math.min(prochaineHeure(secu().rappel, nd.getTime() - 12*3600e3), nd.getTime());
  /* Le joueur a éteint le mode nuit pour continuer à jouer (ISS-434) : ni la
     soute à ramener pour ce soir, ni la mise à l'abri, jusqu'à ce qu'il le rallume. */
  const coupee = nuitCoupee(now);
  /* ISS-543 : ENH-530 a fait taire Rééquilibrer en journée, et cette carte,
     qui ne sortait que là où Rééquilibrer se taisait, a pris sa place à 6 h du
     matin — sur le stock du moment, sans la flotte cible du donneur. Elle suit
     donc la même fenêtre : en journée, les convois déplacent la soute. */
  const soutes = soutesDuSoir(now, fcR, reeq);
  /* ISS-699 : un vaisseau ne part qu'une fois. « Ramener la soute » et la mise à l'abri
     lisaient chacune tout le sol : les mêmes 25 grands transporteurs
     figuraient sur les deux cartes, et suivre la première rendait la seconde
     impossible. Ce qu'une carte emporte est donc retiré à la suivante. Une
     carte que le joueur ne voit pas (faite, refusée, tue par la nuit ou le
     profil) n'emporte rien : ses vaisseaux doivent partir à l'abri. */
  const promis = new Map();
  const promet = m => {
    const p = S.planets[m.p];
    if(!p || !m.ships || (S.day.night && m.q !== 'Sécurité') || !(poidsCat(catMission(m)) > 0) || refused('m:' + m.id) || missionDone(m)) return;
    const o = Object.assign({}, promis.get(p.id));
    for(const [k, n] of Object.entries(m.ships)) o[k] = (o[k] || 0) + n;
    promis.set(p.id, o);
  };
  /* ENH-724 : la colonisation de l'heure emporte les transporteurs du kit. */
  for(const a of (((plan && plan.sessions) || [])[0] || {}).acts || []){
    const p = a.kind === 'fleet' && a.mission === 7 && S.planets[a.p];
    if(p) promis.set(p.id, Object.assign({}, a.ships));
  }
  reeq.forEach(promet);
  /* Les planètes qu'une carte sert ce soir : les autres textes n'y renvoient que si elle existe. */
  const ramenees = new Set(reeqVers);
  for(const g of coupee || avantFenetreReeq(now, fcR) ? [] : cargoGaps(soutes)){
    if(reeqVers.has(g.p.id)) continue;
    const don = g.ailleurs[0]; if(!don) continue;
    const {ships, cargo} = pickCargo(don.p, Math.min(g.manque, don.dispo), promis.get(don.p.id));
    if(!Object.keys(ships).length) continue;
    /* ISS-441 : ce que ce vol met à l'abri doit valoir une mise à l'abri ;
       sous ce minimum, une nuit à découvert coûte moins qu'un vol (ENH-383). */
    if(Math.min(cargo, g.manque) < seuilAbri(g.p)) continue;
    const fl = flight(don.p.coords, g.p.coords, ships, 100); if(!fl) continue;
    const arrive = now + fl.secs*1000;
    /* Posée après le coucher, la soute ne met plus rien à l'abri ce soir : elle
       dormirait au sol, alors qu'elle peut partir avec la mise à l'abri de sa
       propre planète. Choix de Wilfried (ISS-699). */
    if(arrive > nightAt + 3600e3) continue;
    const escalade = rappelAt - fl.secs*1000 - 3600e3;
    const sev = now >= escalade ? 'bad' : 'info';
    /* Un envoi de vaisseaux se lit comme toutes les cartes Flotte (ENH-150) :
       d'où, vers où, quoi, quand. La rubrique `q` reste Sécurité, parce que
       c'est elle que lisent le mode nuit, le profil (`abri`) et la clé des
       cartes refusées ; seul le libellé affiché change. */
    out.push({id:'cargo-split:'+g.p.id, q:'Sécurité', rubrique:'Flotte', every:12, sev, tags:[planetRef(g.p)],
      ...(sev === 'info' ? {sol:`À faire avant ${formatTime(escalade)} (vol de ${dur(fl.secs)}, rappel à ${formatTime(rappelAt)})`} : {}),
      what:`Ramène ${shipList(ships)} de ${planetRef(don.p)} vers ${planetRef(g.p)}`,
      geste:'Ramener la soute', vol:{dur:fl.secs, end:arrive}, ...(sev === 'info' ? {bref:`à faire avant ${formatTime(escalade)}`} : {}),
      ships, dest:g.p.coords, mission:4, p:S.planets.indexOf(don.p),
      why:`${planetRef(g.p)} garde ${fmt(g.load)} de ressources et ${g.cargo ? `seulement ${fmt(g.cargo)} de soute au sol` : 'aucun transporteur'} : ce soir, il n'y a rien pour les mettre à l'abri. ${fmt(don.dispo)} de soute libre dorment sur ${planetRef(don.p)}.`,
      /* taskHtml pose `how` tel quel dans innerHTML — c'est ce qui fait rendre
         le <b> — alors que what et why passent par esc(). Tout ce qui vient de
         la page du jeu s'échappe donc ici à la main. */
      how:['Mission <b>Stationner</b>, pas Transporter : un Transporter repartirait seul et les vaisseaux ne seraient plus là au coucher.',
        `${dur(fl.secs)} de vol, ${fmt(fl.fuel)} deutérium, arrivée vers ${formatTime(arrive)}, avant la nuit.`,
        `Il te restera ${fmt(cargo)} de soute à demeure sur ${esc(planetRef(g.p))} : garde-la là, c'est elle qui part chaque soir.`]
        .concat(flotteAjout(fcR, don.p, g.p) ? [esc(flotteAjout(fcR, don.p, g.p))] : [])});
    promet(out[out.length - 1]);
    ramenees.add(g.p.id);
  }
  if(S.day.night || (!coupee && !isNight(now) && nightAt - now <= (+S.day.horizon||24)*3600e3)){
    /* « Avant la nuit (23 h) » à dix heures du matin ne veut rien dire : le
       mode nuit lancé en pleine journée est une absence, et la carte doit
       nommer le retour, pas le coucher. */
    const abs = absenceJour(now);
    /* Et « avant la nuit » à trois heures du matin ne veut rien dire non plus :
       la nuit a commencé, il reste à protéger ce qu'elle expose. */
    const quand = abs ? (S.day.backHour == null ? `Absence de ${nightLen()} h` : `Absence jusqu'à ${S.day.backHour} h`)
      : isNight(now) ? 'Cette nuit'
      : `Avant la nuit (${heureTxt(ns)})`;
    /* `at` dit à quelle connexion la carte appartient : l'heure du rappel
       d'avant-coucher en mode jour, et maintenant dès que le mode nuit est
       allumé. Le garder à nightAt en mode nuit renvoyait la carte au soir
       SUIVANT — rangée dans une connexion à venir, que le mode nuit n'affiche
       pas : réveillé à 3 h, le joueur n'avait plus une seule carte. */
    /* Une carte par planète, comme en mode jour. La carte du soir listait les
       autres lots dans son « Comment faire » — « Puis depuis D 90 3 : 20 grands
       transporteurs… » — un pavé à relire à chaque envoi, sans lien préparé et
       sans « Fait » à cocher. Chaque lot a donc sa carte, son formulaire déjà
       rempli et son propre état. Le plus gros garde l'identifiant `night`, et
       avec lui l'état des soirs passés et les avertissements d'empire. */
    /* Les trous de soute sont comptés une fois pour toute la rubrique : chaque
       carte y lit le sien, et les lignes d'empire le reste. */
    const trous = cargoGaps(soutes);
    /* ENH-617 : la planète dont la flotte se pose avant le réveil reçoit le
       vaisseau lent qui étire son vol. Il part en Stationner : il doit encore
       y être au coucher, et les soirs suivants. Il sort avec les cartes
       Rééquilibrer, pas au rappel : à une heure de vol, il se posait à
       l'heure du coucher, quand la mise à l'abri devait déjà être partie. */
    const couche = (isNight(now) || abs) ? 0 : nightAt + 3600e3;
    const lents = ralentisseursManquants(S.day.night || isNight(now) ? now : Math.max(now, nightAt), now, couche);
    for(const r of lents){
      /* ENH-754 : le chantier de la planète le sort à temps. Chantier en
         travaux ou stock trop court, le jeu refuserait la commande : la carte
         attend, et la mise à l'abri dit quand la passer. */
      if(r.chantier && !r.chantier.lance && r.chantier.des <= now){
        const ships = {[r.k]:1}, i = S.planets.indexOf(r.p);
        out.push({id:'ralentisseur-chantier:'+r.p.id, q:'Sécurité', rubrique:'Chantier spatial', every:24, sev:'warn', tags:[planetRef(r.p)],
          at:S.day.night ? now : nightAt - reeqAvantAbriH()*3600e3, p:i, url:commandeUrl({kind:'shipbuild', ships, p:i}),
          what:`Construire ${shipList(ships)} sur ${planetRef(r.p)}`,
          sol:`${coutTexte(SHIP_COST[r.k])} · sorti vers ${formatTime(r.la)}`,
          why:`Une flotte vole à la vitesse de son vaisseau le plus lent. Sans lui, la mise à l'abri de ${planetRef(r.p)} se pose avant ton réveil et la cargaison dort au sol ; avec ${shipList(ships)} dans le lot, l'aller tient toute la nuit.`,
          how:[`Chantier spatial de ${esc(r.p.name)} : ${coutTexte(SHIP_COST[r.k])}, sorti vers ${formatTime(r.la)}, avant de lancer sa mise à l'abri.`,
            'Le construire ici évite de le faire venir : ni vol, ni deutérium de trajet, ni emplacement de flotte.']});
      }
      if(!r.don) continue;
      const ships = {[r.k]:1}, fl = flight(r.don.coords, r.p.coords, ships, 100); if(!fl) continue;
      const arrive = now + fl.secs*1000;
      out.push({id:'ralentisseur:'+r.p.id, q:'Sécurité', rubrique:'Flotte', every:24, sev:'warn', tags:[planetRef(r.p)],
        at:S.day.night ? now : nightAt - reeqAvantAbriH()*3600e3,
        what:`Ramène ${shipList(ships)} de ${planetRef(r.don)} vers ${planetRef(r.p)}`,
        geste:'Ralentir la mise à l\'abri', vol:{dur:fl.secs, end:arrive},
        ships, dest:r.p.coords, mission:4, p:S.planets.indexOf(r.don),
        why:`Une flotte vole à la vitesse de son vaisseau le plus lent. Sans lui, la mise à l'abri de ${planetRef(r.p)} se pose avant ton réveil et la cargaison dort au sol ; avec ${shipList(ships)} dans le lot, l'aller tient toute la nuit.`,
        how:[`Mission <b>Stationner</b> vers ${esc(planetRef(r.p))}, avant de lancer sa mise à l'abri : ${dur(fl.secs)} de vol, arrivée vers ${formatTime(arrive)}.`,
          'Il reste ensuite sur place : il ralentira la flotte de cette planète chaque soir.']});
      promet(out[out.length - 1]);
    }
    const fs = fleetsavePlan(now, promis);
    const aConstruire = new Map(lents.filter(r => !r.don && !r.route && !r.chantier).map(r => [r.p, r.k]));
    const attendus = new Map(lents.filter(r => r.avec).map(r => [r.p, r]));
    /* Ce qui sépare ce vol du réveil, et le geste qui le règle : attendre
       l'heure, attendre le ralentisseur, ou rien de possible ce soir. */
    const versReveil = r => {
      if(!r.court) return null;
      if(r.partir <= couche) return {court:`pars à ${formatTime(r.partir)}, pas avant : la flotte se pose juste après ton réveil`,
        long:`Attends <b>${formatTime(r.partir)}</b> pour l'envoyer : partie maintenant, la flotte se poserait vers ${formatTime(r.arrive)}, avant ton réveil.`};
      const l = attendus.get(r.from);
      if(!l) return {court:`se pose à ${formatTime(r.arrive)}, avant ton réveil`, long:null};
      const nom = shipList({[l.k]:1}), tard = couche && l.avec.partir > couche;
      if(l.chantier){
        const {lance, des} = l.chantier, quoi = lance ? `attends ${nom}, sorti du chantier vers ${formatTime(l.la)}`
          : `construis ${nom} ici${des > now ? ` à partir de ${formatTime(des)}` : ''}, sorti vers ${formatTime(l.la)}`;
        return {court:`${quoi} : la flotte se posera vers ${formatTime(l.avec.arrive)}`,
          long:`${lance ? `Attends ${esc(nom)}, déjà en construction ici` : `Construis d'abord ${esc(nom)} sur ${esc(r.from.name)}${des > now ? `, à partir de <b>${formatTime(des)}</b> : son Chantier spatial est en travaux, ou le stock n'y suffit pas encore` : ''}`}, sorti vers <b>${formatTime(l.la)}</b>, puis envoie la mise à l'abri avec lui : elle se posera vers ${formatTime(l.avec.arrive)}, après ton réveil. Sans lui, elle se pose vers ${formatTime(r.arrive)} et le stock dort sur ${esc(r.dest)}.`};
      }
      return {court:`attends ${nom}, là vers ${formatTime(l.la)}${tard ? ', après ton coucher' : ''} : la flotte se posera vers ${formatTime(l.avec.arrive)}`,
        long:`Attends ${esc(nom)} (${l.route ? 'déjà en vol' : `carte « Ramène » depuis ${esc(planetRef(l.don))}`}), posé vers <b>${formatTime(l.la)}</b>, puis envoie la mise à l'abri avec lui : elle se posera vers ${formatTime(l.avec.arrive)}, après ton réveil. Sans lui, elle se pose vers ${formatTime(r.arrive)} et le stock dort sur ${esc(r.dest)}.`};
    };
    const carteLot = (r, tete) => {
      const cale = versReveil(r);
      /* Ce qui part vraiment : la soute plafonne le stock, et l'annoncer entier
         mettrait à l'abri, sur le papier, ce qui passe la nuit au sol. */
      const porte = Math.min(r.load, r.cargo);
      /* « 1,58 M au sol » ne dit pas s'il faut un hangar à métal ou un plein de
         deutérium, et c'est la première chose que le joueur vérifie dans le jeu
         avant de charger. Les trois chiffres, donc, à l'endroit où il regarde. */
      const st = stockNow(r.from);
      /* Ce que la soute ne lève pas reste au sol toute la nuit. Le dire ici, sur
         la carte de la planète concernée, avec l'endroit où la soute dort. */
      const manque = r.load - porte, trou = manque > 0 ? trous.find(x=>x.p === r.from) : null;
      const don = trou && trou.ailleurs[0];
      /* La vitesse va dans le titre : c'est la seule chose que le lien ne
         prépare pas, et elle change d'un soir à l'autre. */
      return {id: tete ? 'night' : 'night:' + r.from.id, q:'Sécurité', rubrique:'Flotte', at:S.day.night ? now : nightAt,
        every:24, sev:'warn', tags:[planetRef(r.from)],
        /* Une mise à l'abri ne vaut que pour sa nuit, et seulement en l'air au
           coucher : `missionDone` et `flotteEnVol` le lisent. */
        abri:true, couche,
        what:`${quand} : envoie ${shipList(r.ships)} de ${planetRef(r.from)} en mission ${FS_MISSION_N[r.mission]} vers ${r.dest}`,
        geste:quand, vol:{dur:(r.arrive - now)/1000, end:r.arrive, retour:r.back, pct:r.pct}, bref:cale ? cale.court : '',
        detail:[['Mission', FS_MISSION_N[r.mission]], ['Vitesse', `${r.pct} %`]],
        ships:r.ships, dest:r.dest, p:S.planets.indexOf(r.from), mission:FS_MISSION[r.mission], vitesse:r.pct,
        /* Les trois nombres à taper dans le formulaire de chargement, en
           pastilles copiables : c'est la seule chose que le lien ne prépare
           pas, avec la vitesse. */
        res:partAbri(st, porte, r.fuel),
        why:`${fmt(porte)} ressources à l'abri sur ${r.from.name}${porte < r.load ? `, sur ${fmt(r.load)} au sol` : ''}. Une flotte en vol ne peut pas être détruite ; ce qui dort au sol se fait prendre.${r.deborde && r.deborde.length ? ' ' + debordeTexte((planeteEn(r.dest) || {}).name || r.dest, r.deborde) + ' Aucune autre planète assez loin n\'a la place.' : ''}`,
        /* Carte fermée, le joueur ne lit que le titre, la pastille et cette
           ligne : c'est le seul endroit où « j'ai un million de métal » se voit
           sans cliquer. Le ⓘ et le « Comment faire » demandent tous deux un
           geste, et un total ne dit pas s'il faut un hangar ou un plein. */
        sol:`${cale ? cale.court + ' · ' : ''}au sol : ${fmt(st[0])} métal · ${fmt(st[1])} cristal · ${fmt(st[2])} deutérium`,
        /* « Dépense d'abord » ne vaut qu'une fois : répété sur chaque carte, il
           rallongeait quatre « Comment faire » pour un seul geste. */
        how:(tete ? ['Dépense d\'abord ce que tu peux : lance une construction longue et une recherche.'] : []).concat([
          `Charge ${porte < r.load ? `${fmt(porte)} sur ${fmt(r.load)}` : `<b>tout</b> le stock`} dans ${shipList(r.ships)} sur ${esc(r.from.name)}, destination ${esc(r.dest)}, mission ${FS_MISSION_N[r.mission]}. ${porte < r.load ? 'La soute ne lève pas le reste : il passe la nuit au sol. Les pastilles disent quoi charger — le deutérium d\'abord, il vaut trois métaux.' : 'Ne laisse rien de valeur au sol.'}`
        ].concat(manque > 0 ? [`${fmt(manque)} restent au sol faute de soute${don ? ` : ${fmt(don.dispo)} de soute libre dorment sur ${esc(planetRef(don.p))}, ${ramenees.has(r.from.id) ? 'et la carte « Ramène… » plus haut l\'amène ici. Fais-la avant de charger.' : 'mais aucun vol utile ne l\'amène ici avant ton coucher. Dépense ce reste sur place.'}` : `, et toute la soute libre de l'empire est déjà promise ailleurs : il faut en construire ici.`}`] : []).concat([
          `Vitesse ${r.pct} % : la page Flotte la choisit pour toi, vérifie-la avant d'envoyer. Elle change d'un jour à l'autre exprès : une routine se chronomètre. Les ressources se posent sur ${esc(r.dest)} vers ${formatTime(r.arrive)}${r.arrive > wakeTime(now) ? ', après ton réveil' : ', avant ton réveil'}, avec toute la flotte. Coût : ${fmt(r.fuel)} deutérium.`,
          /* Le pourquoi de la méthode, et pas seulement le quoi : c'est lui qui
             évite au joueur de « simplifier » en Transporter le soir où il est
             pressé (ENH-617 : un Transport décharge à mi-chemin). */
          `Mission <b>Stationner</b>, <b>tous</b> les vaisseaux : un vaisseau resté au sol se fait détruire, et un Transport déchargerait à mi-chemin, en pleine nuit. Stationner garde la cargaison en vol jusqu'à l'arrivée, et se rappelle tant qu'il vole si un imprévu te réveille ; ce qu'un Transport ne permet plus une fois le retour commencé, et il se voit à la phalange.`
        ]).concat(promis.has(r.from.id) ? [
          `Pas dans ce vol : ${esc(shipList(promis.get(r.from.id)))}, que d'autres cartes envoient ailleurs. Si tu ne fais pas ces cartes, « Non » les écarte et ces vaisseaux reviennent ici.`
        ] : []).concat(cale && cale.long ? [cale.long] : r.court ? [
          /* ISS-505 : plus d'Expédition vers la 16 (trois emplacements seulement,
             et l'Espionner vers la 16 est refusé par le jeu). Le joueur doit
             savoir que ce vol ne couvre pas toute la nuit. */
          `Aucune de tes planètes n'est assez loin pour que le vol tienne jusqu'à ton réveil, même à ${r.pct} % : c'est le plus long possible sans expédition. Il protège le début de la nuit ; après ${formatTime(r.arrive)}, le stock dort sur ${esc(r.dest)}.`
        ] : []).concat(r.court && aConstruire.has(r.from) ? [
          `Construis 1 ${esc(SHIPS[aConstruire.get(r.from)].n)} sur ${esc(r.from.name)} : une flotte vole à la vitesse de son vaisseau le plus lent, et avec lui dans le lot l'aller tient jusqu'à ton réveil.`
        ] : []))};
    };
    /* ENH-637 : une planète vue part de sa lune. La carte du lot décolle de
       la lune (son gid), et une carte la précède : monter la flotte et le
       stock sur la lune, Stationner, vol court. */
    const avecLune = (r, c) => {
      if(!r.lune){
        /* ENH-680 : cette mise à l'abri ne compte que la planète. Une lune
           encore pleine se vide avant, sinon son stock passe la nuit dehors. */
        if(!luneAbrite() && luneAVider(r.from, now)) c.how = [`Vide d'abord ${esc(luneNomDe(r.from))} (carte « Vider la lune ») : sa flotte et son stock ne sont pas dans ce vol.`].concat(c.how || []);
        return [c];
      }
      const L = r.lune, nomL = luneNomDe(r.from), st = stockNow(r.from);
      Object.assign(c, {gid:L.gid, destLune:L.destLune});
      const dest = L.destLune ? `la lune de ${esc(r.dest)}` : esc(r.dest);
      c.how = [`${esc(r.from.name)} est à portée de la phalange de ${esc(L.joueurs.join(', '))} : la flotte décolle de ${esc(nomL)}, pas de la planète. Fais d'abord la carte « Monter sur ${esc(nomL)} ».`]
        .concat(L.arriveeVue ? [L.rappel
          ? `Aucune destination n'échappe à la phalange (${esc(L.arriveeVue.join(', '))}) : rappelle la flotte à <b>${formatTime(L.rappel)}</b>, elle revient se poser sur ${esc(nomL)} vers ton réveil, sans être vue.`
          : `L'arrivée sur ${dest} se verra à la phalange de ${esc(L.arriveeVue.join(', '))}.`] : [])
        .concat(c.how || []);
      const fl = flight(r.from.coords, r.from.coords, L.monte, 100);
      const monte = {id:'nuit-lune:' + r.from.id, q:'Sécurité', rubrique:'Flotte', at:c.at, every:24, sev:'warn', tags:[planetRef(r.from)],
        what:`Monte la flotte et le stock de ${planetRef(r.from)} sur ${nomL}`,
        geste:'Monter sur la lune', vol:fl ? {dur:fl.secs, end:now + fl.secs*1000} : null,
        ships:L.monte, dest:r.from.coords, destLune:true, mission:4, p:S.planets.indexOf(r.from),
        res:fl ? partAbri(st, Math.min(r.load, r.cargo), fl.fuel) : undefined,
        why:`Avant la mise à l'abri : posés sur la lune, la flotte et le stock en repartent sans que la phalange de ${L.joueurs.join(', ')} voie le départ.`,
        how:[`Mission <b>Stationner</b> vers ${esc(nomL)}, avec le stock${fl ? ` : ${dur(fl.secs)} de vol, ${fmt(fl.fuel)} deutérium` : ''}. Puis lance la mise à l'abri depuis la lune.`]};
      return Object.keys(L.monte).length ? [monte, c] : [c];
    };
    const m = fs ? carteLot(fs, true) : {id:'night', q:'Sécurité', at:S.day.night ? now : nightAt, every:24, sev:'warn',
      what:`${quand} : mettre tes ressources à l'abri`,
      why:'Une planète pleine pendant ton sommeil est une cible.',
      how:['Dépense tout ce que tu peux (files longues, satellites).', 'Envoie le reste avec tes transporteurs en mission longue (Transport vers une colonie à vitesse 10 %).', 'Au réveil, récupère la flotte.']};
    /* La mise à l'abri protège la flotte et ce qu'elle emporte, pas les planètes
       qu'elle laisse derrière : elles produisent huit heures de plus. Les nommer,
       parce que c'est exactement ce que le pilleur d'inactifs vient chercher. */
    /* Une absence de jour n'expose pas une nuit : elle expose le temps que le
       joueur sera parti. */
    const nuit = abs ? Math.max(1, Math.round((wakeTime(now) - now)/3600e3)) : nightLen();
    /* Ce que la mise à l'abri emporte ne reste pas exposé. Le compter quand
       même annonçait au joueur qu'il laissait derrière lui le stock qu'on
       venait de lui dire de charger : sur une planète vidée, il ne reste que
       la production de la nuit. */
    const emporte = new Map();
    if(fs) for(const r of [fs].concat(fs.rest||[])) emporte.set(r.from, Math.min(r.load, r.cargo));
    const exposees = S.planets.map(p=>{
      const pr = production(p), st = stockNow(p);
      const part = (emporte.get(p)||0) / Math.max(1, st[0]+st[1]+st[2]);
      const reste = st.map(x=>x*Math.max(0, 1-part));
      const fin = [0,1,2].map(j=>Math.min(pr.cap[j], reste[j] + [pr.m,pr.c,pr.d][j]*nuit));
      return {p, eq: mse(fin[0], fin[1], fin[2])};
    }).filter(x=>x.eq > 50000).sort((a,b)=>b.eq-a.eq);
    /* Une planète sans donneur n'a pas de carte « Ramène… » : l'envoyer la
       chercher serait l'envoyer vers rien. Elle est nommée à part, avec le
       seul geste qui lui reste. */
    const ligne = x=>`${esc(planetRef(x.p))} (${fmt(x.load)}, il manque ${fmt(x.manque)} de soute)`;
    const aides = trous.filter(x=>x.ailleurs[0] && ramenees.has(x.p.id)), loin = trous.filter(x=>x.ailleurs[0] && !ramenees.has(x.p.id)), seules = trous.filter(x=>!x.ailleurs[0]);
    if(aides.length) m.how.push(`Sans soute pour les lever : ${aides.map(ligne).join(', ')}. Les cartes « Ramène… » disent d'où la faire venir.`);
    if(loin.length) m.how.push(`Sans soute pour les lever, et aucun vol utile n'en amène avant ton coucher : ${loin.map(ligne).join(', ')}. Dépense leur stock sur place.`);
    if(seules.length) m.how.push(`Sans soute pour les lever, et plus rien à emprunter : ${seules.map(ligne).join(', ')}. Toute la soute libre de l'empire est déjà promise ailleurs — il faut en construire sur place.`);
    if(exposees.length) m.how.push(`Resteront exposés au matin : ${exposees.map(x=>`${esc(planetRef(x.p))} (~${fmt(x.eq)} éq.)`).join(', ')}. ${exposees[0].p.def == null ? 'Clique Actualiser pour que le copilote lise sa défense et que le plan monte ce qu\'il faut.' : `Le plan monte ${esc(planetRef(exposees[0].p))} vers son modèle de défense : ${esc(defMixList(exposees[0].p))}.`}`);
    out.push(...(fs ? avecLune(fs, m) : [m]));
    for(const r of (fs && fs.rest) || []) out.push(...avecLune(r, carteLot(r, false)));
  }
  out.push(...missionsLune());
  out.push(...missionsQuai(plan, now));
  out.push(...(luneAbrite() ? missionsLuneStock(now, plan) : missionsViderLune(now)));
  /* Le profil décide ici aussi de ce qui sort : une carte de défense n'a rien
     à dire à un raideur, un focus Expéditions remonte les siennes. */
  const tri = out.filter(m => poidsCat(catMission(m)) > 0)
    .sort((a, b) => poidsCat(catMission(b)) - poidsCat(catMission(a)));
  /* Mode nuit : le joueur va dormir. Seule la rubrique Sécurité parle de
     mettre les ressources à l'abri ; tout le reste attendra le réveil. */
  return S.day.night ? tri.filter(m=>m.q === 'Sécurité') : tri;
}
/* Le copilote ne voit pas ce que le joueur décide dans le jeu : une carte qu'il
   a choisi de ne pas suivre revient au plan suivant, et au suivant — cinq fois
   la même, et le panneau ne sert plus à rien. « Non » la met donc de côté, et
   elle y reste : rien ne la ramène dans le dos du joueur. C'est lui qui la
   remet, d'un bouton, sous les cartes d'Aujourd'hui comme dans Réglages. */
/* Tous les genres que le plan propose de lui-même. « Lancé » fait disparaître
   un chantier, mais seulement une fois lancé : tant que le joueur a un autre
   projet pour cette planète — monter l'usine de robots avec les ressources
   qu'il vient d'y faire venir — le hangar que le classement trouve rentable
   revient à chaque passage, et c'est lui qu'on lit au lieu du plan.
   Hors du compte : `raid` et `ship`, que le joueur a demandés lui-même dans
   Outils, et `expo`, dont le plan ne dessine plus la carte. */
export const NO_KINDS = {transfer:1, fleet:1, b:1, t:1, lf:1, sats:1, shipbuild:1, def:1};
/* La clé d'une carte déjà dessinée, celle que son bouton « Non » porte. Elle
   doit tomber sur la même que la garde posée plus haut, à la génération :
   sinon le bouton ne fait rien et la carte revient au passage suivant.
   Une recherche est à l'empire, pas à la planète du labo — sans ça, déménager
   le labo ramenait une carte écartée. */
export function actKey(a){
  const quoi = a.dest || a.k || a.id || Object.keys(a.ships||{})[0] || '';
  /* Un vol qui part d'une lune a sa clé à lui : « Non » sur la lune ne
     refuse pas le même transport depuis la planète. */
  return cardKey(a.kind, a.kind === 't' ? '' : a.actId || (S.planets[a.p]||{}).id, quoi);
}
/** Un morceau de clé : minuscules sans accents, `2:430:16` devient `2-430-16`. */
function cleBout(s){ return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
/* La règle d'une mission, quand son id ne la dit pas : la mise à l'abri de
   tête s'appelle `night` et ses voisines `night:<planète>`, mais c'est la même
   règle — et la tête change de planète quand les stocks bougent. */
const REGLE_MISSION = {night:'fleetsave-nuit'};
/**
 * L'identité d'une recommandation pour son affichage : `{type}:{règle}:{planète}:{cible}`.
 * Ni montant, ni heure, ni nombre de vaisseaux : ils changent sans que la
 * recommandation change, et la carte ne doit pas se replier pour autant.
 * La planète est son id, pas son nom (deux colonies peuvent s'appeler pareil).
 * @param {object} m une mission de dailyMissions()
 * @returns {string} ex. `securite:fleetsave-nuit:k3x9f1a:2-430-16`
 */
export function missionKey(m){
  const [base, suite] = String(m.id || '').split(/:(.*)/s);
  const p = S.planets[m.p], pid = p ? p.id : (suite && planetById(suite) ? suite : '');
  return [cleBout(String(m.q || 'a-faire').split('·')[0]), REGLE_MISSION[base] || cleBout(base), cleBout(pid), cleBout(m.dest || m.coords || '')].join(':');
}
/* ENH-393 : cartes que le plan ne dessine plus. Leur refus resterait sinon
   pour toujours dans « Cartes mises de côté », sans rien à remettre. */
export const MISSIONS_RETIREES = ['raid', 'inactive', 'artefacts'];
/** Oublie les refus des cartes retirées. */
export function noRetireesSain(){
  if(!S.daily || !S.daily.no || typeof S.daily.no !== 'object') return;
  for(const id of MISSIONS_RETIREES) delete S.daily.no['m:' + id];
  noDecouvertesSain();
}
/** Préfixe du refus d'un système de découverte : `m:discovery:1:86`. */
const NON_DECOUVERTE = 'm:discovery:';
/**
 * Le joueur a-t-il dit « Non » à ce système, il y a moins de
 * `decouverte.heuresNon` heures ?
 * @param {string} sys « g:s »
 * @param {number} now instant, en ms
 * @returns {boolean}
 */
function decouverteRefusee(sys, now){
  const t = S.daily && S.daily.no && S.daily.no[NON_DECOUVERTE + sys];
  return !!t && now - t < decouverteReglages().heuresNon * 3600e3;
}
/**
 * Oublie les « Non » de découverte échus : le système est de nouveau proposé,
 * sa ligne n'a plus rien à remettre dans les cartes mises de côté.
 * @param {number} [now] instant, en ms
 */
export function noDecouvertesSain(now = Date.now()){
  if(!S.daily || !S.daily.no || typeof S.daily.no !== 'object') return;
  for(const k of Object.keys(S.daily.no))
    if(k.startsWith(NON_DECOUVERTE) && !decouverteRefusee(k.slice(NON_DECOUVERTE.length), now)) delete S.daily.no[k];
  orionRefusSain(now);
}
/** Combien de cartes sont mises de côté en ce moment. */
function noCount(){ return Object.keys(S.daily.no).length; }
/** Le genre d'une carte, en clair. `expo` reste du passé : le plan n'en dessine
    plus, mais un vieux refus en stockage doit se nommer pour se retirer. */
const NO_NOM = {b:'Bâtiment', t:'Recherche', lf:'Forme de vie', sats:'Satellites',
  shipbuild:'Chantier spatial', def:'Défense', transfer:'Rapatriement', fleet:'Flotte',
  expo:'Expédition', m:'À faire'};
/* Le nom d'une mission absente du jour, d'après son identifiant : sans lui la
   liste affichait `night:02vp65s` ou `reequilibre:3i6muor>vevch8w`. */
const MISSION_NOM = {ralentisseur:'Ramener un vaisseau lent', 'ralentisseur-chantier':'Construire un vaisseau lent', 'creer-gt':'Construire des transporteurs', night:'Mettre à l\'abri', reequilibre:'Rééquilibrer',
  raid:'Espionner des inactifs', inactive:'Repérer des inactifs à piller', 'raid-go':'Pillage prêt',
  'boosteur-fin':'Fin du boosteur d\'énergie', 'sats-ferraille':'Satellites en trop', 'sats-marge':'Satellites', 'cargo-split':'Soute à répartir',
  'expo-trouves':'Vaisseaux trouvés en expédition', 'colo-fly':'Colonisation en route',
  'colo-eval':'Évaluer ta nouvelle colonie', 'colo-taken':'Cible de colonisation occupée', 'colo-nom':'Nommer ta colonie',
  fleetslots:'Emplacements de flotte pleins', discovery:'Missions de découverte', 'discovery-attente':'Découverte à payer',
  'orion-gain':'Récompense Orion', 'orion-envoi':'Flotte vers une mission Orion', 'orion-mission':'Mission Orion', 'orion-scan':'Scan Orion',
  artefacts:'Artefacts', merchant:'Marchand', 'chantier-lune':'Chantier de lune'};
/** « Rééquilibrer · M 79 8 → C 90 3 » : le genre d'une mission et ses
    planètes (après les deux-points, `a>b` pour un trajet), lus dans son
    identifiant. `m` : la carte du jour, qui donne sa planète à une mission
    qui ne la porte pas dans son identifiant (la tête de `night`). */
function missionCourte(id, m){
  const i = id.indexOf(':'), base = (i < 0 ? id : id.slice(0, i)).replace(/^chantier-lune-.*/, 'chantier-lune');
  const pl = (i < 0 ? [] : id.slice(i + 1).split('>')).map(planetById).filter(Boolean);
  if(!pl.length && m && S.planets[m.p]) pl.push(S.planets[m.p]);
  // Un système de découverte se nomme : la liste en garde un par « Non ».
  if(base === 'discovery' && i >= 0) return `${MISSION_NOM.discovery} · système ${id.slice(i + 1)}`;
  if(base === 'orion-mission' && i >= 0) return `${MISSION_NOM[base]} · ${id.slice(i + 1)}`;
  return [MISSION_NOM[base] || `${NO_NOM.m} · ${base}`, pl.map(planetRef).join(' → ')].filter(Boolean).join(' · ');
}
/* Leur phrase du jour redit l'itinéraire entier, chargement compris : dans
   la liste des cartes de côté, elles se nomment court même présentes, et la
   phrase passe au survol. */
const MISSION_COURTE = {night:1, reequilibre:1};
/**
 * Le nom d'une carte de côté tel que la liste l'affiche : court pour une
 * mise à l'abri ou un rééquilibrage, `noLabel` sinon.
 * @returns {string}
 */
export function noCourt(key, miss){
  const k = String(key);
  if(k.slice(0,2) !== 'm:' || !MISSION_COURTE[k.slice(2).split(':')[0]]) return noLabel(k, miss);
  return missionCourte(k.slice(2), (miss||[]).find(x=>'m:'+x.id === k));
}
/**
 * Le nom lisible d'une carte mise de côté. Sans lui la liste afficherait
 * `b:k3x9f1a:smetal`, et remettre une carte reviendrait à tirer au sort.
 * Le libellé se reconstruit depuis la clé, jamais depuis un texte rangé à
 * côté : une sauvegarde d'avant cette liste se nomme donc aussi bien, et
 * rien ne se désynchronise.
 * @param {string} key la clé rangée dans `S.daily.no`
 * @param {object[]} [miss] les missions du jour, pour les clés `m:`
 * @returns {string}
 */
export function noLabel(key, miss){
  const k = String(key);
  // Une mission ne porte que son identifiant : c'est la carte du jour qui dit
  // son texte. Absente — période passée, condition retombée — l'identifiant
  // se lit encore : son genre se nomme, et ses planètes (après les
  // deux-points, `a>b` pour un trajet) aussi.
  if(k.slice(0,2) === 'm:'){
    const m = (miss||[]).find(x=>'m:'+x.id === k);
    return m ? `${NO_NOM.m} · ${m.what}` : missionCourte(k.slice(2));
  }
  /* Une destination porte ses propres deux-points (`1:142:6`) : on découpe sur
     les deux premiers, pas sur tous. */
  const parts = k.match(/^([^:]*):([^:]*):(.*)$/);
  if(!parts) return k;
  const [, kind, pid, quoi] = parts;
  const p = pid ? planetById(pid) : null;
  /* Chaque genre a sa table : `B` et `T` partagent des clés, et chercher dans
     les deux nommerait une recherche d'après un bâtiment. */
  let nom = quoi;
  if(kind === 'b') nom = (B[quoi]||{}).n || quoi;
  else if(kind === 't') nom = (T[quoi]||{}).n || quoi;
  else if(kind === 'def') nom = quoi === 'pack' ? 'Packs du modèle (surplus)' : quoi === 'reste' ? "Reste d'un lot de défense" : (DEF[quoi] || MISSILES[quoi] || {}).n || quoi;
  else if(kind === 'shipbuild') nom = (SHIPS[quoi]||{}).n || quoi;
  else if(kind === 'lf') nom = p ? lfNom(p, quoi) : quoi;
  else if(kind === 'sats') nom = '';
  // transfer, fleet, expo : la destination se lit telle quelle.
  return [NO_NOM[kind] || kind, p ? planetRef(p) : (pid || ''), nom].filter(Boolean).join(' · ');
}
/* ---------- les cartes de lune ----------
   Une lune ne produit rien, et le plan du jour ne la sert pas : ses deux
   constats (LUNE_A_LIRE, LUNE_PROCHAIN) étaient sa seule voix, une ligne au
   bas des Conseils que personne n'ouvrait. Ils deviennent des cartes de
   Maintenant — la relecture toujours, le chantier dès que la lune peut le
   payer. Un chantier qu'elle ne paie pas reste un conseil : une carte qu'on
   ne peut pas lancer n'a rien à faire dans Maintenant. Les règles gardent la
   main : éteintes, plus de carte. */
/** Le constat de lune est-il porté par une carte de Maintenant ? */
export function luneEnCarte(c){
  if(!c || !c.vars) return false;
  if(c.regle === 'LUNE_A_LIRE') return true;
  if(c.regle !== 'LUNE_PROCHAIN' || !Array.isArray(c.vars.stock) || !Array.isArray(c.cost)) return false;
  /* La lune ne monte qu'un bâtiment à la fois : file prise, rien ne se lance
     (cas de Wilfried, 2026-12-21, phalange proposée pendant un chantier). */
  if(c.vars.occupee) return false;
  return c.cost.every((x, j) => x <= (+c.vars.stock[j] || 0));
}
/* ENH-636 : les transporteurs qu'un transport du plan fait partir de cette
   planète dans le délai de la règle restent au sol : le jeu charge là où la
   flotte décolle. */
function partentBientot(plan, i, now, delaiMs){
  const garde = {};
  for(const s of (plan && plan.sessions) || []){
    if(!(s.T - now <= delaiMs)) continue;
    for(const a of s.acts || []) if(a.kind === 'transfer' && a.p === i && !a.depuisLune)
      for(const [k, n] of Object.entries(a.ships || {})) garde[k] = (garde[k] || 0) + n;
  }
  return garde;
}
/**
 * ENH-660 : le deutérium que le garage emporte sur la lune. La flotte garée
 * repart en expédition de la lune, qui ne produit rien : sans carburant, ses
 * expéditions passaient derrière toutes les autres (ISS-658). Le Stationner
 * porte donc l'aller-retour d'autant d'expéditions que d'emplacements, vers la
 * position 16 de son système, moins ce que la lune a déjà. Borné par le
 * stock de la planète, une fois payé le vol vers la lune, et par la soute.
 * @param {object} p planète
 * @param {object} ships flotte garée
 * @param {number} volFuel carburant du Stationner
 * @param {number} now
 * @returns {number} deutérium à charger, 0 si rien
 */
function deutPourLune(p, ships, volFuel, now){
  const f = expoFleet(ships, p), c = parseC(p.coords);
  if(!f || !c) return 0;
  const fl = flight(p.coords, `${c[0]}:${c[1]}:16`, f.ships, 100);
  if(!fl) return 0;
  const voulu = Math.ceil(2*fl.fuel) * expoCap() - (+((p.lune.stock || {}).d) || 0);
  const soute = Object.entries(ships).reduce((a, [k, n]) => a + n*((shipStats(k) || {}).cargoEff || 0), 0);
  const dispo = Math.floor(stockNow(p)[2] - volFuel);
  return Math.max(0, Math.min(voulu, dispo, soute));
}
/**
 * ENH-636 : garer la flotte d'une planète vue sur sa lune (Stationner, vol
 * court), et signaler le prochain retour qui se pose sur la planète.
 * @param {object} [plan] le plan du jour, pour les transports qui partent bientôt
 * @param {number} now
 */
export function missionsQuai(plan, now){
  const out = [];
  now = now || Date.now();
  const delaiMs = regleParam('LUNE_QUAI', 'garageDelaiMin', 60) * 60e3;
  S.planets.forEach((p, i) => {
    if(!p.lune || !constatsDe(p, 'LUNE_QUAI').length) return;
    const x = quaiAGarer(p, now, partentBientot(plan, i, now, delaiMs));
    if(x){
      const fl = flight(p.coords, p.coords, x.ships, 100);
      const deut = deutPourLune(p, x.ships, fl ? fl.fuel : 0, now);
      const joueurs = x.vue.par.map(v => v.nom).filter((j, n, a) => j && a.indexOf(j) === n).join(', ') || 'un voisin';
      out.push({id:`quai:${p.id}`, q:'Flotte', rubrique:'Flotte', every:12, sev:'warn', tags:[planetRef(p)],
        what:`Gare ${shipList(x.ships)} de ${planetRef(p)} sur ${luneNomDe(p)}`,
        geste:'Garer la flotte sur la lune', vol:fl ? {dur:fl.secs, end:now + fl.secs*1000} : null,
        ships:x.ships, dest:p.coords, destLune:true, mission:4, p:i, ...(deut > 0 ? {res:[0, 0, deut]} : {}),
        why:`${planetRef(p)} est à portée de la phalange de ${joueurs} : chaque départ et chaque retour s'y voit, et une frappe peut se caler sur l'arrivée. Posée sur la lune, la flotte échappe à la phalange, pas à une sonde : la lune n'a que sa propre défense.`,
        how:[`Mission <b>Stationner</b> vers ${esc(luneNomDe(p))}${fl ? ` : ${dur(fl.secs)} de vol, ${fmt(fl.fuel)} deutérium` : ''}.`,
          'Restent sur la planète : le kit de la prochaine expédition, les grands transporteurs en réserve, ceux d\'un transport prévu dans l\'heure, et le vaisseau lent (un recycleur) qui ralentit la mise à l\'abri du soir.',
          ...(deut > 0 ? [`Emporte ${fmt(deut)} deutérium : le carburant des prochaines expéditions depuis la lune, qui n'en produit pas. Préparer le met dans les soutes.`] : [])]});
    }
    const r = retourVu(p, now, S.moves);
    if(r) out.push({id:`retour-vu:${p.id}:${Math.round(r.at/1000)}`, info:true, q:'Flotte', rubrique:'Flotte', every:3, sev:'warn', tags:[planetRef(p)],
      what:`Retour sur ${planetRef(p)} à ${formatTime(r.at)}, vu à la phalange`,
      why:`${shipList(r.ships)} se posent sur la planète, pas sur ${luneNomDe(p)} : un voisin à phalange voit l'heure d'arrivée.`,
      how:['Sois là au retour et repars dans la seconde, ou garde la flotte en l\'air.']});
  });
  return out;
}
/**
 * Le stock d'une lune rentre sur sa planète (demande de Wilfried,
 * 2026-12-21), quand le plan ne le livre pas déjà à des cibles. Transporter, pas Stationner : la flotte garée revient d'elle-
 * même sur la lune, où la phalange ne la voit pas (ENH-636). Sans
 * transporteur sur la lune, la carte y monte d'abord ceux de la planète.
 * @param {number} [now]
 * @param {object} [plan] le plan du jour, pour ses livraisons depuis une lune
 */
export function missionsLuneStock(now, plan){
  const out = [];
  now = now || Date.now();
  /* Une lune que le plan fait déjà livrer à des cibles garde son stock pour
     elles : le redescendre sur sa planète l'éloignait de ceux qui en ont
     besoin, sur une planète dont la flotte est garée sur la lune. */
  const livre = new Set();
  for(const s of (plan && plan.sessions) || []) for(const a of s.acts || []) if(a.depuisLune) livre.add(a.p);
  for(const p of S.planets || []){
    if(livre.has(S.planets.indexOf(p))) continue;
    const x = p.lune ? stockARapatrier(p, now) : null;
    if(!x) continue;
    const nomL = luneNomDe(p), st = p.lune.stock, ref = planetRef(p);
    const releve = st.at ? ` (relevé à ${formatTime(st.at)})` : '';
    const vol = `${dur(x.secs)} de vol, ${fmt(x.fuel)} deutérium`;
    if(!x.depuisLune){
      out.push({id:`lune-stock:${p.id}`, luneDe:p.id, q:'Flotte', rubrique:'Lune', every:12, sev:'info', tags:[ref],
        what:`Monte ${shipList(x.ships)} sur ${nomL} pour en ramener ${fmt(x.reste)} ressources`,
        geste:'Rapatrier le stock de la lune', vol:{dur:x.secs, end:now + x.secs*1000},
        ships:x.ships, dest:p.coords, destLune:true, mission:4, p:S.planets.indexOf(p),
        why:`${esc(nomL)} garde ${fmt(st.m)} métal et ${fmt(st.c)} cristal${releve}. Une lune ne produit rien : ce stock ne sert qu'une fois redescendu sur ${esc(ref)}, et aucun transporteur n'est posé sur la lune pour le porter.`,
        how:[`Mission <b>Stationner</b> vers ${esc(nomL)}, soutes vides : ${vol}.`, 'Une fois posés, la carte revient pour charger le stock depuis la lune.']});
      continue;
    }
    const porte = x.res[0] + x.res[1];
    out.push({id:`lune-stock:${p.id}`, luneDe:p.id, q:'Flotte', rubrique:'Lune', every:12, sev:'info', tags:[ref],
      what:`Rapatrie ${fmt(porte)} ressources de ${nomL} sur ${ref}`,
      geste:'Rapatrier le stock de la lune', vol:{dur:x.secs, end:now + x.secs*1000, retour:now + 2*x.secs*1000},
      ships:x.ships, res:x.res, soute:x.soute, dest:p.coords, destLune:false, gid:p.lune.gid, depuisLune:true, mission:3, p:S.planets.indexOf(p),
      why:`${esc(nomL)} garde ${fmt(st.m)} métal et ${fmt(st.c)} cristal${releve}. Une lune ne produit rien : ce stock ne sert qu'une fois redescendu sur ${esc(ref)}, où les convois du plan le prennent.`,
      how:[`Depuis ${esc(nomL)}, mission <b>Transporter</b> vers ${esc(ref)} avec ${shipList(x.ships)} : ${vol}. La flotte revient se poser sur la lune.`,
        'Le deutérium reste sur la lune : c\'est le carburant de ses expéditions.']
        .concat(x.reste > 0 ? [`La soute ne lève pas tout : ${fmt(x.reste)} restent sur ${esc(nomL)}, pour le vol suivant.`] : [])
        .concat((+st.d || 0) < x.fuel ? [`${esc(nomL)} n'a que ${fmt(+st.d || 0)} deutérium pour ${fmt(x.fuel)} de vol : monte-lui du carburant d'abord.`] : [])});
  }
  return out;
}
/**
 * ENH-680 : la flotte et le stock d'une lune redescendent sur sa planète.
 * Rubrique Sécurité : c'est elle que garde le mode nuit, et une lune pleine
 * est la première chose à vider avant de dormir.
 * @param {number} [now]
 */
export function missionsViderLune(now){
  const out = [];
  now = now || Date.now();
  (S.planets || []).forEach((p, i) => {
    const x = luneAVider(p, now);
    if(!x) return;
    const nomL = luneNomDe(p), ref = planetRef(p), st = p.lune.stock || {}, total = x.stock[0] + x.stock[1] + x.stock[2];
    const base = {id:`vider-lune:${p.id}`, luneDe:p.id, q:'Sécurité', rubrique:'Flotte', every:3, sev:'warn', tags:[ref], ships:x.ships, dest:p.coords, mission:4, p:i};
    const why = `Une sonde voit tout ce qui dort sur ${nomL}, et rien ne l'y défend : ${fmt(total)} ressources${st.at ? ` (relevé à ${formatTime(st.at)})` : ''}. ${ref} a ta défense, et la mise à l'abri du soir part d'elle.`;
    const trajet = `${dur(x.secs)} de vol, ${fmt(x.fuel)} deutérium`;
    const vol = {dur:x.secs, end:now + x.secs*1000};
    if(x.monter){
      out.push(Object.assign(base, {id:`vider-lune-monter:${p.id}`, destLune:true, what:`Monte ${shipList(x.ships)} sur ${nomL} pour la vider`,
        geste:'Aller vider la lune', vol, why,
        how:[`Aucun transporteur n'est posé sur ${esc(nomL)}. Mission <b>Stationner</b> vers elle, soutes vides : ${trajet}.`,
          'Une fois posés, ouvre la page Flotte de la lune : la carte revient pour tout redescendre.']}));
      return;
    }
    const porte = x.res[0] + x.res[1] + x.res[2];
    out.push(Object.assign(base, {gid:p.lune.gid, depuisLune:true, destLune:false, ...(porte > 0 ? {res:x.res} : {}),
      what:`Redescends ${shipList(x.ships)}${porte > 0 ? ` et ${fmt(porte)} ressources` : ''} de ${nomL} sur ${ref}`,
      geste:'Vider la lune', vol, why,
      how:[`Depuis ${esc(nomL)}, mission <b>Stationner</b> vers ${esc(ref)}, avec toute la flotte : ${trajet}.`,
        'Une expédition déjà partie de la lune y reviendra avec son butin : la carte ressort à son retour.']
        .concat(x.reste > 0 ? [`La soute ne lève pas tout : ${fmt(x.reste)} restent sur ${esc(nomL)}. Fais un second voyage.`] : [])
        .concat(x.manqueDeut ? [`${esc(nomL)} n'a que ${fmt(+st.d || 0)} deutérium pour ${fmt(x.fuel)} de vol : monte-lui du carburant d'abord.`] : [])}));
  });
  return out;
}
/** Les cartes de lune de l'empire, une par lune au plus. */
export function missionsLune(){
  const out = [];
  for(const p of S.planets || []){
    if(!p.lune) continue;
    const c = constatsDe(p, 'LUNE_A_LIRE').concat(constatsDe(p, 'LUNE_PROCHAIN')).find(luneEnCarte);
    if(!c) continue;
    const lire = c.regle === 'LUNE_A_LIRE';
    /* L'identifiant porte le chantier : « Fait » ne met de côté que celui-là,
       le suivant revient seul. Le pid après les deux-points, comme ailleurs. */
    out.push({id:`chantier-lune-${String(c.valeur).replace(/[^\w]/g, '')}:${p.id}`, luneDe:p.id, q:'Installations', rubrique:'Lune', every:24, sev:lire ? 'warn' : 'info',
      what:c.what, why:c.why, url:lire ? c.vars.url : c.vars.go, tags:[planetRef(p)],
      how:lire ? ['Ouvre la page Installations de la lune : le copilote y lit ses niveaux.']
        : [`Coût : ${coutTexte(c.cost)}, payé sur le stock de la lune.`, 'Lance-le depuis la page de la lune, puis « Fait ».']});
  }
  return out;
}
export function missionDone(m){
  /* Une marque périmée est une marque morte : la carte est revenue, et c'est
     tout l'intérêt de sa période. Ne poser la marque que sur une case vide
     laissait donc la carte éteinte une fois, jamais deux — le rapatriement
     d'hier gardait la place, et la flotte envoyée aujourd'hui ne pouvait plus
     rien éteindre. On regarde donc si la marque vit encore, pas si elle existe.
     Noté, pas seulement constaté : le mouvement disparaît des mouvements de
     flotte dès l'arrivée, et la carte reviendrait alors que le geste est fait.
     Un « Fait » posé ici tient le même temps qu'un « Fait » cliqué. */
  /* La journée civile ne borne que les cartes quotidiennes : une carte plus
     rare, marquée faite hier, revenait quand même à minuit — sa période ne
     servait à rien. Au-delà de 24 h, seule la durée compte. */
  /* Une mise à l'abri appartient à sa nuit. La flotte de la veille, encore
     en l'air au réveil, posait un « Fait » vers 10 h ; la journée civile le
     gardait jusqu'au soir, et la carte de la nuit suivante ne sortait plus,
     sur la planète la plus chargée. Dans la soirée, seule une marque de la
     même soirée compte. */
  const soiree = m.abri ? nuitCle(Date.now()) : null;
  const vivante = d => !!d && (Date.now() - d) < m.every*3600e3 && (m.every!==24 || new Date(d).toDateString()===new Date().toDateString())
    && (!soiree || nuitCle(d) === soiree);
  /* `fait` : la clé de la marque quand elle est plus fine que l'id (une
     découverte se marque par système). */
  const k = m.fait || m.id;
  if(!vivante(S.daily.done[k]) && flotteEnVol(m)){ S.daily.done[k] = Date.now(); save(); }
  return vivante(S.daily.done[k]); }
/** Le niveau d'Ordinateur qui ajouterait un emplacement de flotte. */
export function leverFlotte(){ return `Technologie Ordinateur ${S.tech.computer+1} ajoute un emplacement de flotte.`; }
