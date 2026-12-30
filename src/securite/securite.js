/* ---------- la sécurité ----------
   Ce qui menace une planète et ce qu'on y oppose : la mise à l'abri de la
   nuit (`fsFor`, `fleetsavePlan`, `cargoGaps`), les attaques et espionnages
   entrants lus dans le jeu (`attaquesEntrantes`, `espionnagesEntrants`), le
   coffre-fort et le transport à lancer avant l'impact (`coffreFortPour`,
   `transportSuggere`), le plan de sécurité qui les assemble
   (`planSecurite`), et le rappel de mise à l'abri (`armeRappel`).

   Module de domaine (issue #49). Le rendu (`securiteHtml`, `secuCard`…), la
   nuit et l'heure de réveil (`wakeTime`) et la projection des ressources
   (`projectResources`) restent dans app.js jusqu'à leurs étapes. Ce module
   leur emprunte encore ces noms : ce cycle-là est toléré tant qu'app.js
   existe, et rien n'y est lu au chargement. */
import { S } from '../core/etat.js';
import { planetById } from '../core/planetes.js';
import { IS_EXT } from '../core/serveur.js';
import { formatTime } from '../core/temps.js';
import { debordeTexte } from '../economie/debordements.js';
import { stockNow, production, waitFor } from '../economie/production.js';
import {
  SHIPS, parseC, distance, souteUtile, shipStats, flight, planeteEn, mouvements,
  aQuai, flotteAuSol, flotteLune
} from '../flotte/vaisseaux.js';
import { planeteVue } from './phalanges.js';
import { depensesPayables, projectResources } from '../plan/journee.js';
import { hhmmDe, wakeTime } from '../plan/nuit.js';
import { debordeA, autreCibleAvecPlace } from '../plan/surplus.js';
import { abriReglages } from '../regles/moteur.js';
import { SHIP_COST, shipReqOk, shipTime } from '../flotte/coques.js';
import { calendrier } from '../flotte/file-chantier.js';
import { luneAbrite } from '../lunes/vider.js';

/* ---------- mise à l'abri ---------- */
/* Vitesses proposées par le jeu, de la plus rapide à la plus lente. */
const FS_SPEEDS = [100,90,80,70,60,50,40,30,20,10];

/**
 * Ce qu'il faut envoyer en l'air avant de dormir.
 * Charge la planète la plus exposée dans ses transporteurs et choisit la
 * vitesse la plus rapide qui fait quand même rentrer la flotte après ton
 * réveil : plus c'est lent, plus c'est sûr, mais plus tu attends au matin.
 * @param {number} now horodatage courant
 * @returns {object|null} {from, ships, dest, mission, pct, back, fuel, load, cargo}
 */
/** Ce qu'une planète a au sol, en soute. */
function cargoCap(p){ const sol = flotteAuSol(p); return ['lc','sc'].reduce((a,k)=>a + (sol[k]||0)*shipStats(k).cargoEff, 0); }
/** Ce qui dort sur une planète, les trois ressources additionnées. */
function fsLoad(p){ const st = stockNow(p); return st[0]+st[1]+st[2]; }
/**
 * Ce qu'une mise à l'abri du soir de `p` doit emporter pour valoir son vol
 * (ENH-383) : le plus grand du plancher et de quelques heures de production.
 * @param {object} p la planète
 * @returns {number} en ressources, métal + cristal + deutérium
 */
export function seuilAbri(p){
  const {minimum, heures} = abriReglages(), pr = production(p);
  return Math.max(minimum, heures * ((pr.m || 0) + (pr.c || 0) + (pr.d || 0)));
}
/** La flotte au sol d'une planète, sans ce qu'une autre carte lui a déjà promis de prendre. */
function solSans(p, promis){
  const sol = flotteAuSol(p);
  for(const [k, n] of Object.entries(promis || {})) sol[k] = Math.max(0, (sol[k] || 0) - n);
  return sol;
}
/**
 * Les transporteurs à prendre sur cette planète pour lever `amount` de soute.
 * Les grands d'abord : moins de vaisseaux, un seul temps de vol.
 * @param {object} [promis] ce qu'une autre carte emporte déjà d'ici, par clé
 * @returns {object} {ships, cargo} — cargo plafonné par ce qui est au sol
 */
export function pickCargo(p, amount, promis){
  const ships = {}, sol = solSans(p, promis); let cargo = 0;
  for(const k of ['lc','sc']){
    const have = sol[k] || 0, unit = shipStats(k).cargoEff;
    if(!have || !unit || cargo >= amount) continue;
    const n = Math.min(have, Math.ceil((amount-cargo)/unit));
    if(n>0){ ships[k] = n; cargo += n*unit; }
  }
  return {ships, cargo};
}

/* Codes de mission du jeu, et leur nom dans le client français. */
export const FS_MISSION = {transport:3, deployment:4, expedition:15};
export const FS_MISSION_N = {transport:'Transport', deployment:'Stationner', expedition:'Expédition'};
/* La mise à l'abri du soir n'emploie plus que `transport` (ISS-505) ;
   `expedition` reste pour le bloc Expéditions. */

/**
 * Ce qu'on charge de chaque ressource quand la soute ne prend pas tout.
 *
 * Le jeu demande trois nombres, pas un total : sans eux le joueur répartit au
 * jugé, et le plus souvent il clique « tout » sur le métal, qui est ce qu'il a
 * en plus grande quantité et ce qui vaut le moins. Le deutérium passe donc en
 * premier — trois métaux au taux par défaut — puis le cristal. Le plein de la
 * flotte reste au sol : chargé, il manquerait au départ.
 * @param {number[]} st stock sur place [m, c, d]
 * @param {number} cap ce que la soute peut lever
 * @param {number} fuel deutérium que le vol coûte
 * @returns {number[]} [m, c, d] à charger
 */
