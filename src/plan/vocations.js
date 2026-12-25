/* ---------- la vocation d'une planète ----------
   Ce que chaque planète produit le mieux selon son terrain (`terrainRates`,
   `vocations`, `vocWhy`), ce qui manque à l'empire (`besoinEmpire`), et
   les mines et foreuses qui rapportent le plus vite au prix de cet empire
   (`rankUpgrades`).

   Module du plan du jour (issue #49). Ce module emprunte encore à app.js
   la production et les stocks : ce cycle-là est toléré tant qu'app.js
   existe, et rien n'y est lu au chargement. */
import {
  B, levelCost, crawlerMax, CRAWLER_COST, CRAWLER_ENERGY, POS_BONUS_M, POS_BONUS_C
} from '../core/formules.js';
import { REGLES } from '../regles/fichier.js';
import { buildTime } from '../core/serveur.js';
import { mse, production, planeteDurable, boostPct, energieForeuse } from '../economie/production.js';
import { shipReqOk, shipTime } from '../flotte/coques.js';
import { S } from '../core/etat.js';
import { planetRef } from '../core/format.js';
import { parseC } from '../flotte/vaisseaux.js';
import { goulot } from './goulot.js';
import { tenueEnCours } from '../core/tenue.js';
/**
 * Ce que vaut une ressource à la marge, pour cet empire-là, par rapport à son cours.
 *
 * Le ratio d'échange dit ce qu'une ressource vaut AU TROC. Lu comme des
 * quantités, il dit donc aussi le mélange qu'il faudrait produire pour n'avoir
 * jamais à troquer. Un empire qui produit plus que sa part de métal n'en tire
 * pas le prix du livre : il l'empile dans un hangar, ou il le brade. Un niveau
 * de mine se juge sur ce que la ressource vaut ici, pas sur son cours.
 *
 * Bornes à 0,5 et 2 : un écart de mélange corrige un classement, il ne le
 * retourne pas. Sans elles, une planète sans synthétiseur ferait valoir son
 * deutérium cent fois son métal et toutes les cartes diraient « deutérium ».
 * @returns {number[]} trois facteurs, 1 chacun quand le mélange est sur sa cible
 *
 * ponytail: relu à chaque appel de `rankUpgrades`, donc O(planètes²) sur une
 * journée simulée — 19 ms à 54 ms pour douze planètes. Sans mémo parce que les
 * niveaux bougent PENDANT la simulation et qu'un mélange figé en tête de
 * journée mentirait le soir. À passer en paramètre depuis les appelants si le
 * panneau devient lent.
 */
export function besoinEmpire(){
  const t = tenueEnCours();
  if(t){
    if(!t.w) t.w = besoinCalcule();
    return t.w.slice();
  }
  return besoinCalcule();
}
function besoinCalcule(){
  const r = S.settings.ratio, som = r[0]+r[1]+r[2], P = [0,0,0];
  for(const p of S.planets){ const pr = production(p); P[0]+=pr.m; P[1]+=pr.c; P[2]+=pr.d; }
  /* Un deutérium net négatif — la fusion en brûle plus que le synthétiseur n'en
     sort — n'est pas une part nulle : c'est le manque le plus franc qui soit,
     donc le facteur haut. */
  const tot = P.reduce((a,x)=>a+Math.max(0,x), 0);
  if(!(tot > 0)) return [1,1,1];
  const w = P.map((x,i) => x > 0 ? Math.min(Math.max((r[i]/som)/(x/tot), .5), 2) : 2);
  /* ENH-352 : le mélange ne voit ni le stock ni ce que les priorités
     attendent. La ressource qui les retient prend la borne haute, quel que
     soit son mélange : ce sont ses mines qui passent devant. */
  const g = goulot(P);
  if(g) w[g.k] = 2;
  return w;
}
/** Comme `mse`, mais au prix que ces ressources ont pour cet empire-là. */
export function mseW(m,c,d,w){ const r=S.settings.ratio; return m*w[0] + c*w[1]*r[0]/r[1] + d*w[2]*r[0]/r[2]; }

