/* ---------- le palier d'une cible d'installation (ENH-70) ----------
   Une cible « Robots 10 » posée sur une planète à Robots 6 se payait niveau
   par niveau : un rapatriement pour Robots 7, un autre pour Robots 8, quatre
   emplacements de flotte et quatre trajets de deutérium là où un seul convoi
   suffisait. Ce module chiffre le palier entier et choisit qui l'apporte ;
   `simulateDay` pose ensuite les cartes. Rien ici ne lit l'état : tout arrive
   en arguments, pour que le calcul se vérifie sans simulation. */

import { B, rangeCost } from '../core/formules.js';
import { expoRes, expoFleet, kitsReserves } from '../flotte/expeditions.js';
import { shipStats, flotteAuSol, flotteLune, mouvements, planeteEn } from '../flotte/vaisseaux.js';
import { S } from '../core/etat.js';
import { regleParam, convoiSeuils } from '../regles/moteur.js';
import { mse } from '../economie/production.js';

/** Les deux façons de livrer une cible, au choix du joueur (Réglages › Profil et plan du jour). */
export const LIVRAISON = {palier:'Le palier entier, jusqu\'au niveau visé', niveau:'Le niveau suivant seulement'};
/** Le mode de livraison, `palier` quand rien ou n'importe quoi d'autre n'est écrit. */
/* ENH-461 : le menu est parti. Le 2026-12-11, Wilfried a choisi le niveau
   suivant : un palier entier (Nanites 1 → 4) partait surtout en métal, le
   seul que l'empire avait à donner, et ce métal dormait à quai pendant que
   le niveau suivant attendait son cristal. Le mode `palier` reste dans
   `palierDe` et `besoinPalier`, mais plus rien ne le choisit. */
export function livraisonMode(){ return 'niveau'; }

/**
 * Ce qu'il reste à payer de la cible : du niveau en cours jusqu'au niveau visé.
 * Un niveau déjà en chantier est payé : le palier repart du suivant, sans quoi
 * le convoi porterait deux fois le même niveau.
 * @param {number} actuel niveau construit
 * @param {boolean} enChantier le niveau suivant est en construction
 * @param {string} k bâtiment
 * @param {number} vise niveau visé par le joueur (ou le prérequis du moment)
 * @param {'palier'|'niveau'} mode
 * @returns {{k:string, de:number, a:number, vise:number, cost:number[]}|null} null quand il ne reste rien
 */
export function palierDe(actuel, enChantier, k, vise, mode){
  const de = (actuel || 0) + (enChantier ? 1 : 0);
  if(!B[k] || !(vise > de)) return null;
  const a = mode === 'niveau' ? de + 1 : vise;
  return {k, de, a, vise, cost:rangeCost(B[k], de, a)};
}

/**
 * Le manque à livrer, ressource par ressource : le coût du palier moins ce que
 * la destination a déjà de libre, ce qui est en route vers elle, et ce qu'elle
 * produira d'ici l'arrivée. En mode palier, plafonné à ce que ses hangars
 * peuvent loger : une livraison n'est pas plafonnée par le jeu, mais ce qui
 * dépasse arrête la mine.
 * @param {number[]} cost coût du palier
 * @param {number[]} libre stock libre de la destination
 * @param {number[]} enRoute cargaisons déjà en vol vers elle
 * @param {number[]} prodH production horaire de la destination
 * @param {number} heures délai jusqu'à l'arrivée
 * @param {number[]|null} cap capacité des hangars, null pour ne pas plafonner
 * @returns {{besoin:number[], plafond:number[]}} `plafond` : les ressources rabotées
 */
export function besoinPalier(cost, libre, enRoute, prodH, heures, cap){
  const besoin = [0, 0, 0], plafond = [];
  for(let j = 0; j < 3; j++){
    const deja = Math.max(0, libre[j]) + (enRoute[j] || 0) + Math.max(0, prodH[j] || 0) * heures;
    besoin[j] = Math.max(0, Math.ceil(cost[j] - deja));
    if(cap && besoin[j] > 0){
      const place = Math.max(0, Math.floor(cap[j] - deja));
      if(besoin[j] > place){ besoin[j] = place; plafond.push(j); }
    }
  }
  return {besoin, plafond};
}