export function partAbri(st, cap, fuel){
  const dispo = [st[0], st[1], Math.max(0, st[2] - fuel)], out = [0,0,0];
  let reste = cap;
  for(const j of [2,1,0]){ out[j] = Math.floor(Math.max(0, Math.min(dispo[j], reste))); reste -= out[j]; }
  return out;
}
/**
 * Les vaisseaux d'une planète qui partent à l'abri : tous ceux qui volent,
 * plus `ajout`. Les sondes restent : elles ne portent rien, et ISS-505 les a
 * sorties des vols de nuit.
 * @param {object} p la planète
 * @param {object} [ajout] des vaisseaux en plus, par clé
 * @param {object} [promis] ce qu'une autre carte emporte déjà d'ici, par clé
 * @returns {object} vaisseaux par clé
 */
function flotteQuiVole(p, ajout, promis){
  const sol = solSans(p, promis), out = {};
  for(const [k, n] of Object.entries(sol)) if(n > 0 && SHIPS[k] && k !== 'pr') out[k] = n;
  for(const [k, n] of Object.entries(ajout || {})) out[k] = (out[k] || 0) + n;
  return out;
}
/**
 * La mise à l'abri d'une seule planète, avec ce qu'elle a sur place.
 *
 * Mission STATIONNER, toute la flotte, un aller seul (ENH-617, choix de
 * Wilfried, qui remplace le Transport d'ISS-505) : la vitesse se cale pour
 * qu'elle ARRIVE après le réveil, les ressources passent la nuit en vol et
 * se posent quand le joueur est là, avec les vaisseaux. Un Stationner se
 * rappelle tant qu'il vole. Coffre-fort d'abord, sinon une autre de tes
 * planètes ; les convois du jour remettent la flotte en place.
 *
 * Sans vol qui tienne : le vol le plus long que l'empire permet, à la
 * vitesse la plus lente, marqué `court` — la carte dit qu'il se pose avant le
 * réveil. Plus d'Expédition vers la 16 (ISS-505) : le joueur n'a que trois
 * emplacements d'expédition et la carte en réclamait un par planète ; et
 * l'Espionner vers la 16, son ancien contournement, le jeu le refuse.
 *
 * ponytail: pas de champ de débris, et le départ reste la planète même quand
 * une phalange ennemie la voit (`planeteVue`, ENH-635) : le déploiement de
 * lune à lune, que le wiki met en tête, est l'objet d'ENH-637.
 */