/* ---------- la vocation d'une planète ---------- */
/* Ce que le sol d'une planète lui donne de mieux ne se choisit pas : il se
   lit. Et il ne se lit qu'en comparant les planètes entre elles. Comparer les
   trois ressources d'une même planète ne dirait rien d'utile — au taux 3:2:1
   le deutérium l'emporte presque partout, et les quinze planètes seraient
   « deutérium ». Ce que le joueur cherche est une place dans son empire : LA
   planète à cristal. */
/* Niveau commun des trois mines pour la lecture de terrain. La valeur n'a pas
   d'importance tant qu'elle est la même partout et qu'elle n'est pas nulle :
   à zéro, les trois taux de deutérium valent zéro et il n'y a plus rien à
   classer. */
const TERRAIN_LVL = 20;
/**
 * Ce que le sol d'une planète donne, à niveaux égaux et sans bridage.
 * Tout ce qui n'est pas le sol est neutralisé : la centrale de fusion, dont la
 * consommation est retranchée du deutérium et qui se construit ; les foreuses
 * et les satellites, qui se construisent aussi ; et le bonus de forme de vie,
 * un forfait lu sur le jeu qui périme au bout de sept jours — le laisser
 * entrer ferait changer une vocation toute seule le jour de la péremption.
 * Il sort en privant la copie de son `gid`, la clé par laquelle `prodOf` le
 * retrouve.
 * @param {object} p planète
 * @returns {{m:number, c:number, d:number}|null} null quand les coordonnées ne
 *   se lisent pas : l'inconnu se dit, il ne se devine pas.
 */
function terrainRates(p){
  if(!p || !parseC(p.coords)) return null;
  const nu = Object.assign({}, p, {gid:null, crawlers:0, sats:0, eAdj:0, pAdj:null, boostE:null});
  const ov = {metal:TERRAIN_LVL, crystal:TERRAIN_LVL, deut:TERRAIN_LVL, fusion:0, crawlers:0, solar:p.b.solar};
  /* Assez de centrales pour que rien ne soit bridé : un terrain se mesure à
     plein régime, sinon il dirait l'énergie posée plutôt que le sol. Même
     boucle bornée que rankUpgrades. */
  let pr = production(nu, ov), garde = 0;
  while(pr.factor < 1 && garde++ < 200){ ov.solar++; pr = production(nu, ov); }
  return {m:pr.m, c:pr.c, d:pr.d};
}
export const VOC_KEYS = ['metal', 'crystal', 'deut'];
const VOC_RATE = {metal:'m', crystal:'c', deut:'d'};
export const VOC_NOM = {metal:'Métal', crystal:'Cristal', deut:'Deutérium'};
/** La raison d'une vocation, en clair. Une vocation sans raison ne se conteste
    pas, donc ne se croit pas — et une raison doit rester vraie : pas de compte
    de planètes, qui laisserait dehors celles dont on ne sait rien, et pas de
    superlatif pour une seule quand deux le partagent.
    @param {object} p la planète
    @param {string} k la ressource
    @param {object[]} tenants toutes les planètes premières sur cette ressource */
function vocWhy(p, k, tenants){
  const pos = (parseC(p.coords) || [])[2] || 0;
  if(k === 'deut'){
    const autres = tenants.filter(x => x !== p);
    return `${p.tmax} °C, la plus froide de ton empire`
      + (autres.length ? ` à égalité avec ${autres.map(planetRef).join(', ')}` : '');
  }
  const b = (k === 'metal' ? POS_BONUS_M : POS_BONUS_C)[pos] || 0;
  return b ? `position ${pos}, +${Math.round(b*100)} % de ${k === 'metal' ? 'métal' : 'cristal'}`
           : `position ${pos}`;
}
/**
 * Quelle planète est première de l'empire sur quelle ressource.
 * Une ressource sur laquelle toutes les planètes se valent ne donne de
 * vocation à personne : rien ne les distingue, et en désigner une au hasard
 * donnerait une raison fausse. Une planète peut n'être première nulle part, ou
 * première sur deux ressources — les deux sont des informations vraies. Un
 * empire d'une seule planète comparable n'a rien à comparer.
 * @returns {object} par id de planète : {keys:string[], why:string}
 */