/** Ce qu'une source apporte d'un besoin : sa part libre, rabotée à sa soute. */
function partDe(c, besoin){
  const x = besoin.map((b, j) => Math.max(0, Math.min(b, c.libre[j])));
  const s = x[0] + x[1] + x[2];
  if(s <= c.soute || s <= 0) return x;
  const k = c.soute / s;
  return x.map(v => Math.floor(v * k));
}
const sommeDe = x => x[0] + x[1] + x[2];

/**
 * Qui apporte le palier : le moins de convois possible, le deutérium ensuite.
 * 1. Une source qui couvre seule tout le besoin, la plus proche, puis la moins
 *    chère en carburant.
 * 2. Sinon deux au plus : la paire qui couvre le plus (au ratio du joueur), à
 *    couverture égale le moins de carburant ; la plus grosse part en premier.
 * 3. ENH-589 : avec `max` au-dessus de deux (« Une cible à la fois »), ce qui
 *    manque encore après la meilleure paire se prend source par source, la
 *    plus grosse part d'abord, la plus proche à égalité.
 * @param {number[]} besoin
 * @param {{q:object, libre:number[], soute:number, dist:number, fuel:number}[]} cands
 * @param {(x:number[])=>number} valeur la valeur d'une cargaison, en équivalent métal
 * @param {number} [max] le nombre de sources au plus, 2 par défaut
 * @returns {{q:object, charge:number[]}[]} vide quand personne n'apporte rien
 */
export function choisirSources(besoin, cands, valeur, max = 2){
  const deux = choisirDeux(besoin, cands, valeur);
  if(!(max > 2) || !deux.length) return deux;
  const out = deux.slice();
  let reste = besoin.map((b, j) => b - out.reduce((t, s) => t + s.charge[j], 0));
  while(out.length < max && sommeDe(reste.map(x => Math.max(0, x))) > 0){
    const pris = new Set(out.map(s => s.q));
    const suite = cands.filter(c => !pris.has(c.q)).map(c => ({c, charge:partDe(c, reste.map(x => Math.max(0, x)))}))
      .filter(x => sommeDe(x.charge) > 0)
      .sort((a, b) => valeur(b.charge) - valeur(a.charge) || a.c.dist - b.c.dist)[0];
    if(!suite) break;
    out.push({q:suite.c.q, charge:suite.charge});
    reste = reste.map((x, j) => x - suite.charge[j]);
  }
  return out;
}
function choisirDeux(besoin, cands, valeur){
  if(!(sommeDe(besoin) > 0)) return [];
  const seules = cands.filter(c => c.soute >= sommeDe(besoin) && besoin.every((b, j) => c.libre[j] >= b))
    .sort((a, b) => a.dist - b.dist || a.fuel - b.fuel);
  if(seules.length) return [{q:seules[0].q, charge:besoin.slice()}];
  let mieux = null;
  const essai = (liste, fuel) => {
    const v = valeur(liste.reduce((t, s) => t.map((x, j) => x + s.charge[j]), [0, 0, 0]));
    if(v <= 0) return;
    /* Un convoi de moins vaut mieux qu'un peu plus de cargaison : la paire ne
       l'emporte sur une source seule que si elle apporte réellement plus. */
    if(!mieux || v > mieux.v + 1e-6 || (Math.abs(v - mieux.v) <= 1e-6 && (liste.length < mieux.liste.length || (liste.length === mieux.liste.length && fuel < mieux.fuel)))) mieux = {v, fuel, liste};
  };
  for(const a of cands){
    const pa = partDe(a, besoin);
    essai([{q:a.q, charge:pa}], a.fuel);
    for(const b of cands){
      if(b === a) continue;
      const pb = partDe(b, besoin.map((x, j) => x - pa[j]));
      if(!(sommeDe(pb) > 0)) continue;
      const liste = [{q:a.q, charge:pa}, {q:b.q, charge:pb}].sort((x, y) => valeur(y.charge) - valeur(x.charge));
      essai(liste, a.fuel + b.fuel);
    }
  }
  return mieux ? mieux.liste.filter(s => sommeDe(s.charge) > 0) : [];
}

/* Les transporteurs d'une source, partagés avec les ressources en trop (#44, #46). */
/**
 * Les transporteurs que `p` peut prêter : ni la réserve de GT (expoRes), ni le
 * kit d'expédition. ENH-562 : le plan et Ressources en trop donnent le kit de
 * l'expédition qui partira vraiment d'elle (`kitsReserves`, ou les départs
 * simulés), `null` si aucune ne part d'elle. Sans kit donné, celui qu'elle
 * composerait, comme avant : garder un kit partout bloquait les convois.
 * @param {object} p la planète
 * @param {object|null} [kit] les vaisseaux gardés pour son expédition
 * @returns {{lc:number, sc:number}}
 */