function fsFor(p, now, wake, ajout, promis){
  /* En dessous du minimum (ENH-383), un vol coûte plus qu'il ne protège. On
     le juge sur ce que la soute emporte vraiment : une planète riche avec un
     seul petit transporteur ne mettrait à l'abri que sa soute. */
  const need = fsLoad(p), seuil = seuilAbri(p);
  if(need < seuil) return null;
  const {cargo: soute} = pickCargo(p, need, promis);
  if(!soute) return null;
  /* ENH-617 : toute la flotte décolle. Ne prendre que la soute utile laissait
     au sol le reste des transporteurs et les vaisseaux de combat, et c'est
     eux que le raid du 18 décembre a détruits. `ajout`, le ralentisseur qu'on
     essaie d'amener d'ailleurs (ralentisseursManquants). */
  /* ENH-637 : une planète vue par une phalange ennemie part de sa lune. La
     flotte et le stock y montent d'abord (Stationner, vol court), puis la
     mise à l'abri décolle de la lune : le départ ne se voit plus. En option
     depuis ENH-680. */
  const vue = p.lune && luneAbrite() && planeteVue(p).vue ? planeteVue(p) : null;
  const monte = flotteQuiVole(p, ajout, promis);
  const ships = vue ? Object.assign({}, monte) : monte;
  if(vue) for(const [k, n] of Object.entries(flotteLune(p))) if(n > 0 && SHIPS[k] && k !== 'pr') ships[k] = (ships[k] || 0) + n;
  const cargo = Object.entries(ships).reduce((a, [k, n]) => a + n*shipStats(k).cargoEff, 0);
  if(cargo < seuil) return null;
  /* Les candidats : un vol vers un coffre-fort, à défaut vers une autre de
     tes planètes. */
  let essais = [];
  const coffres = secu().vaults.map(planetById).filter(q => q && q !== p && q.coords);
  for(const q of (coffres.length ? coffres : S.planets)) if(q !== p && q.coords) essais.push({mode:'deployment', dest:q.coords, q});
  if(!essais.length) return null;
  /* Jamais une planète qu'une attaque vise, tant qu'une autre existe : ce que
     faisait l'ancien plan de la nuit (ENH-678). */
  const visees = new Set(attaquesEntrantes(now).filter(x => !x.lune).map(x => x.p.id)), calmes = essais.filter(e => !visees.has(e.q.id));
  if(calmes.length) essais = calmes;
  /* ENH-637 : depuis la lune, une destination qui ne se voit pas d'abord :
     une autre de mes lunes, puis une planète qu'aucune phalange ne voit. */
  let arriveeVue = null;
  if(vue){
    const lunes = S.planets.filter(q => q !== p && q.lune && q.coords).map(q => ({mode:'deployment', dest:q.coords, q, destLune:true}));
    const cachees = essais.filter(e => !planeteVue(e.q).vue);
    if(lunes.length) essais = lunes;
    else if(cachees.length) essais = cachees;
    else arriveeVue = [...new Set(essais.flatMap(e => planeteVue(e.q).par.map(v => v.nom)))];
  }

  /* Pour une destination donnée, plus lent veut dire plus tard : les crans qui
     tiennent forment la fin de la liste. On s'arrête donc aux trois premiers,
     ce qui borne aussi le nombre d'appels à flight(). */
  const bons = [];
  /* Ce qui doit tomber après le réveil : l'arrivée. ENH-617, choix de
     Wilfried : Stationner, un aller seul. Le Transport d'ISS-505 déchargeait
     à mi-chemin, vers 2 h, et la cargaison dormait au sol jusqu'au réveil ;
     sa flotte rentrait ensuite à vide. Stationner garde la cargaison en vol
     toute la nuit et les vaisseaux sont là au réveil, sur l'autre planète. */
  const finDe = fl => ({back:null, fin: now + fl.secs*1000});
  for(const e of essais){
    const flotte = ships;
    let pris = 0;
    for(const pct of FS_SPEEDS){
      if(pct === 100 || pris >= 3) continue;   // 100 % : le vol le plus court, donc le plus facile à chronométrer
      const fl = flight(p.coords, e.dest, flotte, pct); if(!fl) continue;
      const {back, fin} = finDe(fl);
      if(fin > wake){ bons.push({mode:e.mode, dest:e.dest, destLune:!!e.destLune, ships:flotte, pct, fl, fin, back, oneWay:true}); pris++; }
    }
  }
  /* Rien ne tient jusqu'au réveil — des planètes voisines, le cas ordinaire :
     le vol le plus long, au cran le plus lent. Il protège la première partie
     de la nuit, et la carte dit à quelle heure tout se pose. */
  if(!bons.length){
    const pct = FS_SPEEDS[FS_SPEEDS.length - 1];
    for(const e of essais){
      const fl = flight(p.coords, e.dest, ships, pct); if(!fl) continue;
      const {back, fin} = finDe(fl);
      bons.push({mode:e.mode, dest:e.dest, destLune:!!e.destLune, ships, pct, fl, fin, back, oneWay:true, court:true});
    }
    if(!bons.length) return null;
    const max = Math.max(...bons.map(x => x.fin));
    bons.splice(0, bons.length, ...bons.filter(x => x.fin === max));
  }

  /* On veut arriver le plus tôt possible APRÈS le réveil : plus tôt veut dire
     moins de matinée sans flotte, et un système proche veut dire moins de
     deutérium. Six heures de battement au-delà du réveil, sinon le « plus sûr »
     devient une flotte indisponible toute la journée. */
  const tot = x => x.fin;
  const serre = bons.filter(x=>x.fin < wake + 6*3600e3);
  const pool = serre.length ? serre : bons;
  /* Stationner décharge à l'arrivée : une planète qui n'a pas la place
     passe après celles qui l'ont — la livraison n'est pas plafonnée, la
     production si, et la mine d'arrivée resterait arrêtée au matin. */
  const stp = stockNow(p);
  for(const x of pool){
    const q = planeteEn(x.dest), ch = partAbri(stp, souteUtile(cargo, x.fl.fuel), x.fl.fuel);
    x.deborde = debordeA(q, ch, now + x.fl.secs*1000);
  }
  const dep = pool.slice().sort((a,b)=>(a.deborde.length>0)-(b.deborde.length>0) || tot(a)-tot(b));
  const depOk = dep.filter(x=>!x.deborde.length);
  const choix = depOk.length ? depOk : dep;
  // « Avoid using the same speed each time you fleetsave » : le cran change avec
  // le jour, pas à chaque rafraîchissement, sinon le plan se contredirait.
  const ch = choix[new Date(now).getDate() % Math.min(3, choix.length)];
  /* Un aller seul : le carburant ne couvre qu'un trajet. */
  if(Math.min(need, souteUtile(cargo, ch.fl.fuel)) < seuil) return null;
  const lot = {from:p, ships:ch.ships, dest:ch.dest, mission:ch.mode, oneWay:ch.oneWay, pct:ch.pct, court:!!ch.court,
          arrive: now + ch.fl.secs*1000, back: ch.back, fuel:ch.fl.fuel,
          load:need, cargo:souteUtile(cargo, ch.fl.fuel), deborde:ch.deborde || []};
  /* Le même vol, lancé à cette heure-là, se pose juste après le réveil : à
     21 h un aller de 8 h 58 se pose à 5 h 58, à 21 h 10 il tient la nuit. */
  if(ch.court) lot.partir = wake + abriReglages().margeReveil*60e3 - ch.fl.secs*1000;
  if(vue){
    const joueurs = [...new Set(vue.par.map(v => v.nom))];
    lot.lune = {gid:p.lune.gid, monte, joueurs, destLune:!!ch.destLune, arriveeVue};
    /* Aucune destination cachée : un aller rappelé à mi-nuit revient se
       poser sur la lune au réveil, invisible aux deux bouts. Il faut un aller
       au moins aussi long que la moitié de la nuit. */
    if(arriveeVue && abriReglages().rappelLune && ch.fl.secs*1000 >= (wake - now)/2)
      lot.lune.rappel = now + Math.round((wake - now)/2);
  }
  return lot;
}