/* Le dernier classement et ce dont il dépend (2026-12-10). Une journée
   simulée le redemandait plus de deux mille fois — neuf planètes, chacune
   une boucle de `production` —, soit le dixième de chaque clic sur la
   sauvegarde de Wilfried. Le résultat ne dépend que du sol : les niveaux qui
   montent pendant la simulation n'y entrent pas (mines fixées à
   TERRAIN_LVL, fusion, foreuses et satellites à zéro, centrales ajoutées
   jusqu'au plein régime). La clé garde le reste de ce que `production` lit
   au niveau de l'empire. */
let vocTenu = null;
function vocCle(){
  return JSON.stringify([S.planets.map(p => [p.id, p.coords, p.tmax, p.name]), S.settings, S.tech]);
}
export function vocations(){
  /* Sous `sousTenue`, même la clé (un JSON du sol) ne se refait pas. */
  const tenue = tenueEnCours();
  if(tenue){
    if(!tenue.voc) tenue.voc = vocTenue();
    return vocCopie(tenue.voc);
  }
  return vocTenue();
}
function vocTenue(){
  let cle = null;
  try{ cle = vocCle(); }catch(e){}
  if(cle !== null && vocTenu && vocTenu.cle === cle) return vocCopie(vocTenu.out);
  const out = vocCalcule();
  if(cle !== null) vocTenu = {cle, out: vocCopie(out)};
  return out;
}
/* Une copie : un appelant qui toucherait au résultat ne doit pas fausser le suivant. */
const vocCopie = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, {keys:[...v.keys], why:v.why}]));
function vocCalcule(){
  const out = {}, lus = [];
  for(const p of S.planets){
    const r = terrainRates(p);
    if(r) lus.push({p, r});
    else out[p.id] = {keys:[], why:'vocation inconnue'};
  }
  if(lus.length < 2) return out;
  const tenants = {};
  for(const k of VOC_KEYS){
    const f = VOC_RATE[k], vals = lus.map(x => x.r[f]);
    const max = Math.max(...vals), min = Math.min(...vals);
    /* Pas de dispersion, pas de vocation : POS_BONUS_C ne couvre que les
       positions 1 à 3, donc un empire sans planète en 1, 2 ou 3 n'a pas de
       planète à cristal, et le copilote le dit au lieu d'en sacrer une. */
    if(!(max - min > Math.abs(max)*1e-9)) continue;
    tenants[k] = lus.filter(x => x.r[f] === max).map(x => x.p);
    for(const q of tenants[k]) (out[q.id] || (out[q.id] = {keys:[], why:''})).keys.push(k);
  }
  for(const x of lus){
    const e = out[x.p.id];
    if(e) e.why = e.keys.map(k => vocWhy(x.p, k, tenants[k])).join(' · ');
  }
  return out;
}
/** La ressource d'une position, planète ou destination encore vide. */
export function groupeDePosition(pos){
  const finC = Math.max(...Object.keys(POS_BONUS_C).map(Number));
  const finM = Math.max(...Object.keys(POS_BONUS_M).map(Number));
  return pos <= finC ? 'crystal' : pos > finM ? 'deut' : 'metal';
}
/**
 * La spécialité de chaque planète (ENH-353), par sa position (ENH-436) :
 * les positions à bonus de cristal (POS_BONUS_C) sont « à cristal », celles
 * au-delà de la bande à bonus de métal (POS_BONUS_M) « à deutérium », car
 * plus froides, et le reste « à métal ». La première version comparait le sol
 * au meilleur de l'empire : une colonie plus froide sortait alors une planète
 * en 11 du deutérium, alors qu'un joueur en tient plusieurs de 11 à 15 pour
 * ça. La position ne bouge pas, le groupe non plus.
 * @returns {Object<string,string>} par id de planète : 'metal', 'crystal' ou
 *   'deut' ; une planète sans coordonnées lisibles n'en reçoit pas.
 */