export function flotteLibre(p, kit){
  const sol = flotteAuSol(p), sh = {lc:sol.lc || 0, sc:sol.sc || 0};
  sh.lc = Math.max(0, sh.lc - expoRes(p));
  if(kit === undefined){ const f = expoFleet(sol, p); kit = f && f.ships; }
  if(kit) for(const k of ['lc', 'sc']) sh[k] = Math.max(0, sh[k] - (kit[k] || 0));
  return sh;
}
/**
 * La soute de l'empire qui sert les convois, au sol et en vol (ISS-695) : une
 * colonie que son convoi vient de vider retrouve ses transporteurs au retour,
 * elle n'en manque pas. Comme `flotteLibre`, elle laisse de côté la réserve de
 * GT de chaque planète et les expéditions, parties ou à partir : ces
 * vaisseaux-là ne livrent rien.
 * @param {number} now horodatage courant
 * @returns {number} unités de soute
 */
export function souteDesConvois(now){
  const kits = kitsReserves(now), par = new Map(), porte = (p, ships, sens = 1) => {
    const o = par.get(p) || {lc:0, sc:0};
    for(const k of ['lc', 'sc']) o[k] = Math.max(0, o[k] + sens * (+(ships || {})[k] || 0));
    par.set(p, o);
  };
  for(const p of S.planets){ porte(p, flotteAuSol(p, now)); porte(p, flotteLune(p, now)); }
  for(const v of mouvements()){
    if(v.hostile || v.camp !== 'own' || v.arrivee <= now || v.mission === 15) continue;
    // Un aller dont le retour est affiché est la même flotte : elle se compte au retour.
    if(v.sens === 'aller' && v.retour) continue;
    const p = planeteEn(v.sens === 'retour' || v.mission !== 4 ? v.origine.coords : v.cible.coords);
    if(p) porte(p, v.vaisseaux);
  }
  let t = 0;
  for(const [p, o] of par){
    porte(p, {lc:expoRes(p)}, -1); porte(p, kits.get(p.id), -1);
    t += o.lc * shipStats('lc').cargoEff + o.sc * shipStats('sc').cargoEff;
  }
  return t;
}
/** Les transporteurs libres pour lever `amount`, les grands d'abord. */
export function soutePour(libres, amount){
  const ships = {};
  let cargo = 0;
  for(const k of ['lc', 'sc']){
    const u = shipStats(k).cargoEff, n = Math.min(libres[k] || 0, u ? Math.ceil(Math.max(0, amount - cargo) / u) : 0);
    if(n > 0){ ships[k] = n; cargo += n * u; }
  }
  return ships;
}
/**
 * Le moins qu'un transfert vaille : sous ce tonnage, le vol coûte plus
 * d'attention qu'il ne rend. Réglable depuis ENH-136
 * (`RES_STORAGE_FULL.transfertMin`).
 * @returns {number}
 */
export function surplusMin(){ return regleParam('RES_STORAGE_FULL', 'transfertMin', 5000); }

/**
 * ENH-341 : un convoi vaut-il le vol ? Le même plancher pour toutes les cartes
 * de transport que pour le rapatriement : assez de cargaison (équivalent
 * métal au ratio du joueur), et un carburant qui n'en mange pas une part trop
 * grosse. Des convois de palier de 11 k de métal passaient sous le seul
 * `surplusMin`, pour ce que la production de la destination paie en minutes.
 * @param {number[]} charge la cargaison
 * @param {number} carbu le deutérium du vol
 * @returns {boolean}
 */
export function convoiVaut(charge, carbu){
  const s = convoiSeuils(), v = mse(...charge.map(x => +x || 0));
  return v >= s.min && (+carbu || 0) <= s.carburant * v;
}

/**
 * La place qu'un convoi de palier peut remplir dans les hangars de la
 * destination : juste sous le seuil de « Stockage plein ». Rempli jusqu'à la
 * capacité, le convoi que le plan conseille faisait sonner « bientôt plein »
 * sur sa propre livraison (ISS-135).
 * @param {number[]} cap capacité des hangars
 * @returns {number[]}
 */
export function placePalier(cap){
  const seuil = regleParam('RES_STORAGE_FULL', 'seuil', .98);
  return cap.map(c => Math.max(0, Math.floor(c * seuil) - 1));
}