/**
 * Ce qu'il faut envoyer en l'air avant de dormir, planète par planète.
 * Ne regardait que la planète la plus chargée, et n'utilisait que SES
 * vaisseaux : à force de rapatriements les transporteurs finissent stationnés
 * sur les colonies, la principale se retrouvait pleine et sans soute, et la
 * fonction rendait null — la carte du soir retombait sur un conseil général
 * pendant que la planète la plus riche passait la nuit à découvert.
 * Chaque planète part donc avec ce qu'elle a ; `rest` porte les autres lots,
 * et cargoGaps() dit où est la flotte quand elle manque.
 * @param {number} now horodatage courant
 * @param {Map<string, object>} [promis] par id de planète, les vaisseaux que
 *   les cartes Stationner du moment emportent déjà : ils ne partent pas deux fois
 * @returns {object|null} le plus gros lot protégeable, plus `rest`
 */
export function fleetsavePlan(now, promis){
  const wake = wakeTime(now);
  if(!wake) return null;
  /* Un coffre-fort reçoit les flottes, il n'envoie pas la sienne (l'ancien
     plan de la nuit le disait déjà ainsi). */
  const coffres = new Set(secu().vaults);
  const lots = S.planets.filter(p=>!coffres.has(p.id)).map(p=>fsFor(p, now, wake, null, promis && promis.get(p.id))).filter(Boolean)
    .sort((a,b)=>Math.min(b.load,b.cargo) - Math.min(a.load,a.cargo));
  if(!lots.length) return null;
  return Object.assign({}, lots[0], {rest:lots.slice(1)});
}

/* Quand le chantier spatial de `p` prend une commande (`des`, Chantier spatial
   ou Nanites en travaux : le jeu refuse d'ici là) et quand sa file est vide
   (`fin`) : une commande de plus sort après elle. */
function chantierLibre(p, now){
  const fc = p.fileChantier, t = (S.timers || []).filter(x => x && !x.done && x.end > now && x.pid === p.id);
  const max = l => Math.max(now, ...l.filter(Number.isFinite));
  const des = max(t.filter(x => x.kind === 'b' && (x.k === 'nanite' || x.k === 'shipyard')).map(x => x.end));
  return {des, fin:max([des, fc && fc.fileFin || 0].concat(calendrier(p, fc).lots.map(l => l.fin),
    t.filter(x => x.kind === 'x' && (x.k === 'shipyard' || x.queue === 'shipyard')).map(x => x.end)))};
}
/**
 * ENH-617 — les planètes dont la mise à l'abri se pose avant le réveil, et le
 * vaisseau lent qui, ajouté à leur flotte, étirerait l'aller jusqu'au matin.
 *
 * Une flotte vole à la vitesse de son vaisseau le plus lent : entre planètes
 * voisines, des grands transporteurs à 10 % se posent vers 2 h, un recycleur
 * de plus les fait arriver après le réveil. On essaie les vaisseaux du moins
 * cher au plus cher.
 *
 * ENH-754 : il se construit sur place d'abord. Le faire venir coûte un vol, du
 * deutérium et un emplacement de flotte pour un vaisseau qui repart le soir
 * même, donc à refaire. Le prêt d'une autre planète, la plus proche d'abord et
 * sans perdre le sien, reste le repli quand le chantier ne peut pas le sortir
 * à temps. Ni l'un ni l'autre : la carte de nuit dit d'en construire un.
 *
 * On juge le vol à l'heure où il partira (`depart`), pas à l'heure où la
 * question est posée : en fin d'après-midi aucun vol n'atteint le lendemain
 * matin, et la carte ne sortait qu'au rappel, trop tard pour un recycleur à
 * une heure de vol. Un départ que le joueur peut attendre avant de se coucher
 * (`partir`) n'a besoin de personne.
 * @param {number} depart quand la mise à l'abri décollera
 * @param {number} [now] horodatage courant, `depart` par défaut
 * @param {number} [couche] heure du coucher ; 0 quand il n'y a rien à attendre
 * @returns {Array<{p:object, k:string, don:object|null, route:boolean, la:number|null, avec:object|null, chantier:object|null}>}
 *   `la`, quand le ralentisseur est là ; `route`, il vole déjà ; `avec`, la
 *   mise à l'abri qu'il permet : {partir, arrive} ; `chantier`, il sort du
 *   chantier de la planète : {lance, des}, déjà dans la file ou à lancer à `des`
 */