export function specialites(){
  const out = {};
  for(const p of S.planets){
    const pos = (parseC(p.coords) || [])[2];
    if(!pos) continue;
    out[p.id] = groupeDePosition(pos);
  }
  return out;
}
/**
 * Le groupe de ressource de chaque planète (ENH-436) : celui que le joueur a
 * choisi dans Réglages, sinon celui de sa position. Un joueur peut tenir une
 * planète pour autre chose que ce que dit sa position : il garde le dernier
 * mot, à l'affichage comme dans le plan (ENH-464).
 * @returns {Object<string,string>} id local de planète → 'metal' | 'crystal' | 'deut'
 */
export function groupesPlanetes(){
  const out = specialites(), choix = (S.settings && S.settings.grpPl) || {};
  for(const p of S.planets) if(VOC_NOM[choix[p.id]]) out[p.id] = choix[p.id];
  return out;
}
/**
 * Les réglages des foreuses, lus dans `foreuses` de rules.json (ENH-301).
 * `reserveMinesN` : combien de prochains niveaux de mine gardent leur énergie
 * avant que les foreuses y puisent. `energieSure` : les foreuses ne comptent
 * que l'énergie sans satellites, même autorisés. Une valeur illisible reprend
 * celle de l'issue.
 */
/**
 * ISS-650 : l'âge maximal, en heures, de l'énergie relue dans le jeu pour
 * qu'une carte de foreuses sorte (`foreuses.energieLueMaxH` de rules.json).
 * Le calage d'énergie ne suit pas une forme de vie montée depuis : passé cet
 * âge, l'énergie libre calculée peut être fausse de plusieurs centaines.
 */
export function foreusesEnergieLueMaxH(){
  const v = REGLES.foreuses && REGLES.foreuses.energieLueMaxH;
  return Number.isFinite(+v) && v !== '' && v !== null && +v > 0 ? +v : 2;
}
export function foreusesReglages(){
  const r = REGLES.foreuses && typeof REGLES.foreuses === 'object' ? REGLES.foreuses : {};
  const n = r.reserveMinesN;
  return {
    reserveMinesN: n != null && n !== '' && Number.isInteger(+n) && +n >= 0 && +n <= 3 ? +n : 2,
    energieSure: typeof r.energieSure === 'boolean' ? r.energieSure : true,
  };
}

/**
 * ISS-672 : la part du temps restant d'un boosteur dans laquelle des foreuses
 * doivent s'être remboursées (`foreuses.boosteurAmorti` de rules.json).
 */
export function boosteurAmorti(){
  const v = +(REGLES.foreuses || {}).boosteurAmorti;
  return v > 0 && v <= 1 ? v : 0.8;
}
/**
 * ISS-672 : les foreuses qu'un boosteur d'énergie paie avant de s'éteindre.
 * L'énergie est celle du moment, sans les satellites et une fois gardée celle
 * des prochaines mines.
 * @param {object} p la planète du moment, boosteur compris
 * @returns {object|null} une entrée du classement, ou null
 */
function foreusesBoosteur(p, have, cmax, reserve, w){
  if(!boostPct(p)) return null;
  const avec = production(p), sans = production(Object.assign({}, p, {sats:0})), parE = energieForeuse(p);
  const eLibre = Math.floor(sans.eProd - sans.eCons - reserve);
  const n = Math.min(cmax - have, Math.floor(Math.max(0, eLibre) / parE));
  if(n < 1) return null;
  const pr = production(p, {crawlers:have + n}), cost = CRAWLER_COST.map(x => x * n), time = shipTime('crawl', n, p);
  const gain = mse(pr.m, pr.c, pr.d) - mse(avec.m, avec.c, avec.d), payback = gain > 0 ? mse(...cost) / gain : Infinity;
  if(!(payback + time / 3600 <= (p.boostE.fin - Date.now()) / 36e5 * boosteurAmorti())) return null;
  const gW = mseW(pr.m, pr.c, pr.d, w) - mseW(avec.m, avec.c, avec.d, w);
  return {key:'crawl', n, lvl:have + n, extraSolar:0, cost, gain, payback, score:gW > 0 ? mseW(...cost, w) / gW : Infinity,
    eLibre, garde:Math.max(0, Math.ceil(avec.eProd - sans.eProd + reserve)), parE, time, boost:p.boostE.fin};
}
/**
 * ISS-672 : une mine que le boosteur porte tout de suite, sa centrale montant
 * derrière. Une seule centrale de retard au plus, et seulement si la planète a
 * le temps de la payer et de la bâtir avant la fin du boosteur : sinon la
 * centrale passe d'abord, comme sans boosteur.
 * @param {object} p planète du moment
 * @param {object} u entrée de `rankUpgrades`
 * @param {number} [t] l'instant, maintenant par défaut
 * @returns {{solar:number, fin:number}|null}
 */
export function mineSurBoost(p, u, t){
  const at = t == null ? Date.now() : t;
  if(!u || u.extraSolar !== 1 || !B[u.key] || !boostPct(p, at)) return null;
  const pr = production(p, {[u.key]:u.lvl, boost:boostPct(p, at)});
  if(pr.factor < 1) return null;
  const lvl = p.b.solar + 1, r = [pr.m, pr.c, pr.d];
  const paie = Math.max(0, ...levelCost(B.solar, lvl).map((x, j) => x > 0 ? (r[j] > 0 ? x / r[j] : Infinity) : 0));
  const h = paie + (buildTime(u.key, u.lvl, p) + buildTime('solar', lvl, p)) / 3600;
  return h <= (p.boostE.fin - at) / 36e5 ? {solar:lvl, fin:p.boostE.fin} : null;
}

/** Les prochains niveaux de mine et les foreuses d'une planète, du plus vite amorti au plus lent.
    @param {object} p planète
    @param {number[]} [besoin] `besoinEmpire()` déjà calculé, pour un appelant
      qui classe plusieurs fois sans que l'empire bouge entre-temps */
export function rankUpgrades(p, besoin){
  /* ISS-672 : les mines se classent sans le boosteur d'énergie, centrale
     comprise dans leur prix. `reel` garde la planète du moment : c'est elle
     qui porte les foreuses du boosteur. */
  const reel = p;
  p = planeteDurable(p);
  const base = production(p), baseV = mse(base.m, base.c, base.d), out=[];
  /* Deux lectures du même pas. `payback` reste au cours du ratio : c'est le
     chiffre que la carte affiche et que le joueur peut refaire de tête, et il
     ne doit pas bouger parce qu'une autre planète a monté une mine. `score`
     est le même calcul au prix que ces ressources ont dans CET empire, et
     c'est lui qui classe. Les séparer est tout l'objet : le classement suit
     le besoin, l'affichage reste vérifiable. */
  const w = besoin || besoinEmpire(), baseW = mseW(base.m, base.c, base.d, w);
  const scoreOf = (pr, cost, gain) => {
    const g = mseW(pr.m, pr.c, pr.d, w) - baseW;
    return (gain > 0 && g > 0) ? mseW(...cost, w)/g : Infinity;
  };
  const pousse = (o, pr) => { o.payback = o.gain > 0 ? mse(...o.cost)/o.gain : Infinity; o.score = scoreOf(pr, o.cost, o.gain); out.push(o); };
  for(const k of ['metal','crystal','deut']){
    const ov = {[k]:p.b[k]+1}; let cost = levelCost(B[k], p.b[k]+1), extra=0;
    let pr = production(p, ov);
    while(pr.factor<1 && extra<15){ extra++; ov.solar = p.b.solar+extra; const sc=levelCost(B.solar, p.b.solar+extra); cost=cost.map((x,i)=>x+sc[i]); pr=production(p,ov); }
    const gain = mse(pr.m,pr.c,pr.d)-baseV;
    pousse({key:k, lvl:p.b[k]+1, extraSolar:extra, cost, gain, eCons:pr.eCons-base.eCons, time:buildTime(k,p.b[k]+1,p)}, pr);
  }
  if(base.factor<1){
    const pr = production(p,{solar:p.b.solar+1}), cost=levelCost(B.solar,p.b.solar+1), gain=mse(pr.m,pr.c,pr.d)-baseV;
    pousse({key:'solar', lvl:p.b.solar+1, extraSolar:0, cost, gain, time:buildTime('solar',p.b.solar+1,p)}, pr);
  }
  /* Les foreuses sont une dépense productive comme une autre : elles se classent
     par amortissement, à côté des mines. Mais elles ne rapportent qu'en
     ressources dépensées, et le point d'énergie y rend quinze fois moins qu'à
     une mine (ENH-301) : elles ne prennent que l'énergie SÛRE (sans les
     satellites, qu'un raid emporte, même autorisés) qui reste une fois réservée
     celle des prochains niveaux de mine. */
  const cmax = crawlerMax(p.b.metal, p.b.crystal, p.b.deut), have = reel.crawlers||0;
  /* ISS-650 : une énergie relue il y a longtemps ne justifie pas de foreuse.
     Sans date (sauvegarde d'avant), le calcul reste celui d'ENH-301. */
  const energieVieille = Number.isFinite(p.energyAt) && Date.now() - p.energyAt > foreusesEnergieLueMaxH() * 36e5;
  /* ISS-672 : objets de la planète relus trop tôt pour savoir si un boosteur a
     été allumé depuis. Jamais relus (page Empire fermée au joueur), le calcul
     reste celui d'avant. */
  const boostLu = reel.boostE && reel.boostE.at;
  const objetsVieux = Number.isFinite(boostLu) && Date.now() - boostLu > foreusesEnergieLueMaxH() * 36e5;
  if(have < cmax && !energieVieille && !objetsVieux && shipReqOk('crawl', p)){
    const rg = foreusesReglages();
    const sure = rg.energieSure ? production(Object.assign({}, p, {sats:0})) : base;
    const reserve = out.filter(u => ['metal','crystal','deut'].includes(u.key) && u.score < Infinity)
      .sort((a,b) => a.score-b.score).slice(0, rg.reserveMinesN)
      .reduce((a, u) => a + Math.max(0, u.eCons), 0);
    const eLibre = Math.floor(sure.eProd - sure.eCons - reserve);
    const parForeuse = energieForeuse(p);
    const n = Math.min(cmax-have, Math.ceil(cmax/10), Math.floor(Math.max(0, eLibre) / parForeuse) - (have - (p.crawlers||0)));
    /* ISS-672 (choix de Wilfried) : pendant un boosteur, des foreuses de plus
       sur son énergie, tant qu'elles se remboursent avant sa fin. Pas de
       plafond par lot : chaque jour d'attente leur retire du temps. */
    const surBoost = foreusesBoosteur(reel, have, cmax, reserve, w);
    if(surBoost && surBoost.n > n) out.push(surBoost);
    else if(n >= 1){
      const ov = {crawlers:(p.crawlers||0)+n}; let cost = CRAWLER_COST.map(x=>x*n), extra = 0;
      let pr = production(p, ov);
      // Comme pour une mine, la centrale qu'elles obligent à monter fait partie de leur prix.
      while(pr.factor<1 && extra<15){ extra++; ov.solar = p.b.solar+extra; const sc=levelCost(B.solar, p.b.solar+extra); cost=cost.map((x,i)=>x+sc[i]); pr=production(p,ov); }
      const gain = mse(pr.m,pr.c,pr.d)-baseV;
      /* ISS-650 : ce que la planète garde d'énergie voyage avec la carte, pour
         que la page du jeu borne le nombre sur l'énergie qu'elle affiche. */
      const garde = Math.max(0, Math.ceil(base.eProd - sure.eProd + production(reel).eBoost + reserve));
      pousse({key:'crawl', n, lvl:have+n, extraSolar:extra, cost, gain, eLibre, garde, parE:parForeuse, time:shipTime('crawl', n, p)}, pr);
    }
  }
  return out.sort((a,b)=>a.score-b.score);
}