export function ralentisseursManquants(depart, now = depart, couche = 0){
  const wake = wakeTime(depart);
  if(!wake) return [];
  const prete = new Map(), out = [];
  const cout = k => (SHIP_COST[k] || []).reduce((a, x) => a + x, 0);
  const types = Object.keys(SHIPS).filter(k => k !== 'pr' && SHIP_COST[k]).sort((a, b) => cout(a) - cout(b));
  const tient = x => !!x && (!x.court || x.partir <= couche);
  const avecLui = (p, k, la) => {
    const t = Math.max(depart, la), x = fsFor(p, t, wake, {[k]:1});
    if(!x) return null;
    if(!x.court) return {partir:t, arrive:x.arrive};
    return x.partir <= couche ? {partir:x.partir, arrive:x.partir + x.arrive - t} : null;
  };
  for(const p of S.planets){
    const fs = fsFor(p, depart, wake);
    if(!fs || tient(fs)) continue;
    const suffit = types.filter(k => tient(fsFor(p, depart, wake, {[k]:1})));
    if(!suffit.length) continue;
    /* Déjà en vol vers elle : en demander un second viderait un prêteur pour rien. */
    const vol = (S.moves || []).filter(m => m && !m.hostile && (!m.camp || m.camp === 'own') && m.ships
      && (m.ret ? m.origin === p.coords && !m.originLune : +m.mission === 4 && m.dest === p.coords && !m.destLune)
      && +m.arrival*1000 > now && +m.arrival*1000 < wake && suffit.some(k => m.ships[k] > 0))
      .sort((a, b) => a.arrival - b.arrival)[0];
    if(vol){
      const k = suffit.find(x => vol.ships[x] > 0), la = vol.arrival*1000;
      out.push({p, k, don:null, route:true, la, avec:avecLui(p, k, la), chantier:null}); continue;
    }
    /* Déjà dans la file du chantier : rien à demander, seulement à attendre. */
    const lot = calendrier(p, p.fileChantier).lots.find(l => l.piece && l.piece.cat === 'ships' && suffit.includes(l.piece.k) && l.fin > now && l.premiere < wake);
    if(lot){
      const k = lot.piece.k, la = Math.max(now, lot.premiere);
      out.push({p, k, don:null, route:false, la, avec:avecLui(p, k, la), chantier:{lance:true, des:null}}); continue;
    }
    let pris = null;
    for(const k of suffit){
      /* Un prêteur garde toujours un exemplaire : c'est lui qui tient sa propre nuit. */
      const [d] = S.planets.filter(q => q !== p && (flotteAuSol(q)[k] || 0) - (prete.get(q.id + k) || 0) >= 2)
        .map(q => ({q, fl:flight(q.coords, p.coords, {[k]:1}, 100)})).filter(x => x.fl).sort((a, b) => a.fl.secs - b.fl.secs);
      if(!d) continue;
      const la = now + d.fl.secs*1000;
      pris = {p, k, don:d.q, route:false, la, avec:avecLui(p, k, la), chantier:null}; break;
    }
    /* Sur place, tant qu'il sort avant l'heure du départ, ou pas plus tard que
       le prêt : le mode nuit lancé, tout le monde est en retard. */
    const libre = chantierLibre(p, now), limite = Math.max(depart, couche, pris ? pris.la : wake);
    for(const k of suffit){
      if(!shipReqOk(k, p)) continue;
      /* Quelques minutes de production qui manquent ne valent pas un vol. */
      const paye = now + waitFor(p, SHIP_COST[k]).sec*1000, des = Math.max(libre.des, paye);
      const la = Math.max(libre.fin, des) + shipTime(k, 1, p)*1000, avec = la <= limite ? avecLui(p, k, la) : null;
      if(avec){ pris = {p, k, don:null, route:false, la, avec, chantier:{lance:false, des}}; break; }
    }
    if(pris && pris.don) prete.set(pris.don.id + pris.k, (prete.get(pris.don.id + pris.k) || 0) + 1);
    out.push(pris || {p, k:suffit[0], don:null, route:false, la:null, avec:null, chantier:null});
  }
  return out;
}

/**
 * Les planètes dont la soute au sol ne lèvera pas ce qui dort dessus, et où
 * sont les transporteurs qui manquent. C'est l'inventaire : sans lui, « mes
 * grands transporteurs sont tous sur les colonies » reste invisible.
 * @param {{attendue:Map<string, number>, cedable:Map<string, number>}} [soir]
 *   ce que la flotte cible en dit (`soutesDuSoir`, ISS-688) : la soute en vol
 *   qui sera posée ce soir n'est pas à remplacer, et un donneur ne descend pas
 *   sous sa propre cible, sans quoi une autre carte la lui ramène.
 * @returns {Array<object>} {p, load, cargo, manque, ailleurs:[{p, dispo}]}
 */
export function cargoGaps(soir){
  /* Un donneur ne prête que son surplus : ce qu'il a en soute moins ce qu'il
     devra lever lui-même le soir. Sinon le conseil déplace le trou. */
  const dispo = S.planets.map(p=>({p, cargo:cargoCap(p), dispo:Math.min(soir ? soir.cedable.get(p.id) || 0 : Infinity, Math.max(0, cargoCap(p) - pickCargo(p, fsLoad(p)).cargo))}));
  const out = [];
  for(const {p, cargo} of dispo){
    const load = fsLoad(p);
    const manque = load - cargo - (soir ? soir.attendue.get(p.id) || 0 : 0);
    if(load < seuilAbri(p) || manque <= 0) continue;
    const libres = dispo.filter(x=>x.p!==p && x.dispo>0).sort((a,b)=>b.dispo-a.dispo);
    /* Le surplus d'un donneur ne se prête qu'une fois. Compté en entier pour
       chaque colonie, il promettait la même soute à toutes : cinq cartes
       « Ramène 1 grand transporteur de la même planète », et dès le premier
       rapatriement lancé les autres s'évanouissaient, sans que rien ne dise
       que le besoin, lui, restait. Ce qui est promis ici est donc retenu là. */
    out.push({p, load, cargo, manque, ailleurs: libres.map(x=>({p:x.p, dispo:x.dispo}))});
    if(libres[0]) libres[0].dispo = Math.max(0, libres[0].dispo - manque);
  }
  return out;
}
/* ---------- les missions qui frappent ---------- */
/** Missions qui frappent la planète visée. */
export const MISSIONS_ATTAQUE = [1, 2, 9];

/** Mes réglages de sécurité, toujours complets : une sauvegarde d'avant ne les porte pas. */
export function secu(){
  const d = {vaults:[], jours:[0,1,2,3,4,5,6]};
  const s = S.settings.secu && typeof S.settings.secu === 'object' ? S.settings.secu : {};
  const avance = +S.day.nuitAvance >= 0 ? +S.day.nuitAvance : 1;
  return {
    vaults: Array.isArray(s.vaults) ? s.vaults.filter(id => planetById(id)) : d.vaults,
    jours: Array.isArray(s.jours) ? s.jours.filter(j => Number.isInteger(j) && j >= 0 && j <= 6) : d.jours,
    /* Le rappel et le réveil n'ont qu'une source : les heures du profil (ENH-295).
       Deux champs pour la même heure finissent par se contredire — le plan de
       la nuit visait 7 h pendant que le mode nuit visait 6 h. Le rappel est
       l'instant où le mode nuit s'allume seul : le coucher, moins l'allumage.
       Une heure de rappel d'une ancienne sauvegarde ne compte plus. */
    rappel: hhmmDe(((+S.day.nightStart - avance) % 24 + 24) % 24),
    reveil: hhmmDe(S.day.nightEnd)
  };
}
/** Le prochain instant, en heure locale, où l'horloge marque `hhmm`, après `apres`. */
export function prochaineHeure(hhmm, apres){
  const [h, m] = String(hhmm).split(':').map(Number), d = new Date(apres);
  d.setHours(h, m, 0, 0);
  if(d.getTime() <= apres) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/* ---------- menaces ---------- */
/**
 * Les attaques hostiles qui visent l'une de mes planètes ou de mes lunes, la
 * plus proche d'abord. `lune` : la flotte vise la lune de `p` (ENH-400) ; une
 * lune que le relevé ne connaît pas encore se replie sur sa planète.
 */
export function attaquesEntrantes(now){
  return mouvements().filter(v => v.hostile && v.sens === 'aller' && MISSIONS_ATTAQUE.includes(v.mission) && v.arrivee > now)
    .map(v => { const p = planeteEn(v.cible.coords); return {v, p, impact: v.arrivee, lune: !!(p && p.lune && v.cible.lune)}; }).filter(x => x.p);
}
/** Les espionnages hostiles en route vers moi. */
export function espionnagesEntrants(now){
  return mouvements().filter(v => v.hostile && v.sens === 'aller' && v.mission === 6 && v.arrivee > now)
    .map(v => ({v, p: planeteEn(v.cible.coords)})).filter(x => x.p);
}

/* ---------- coffres-forts ---------- */
/**
 * Où mettre à l'abri ce qui part de `p`.
 * Le coffre-fort le plus proche, même galaxie d'abord — `distance()` seule
 * mettrait une galaxie voisine (20 000) devant un système lointain de la même
 * (jusqu'à 50 000). Jamais un coffre-fort qu'une attaque vise. Aucun d'utilisable :
 * le plus lointain, pour que la flotte reste en vol le plus longtemps.
 * Sans coffre-fort déclaré, mes autres planètes en tiennent lieu, et le plan le dit.
 * @param {Set<string>} visees ids des planètes attaquées
 * @returns {{q:object, pourquoi:string}|null}
 */
function coffreFortPour(p, visees, cargo, at){
  const c = parseC(p.coords); if(!c) return null;
  const declares = secu().vaults.map(planetById).filter(Boolean);
  const pool = (declares.length ? declares : S.planets).filter(q => q !== p && q.id !== p.id && parseC(q.coords));
  if(!pool.length) return null;
  const cle = q => { const d = parseC(q.coords); return [d[0] === c[0] ? 0 : 1, distance(c, d)]; };
  const tri = (a, b) => { const x = cle(a), y = cle(b); return x[0] - y[0] || x[1] - y[1]; };
  /* Une cargaison qui ferait déborder le coffre-fort y arrête la mine : à
     galaxie égale, celui qui a la place passe devant (debordeA). */
  /* Lu une fois par planète, pas à chaque comparaison du tri : chaque lecture
     projette le stock de la planète (ISS-548). */
  const tropDe = new Map(), trop = q => { if(!(cargo && at)) return 0; if(!tropDe.has(q)) tropDe.set(q, debordeA(q, cargo, at).length > 0 ? 1 : 0); return tropDe.get(q); };
  const sauf = pool.filter(q => !visees.has(q.id)).sort((a, b) => { const x = cle(a), y = cle(b); return x[0] - y[0] || trop(a) - trop(b) || x[1] - y[1]; });
  const sans = declares.length ? '' : ' Aucun coffre-fort déclaré (onglet Défense) : ta planète la plus proche en tient lieu.';
  if(sauf.length) return {q: sauf[0], pourquoi: (declares.length ? 'coffre-fort le plus proche' : 'planète la plus proche') + (pool.length > sauf.length ? ', les autres sont attaqués' : '') + '.' + sans};
  const loin = pool.slice().sort((a, b) => distance(c, parseC(b.coords)) - distance(c, parseC(a.coords)))[0];
  return {q: loin, pourquoi: 'Aucun coffre-fort à l\'abri : le plus lointain, pour garder la flotte en vol le plus longtemps.' + sans};
}

/** Les crans de vitesse que le jeu propose : par 5 % au Général, par 10 % sinon. */
function crans(){ const pas = S.settings.cls === 'general' ? 5 : 10, out = []; for(let v = 100; v >= pas; v -= pas) out.push(v); return out; }

/**
 * Le transport qui met à l'abri ce qui est sur `p`.
 *
 * Routine : la vitesse la plus lente qui arrive au coffre-fort au plus tard à
 * l'heure de réveil, et un départ retardé d'autant s'il reste de la marge — les
 * crans de 10 % ne tombent pas tout seuls à dix minutes près, l'heure de départ
 * si. Attaque : en Transport, la flotte revient à sa planète ; elle doit donc
 * rentrer APRÈS l'impact, dix minutes de marge.
 * @param {object} o {mode:'attaque'|'routine', now, impact, wake, visees}
 */
export function transportSuggere(p, o){
  /* ENH-400 : depuis la lune, ses vaisseaux et son stock (une lune ne produit
     rien : le stock lu tient jusqu'à l'impact). */
  const lune = o.lune && p.lune ? p.lune : null;
  const ships = lune ? Object.fromEntries(Object.entries(lune.ships || {}).filter(([, n]) => n > 0)) : aQuai(p);
  if(!Object.keys(ships).length) return null;
  const stockDe = () => lune ? stockLune(p) : projectResources(p, o.now);
  const soute0 = Object.entries(ships).reduce((a, [k, n]) => a + n*shipStats(k).cargoEff, 0);
  const vise = partAbri(stockDe(), soute0, 0);
  const dest = coffreFortPour(p, o.visees || new Set(), vise, o.mode === 'attaque' ? o.impact : o.wake); if(!dest) return null;
  /* La nuit, Stationner (ENH-617, choix de Wilfried) : un aller seul, la
     cargaison reste en vol jusqu'à l'arrivée. Face à une attaque, Transport :
     la flotte doit revenir d'elle-même une fois l'impact passé. */
  const mission = o.mode === 'attaque' ? 3 : 4, trajets = mission === 3 ? 2 : 1;
  const now = o.now, vols = crans().map(pct => ({pct, fl: flight(p.coords, dest.q.coords, ships, pct)})).filter(x => x.fl);
  if(!vols.length) return null;
  let choix = null, depart = now, note = '', departMax = null;
  if(o.mode === 'attaque'){
    const apres = o.impact + 10*60e3;
    /* Le dernier départ sûr : la flotte doit avoir quitté la planète avant
       l'impact, avec la marge de rules.json pour le clic et le chargement. */
    departMax = o.impact - abriReglages().margeDepart*60e3;
    choix = vols.find(x => now + 2*x.fl.secs*1000 >= apres);
    if(!choix){ choix = vols[vols.length - 1]; depart = apres - 2*choix.fl.secs*1000;
      note = `Pars à ${formatTime(depart)} au plus tôt : plus tôt, la flotte rentrerait avant l'impact.`; }
  } else {
    const W = o.wake;
    const tient = vols.filter(x => now + x.fl.secs*1000 <= W);
    if(tient.length){ choix = tient[tient.length - 1]; const d = W - choix.fl.secs*1000; if(d - now > 10*60e3){ depart = d; note = `Pars à ${formatTime(depart)} : à ${choix.pct} % la flotte se pose à ton réveil.`; } }
    else { choix = vols[0]; note = 'Même à 100 % la flotte arrive après ton réveil.'; }
  }
  const fuel = choix.fl.fuel * trajets;
  const soute = Object.entries(ships).reduce((a, [k, n]) => a + n*shipStats(k).cargoEff, 0);
  const st = stockDe();
  const charge = partAbri(st, souteUtile(soute, fuel), fuel);
  /* Les grands transporteurs qu'il faudrait pour tout lever, arrondis au-dessus :
     la flotte part entière, mais ce chiffre dit si la soute suffit. */
  const lc = shipStats('lc').cargoEff, total = st[0] + st[1] + Math.max(0, st[2] - fuel);
  const gt = lc > 0 ? Math.ceil(total / lc) : 0;
  const arrivee = depart + choix.fl.secs*1000;
  /* Le transport dépose sa cargaison au coffre-fort : s'il le fait déborder,
     la carte le dit avant l'envoi, avec une planète qui a la place. */
  const deborde = debordeA(dest.q, charge, arrivee);
  if(deborde.length){
    const alt = autreCibleAvecPlace(p, charge, arrivee, [dest.q].concat(S.planets.filter(q => (o.visees || new Set()).has(q.id))));
    note = [note, debordeTexte(dest.q.name, deborde), alt ? `Autre cible avec la place : ${alt.name}.` : ''].filter(Boolean).join(' ');
  }
  return {p, pi: S.planets.indexOf(p), lune: !!lune, gid: lune ? lune.gid : null, departMax, ships, dest: dest.q, pourquoi: dest.pourquoi, deborde, mission, missionNom: mission === 4 ? 'Stationner' : 'Transport',
    pct: choix.pct, depart, arrivee, retour: trajets === 2 ? arrivee + choix.fl.secs*1000 : null, fuel, charge, soute, gt, note,
    resteSol: st.map((x, j) => Math.max(0, x - charge[j] - (j === 2 ? fuel : 0)))};
}

/**
 * Ce qui se dépense tout de suite sur `p` : les conseils finançables
 * maintenant du plan, puis ce que le stock paie encore, triés par montant.
 * Le stock ne paie pas tout à la fois : on garde ceux qui tiennent ensemble.
 */
function depensesAttaque(p, acts){
  const st = projectResources(p, Date.now()), out = [], vus = new Set();
  const pi = S.planets.indexOf(p);
  /* `k`, `lvl` et `id` suivent : le bouton Ouvrir mène à la case (commandeUrl). */
  const garde = a => ({what: a.what, cost: a.cost, kind: a.kind, k: a.k, lvl: a.lvl, id: a.id, ships: a.ships, n: a.n, p: pi});
  const cands = (acts || []).filter(a => a.p === pi && a.cost && !['fleet', 'expo'].includes(a.kind)).map(garde)
    .concat([0, 1, 2].flatMap(j => depensesPayables(p, j, st)).map(garde));
  cands.sort((a, b) => (b.cost[0] + b.cost[1] + b.cost[2]) - (a.cost[0] + a.cost[1] + a.cost[2]));
  const reste = st.slice();
  for(const c of cands){
    if(vus.has(c.what) || !c.cost.every((x, j) => x <= reste[j] + 1e-6)) continue;
    vus.add(c.what); c.cost.forEach((x, j) => reste[j] -= x); out.push(c);
    if(out.length >= 6) break;
  }
  return out;
}

/** Mes flottes qui se posent sur `p` entre `de` et `a` (ms) ; sur sa lune
    seule, ou sa planète seule, quand `lune` est dit (ENH-400). */
function convoisVers(p, de, a, lune){
  return mouvements().filter(v => !v.hostile && v.pose === p.coords && v.arrivee >= de && v.arrivee <= a
    && (lune == null || (v.sens === 'retour' ? v.origine.lune : v.cible.lune) === lune));
}
/** Le stock d'une lune, [m, c, d] : elle ne produit rien, le dernier relevé fait foi. */
function stockLune(p){
  const s = (p.lune && p.lune.stock) || {};
  return [+s.m || 0, +s.c || 0, +s.d || 0];
}

/**
 * Le plan de sécurité face à une attaque : une entrée par planète visée,
 * compte à rebours, ressources exposées à l'impact, de quoi dépenser, la
 * flotte à sortir, les convois qui arriveraient dans la bataille.
 *
 * La nuit n'est plus ici (ENH-678) : son plan « routine » choisissait une autre
 * destination que les cartes du soir (`fleetsavePlan`), sur neuf planètes sur
 * neuf. Une seule mise à l'abri se calcule désormais.
 * @param {'attaque'} kind
 * @param {number} now
 * @param {Array} [acts] les conseils finançables maintenant du plan
 */
export function planSecurite(kind, now, acts){
  /* Une lune attaquée laisse sa planète servir d'abri aux autres (ENH-400). */
  const att = attaquesEntrantes(now), visees = new Set(att.filter(x => !x.lune).map(x => x.p.id));
  if(kind !== 'attaque') return [];
  /* Une carte par cible : la planète et sa lune sont deux cibles. */
  const cle = a => a.p.id + (a.lune ? ':lune' : ''), par = new Map();
  for(const a of att){ const e = par.get(cle(a)); if(!e || a.impact < e.impact) par.set(cle(a), a); }
  return [...par.values()].sort((a, b) => a.impact - b.impact).map(a => ({
    p: a.p, lune: a.lune, impact: a.impact, groupee: a.v.mission === 2, nb: att.filter(x => cle(x) === cle(a)).length,
    expose: a.lune ? stockLune(a.p) : projectResources(a.p, a.impact),
    vaisseaux: a.lune ? Object.assign({}, a.p.lune.ships || {}) : aQuai(a.p),
    /* Les constructions du plan sont celles de la planète : rien à dépenser sur la lune. */
    depenses: a.lune ? [] : depensesAttaque(a.p, acts),
    transport: transportSuggere(a.p, {mode: 'attaque', now, impact: a.impact, visees, lune: a.lune}),
    aRisque: convoisVers(a.p, now, a.impact + 10*60e3, a.lune)
  }));
}

/* ---------- le rappel de mise à l'abri ---------- */
/** Le badge du rappel est-il allumé ? Lu dans le stockage par `boot`, tenu à jour par l'écoute plus bas. */
export let FS_RAPPEL_ON = null;
/** Le seul moyen, hors de ce module, de changer FS_RAPPEL_ON : un import ne se réassigne pas. */
export function poseRappel(v){ FS_RAPPEL_ON = v; }
export function fsRappelActif(){ return !!(FS_RAPPEL_ON && Date.now() - (+FS_RAPPEL_ON.at || 0) < 24*3600e3); }
/** Le joueur a ouvert le plan : le badge s'éteint. */
export function fsRappelVu(){
  if(!FS_RAPPEL_ON) return;
  FS_RAPPEL_ON = null;
  if(IS_EXT) try{ chrome.storage.local.remove('fsRappelOn'); }catch(e){}
}
/**
 * Pose l'alarme du rappel, à l'heure choisie, chaque jour. Le service worker la
 * fait sonner panneau fermé et ne retient que les jours actifs, qu'on lui
 * recopie avec la durée de la nuit (`nuitMs`, du rappel au réveil) : il ne lit
 * pas les réglages du panneau. Aucun jour actif : pas d'alarme.
 */
export function armeRappel(){
  if(!IS_EXT || typeof chrome === 'undefined' || !chrome.alarms) return;
  const c = secu();
  const min = t => { const [h, m] = t.split(':').map(Number); return h*60 + m; };
  const nuitMs = (min(c.reveil) - min(c.rappel) + 1440) % 1440 * 60e3;
  try{ chrome.storage.local.set({fsRappelCfg: {jours: c.jours, rappel: c.rappel, nuitMs}}); }catch(e){}
  if(!c.jours.length){ chrome.alarms.clear('fsRappel'); return; }
  chrome.alarms.create('fsRappel', {when: prochaineHeure(c.rappel, Date.now()), periodInMinutes: 1440});
}
