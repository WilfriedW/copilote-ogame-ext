/* ---------- ce que la page du jeu reçoit ----------
   Le panneau publie pour la page du jeu ce qu'elle ne sait pas calculer : la
   tournée des autres planètes (`tourData`), les donneurs d'un convoi
   (`donorsOf`), le bandeau et la colonne du plan (`bandData`, `colonneData`),
   l'apparence (`pushLook`) et le tout en un objet (`gameSkin`). La page
   n'affiche que des marquages : elle ne clique et n'envoie rien.

   Vue de l'issue #49 : `gameSkin` lit l'habillage du panneau. */
import { S } from '../core/etat.js';
import { convoiSeuils } from '../regles/moteur.js';
import { fmt, planetRef, PLANET_COLORS, planetHue } from '../core/format.js';
import { B, levelCost, energieRequise } from '../core/formules.js';
import { IS_EXT } from '../core/serveur.js';
import { formatTime } from '../core/temps.js';
import { production, stockNow } from '../economie/production.js';
import { shipStats, flight, SHIPS, shipList } from '../flotte/vaisseaux.js';
import { SHIP_COST } from '../flotte/coques.js';
import { SAT_COST, CRAWLER_COST } from '../core/formules.js';
import { flotteCible, venteQuiTient } from '../flotte/cible.js';
import { modeMineur, mineurReglages } from '../flotte/surplus.js';
import { lfCost } from '../formes-de-vie/formes-de-vie.js';
import { choixTechnoData } from '../formes-de-vie/choix-techno.js';
import { defPlan, DEF } from '../defense/defense.js';
import { commandeUrl, missionGo, BUILD_ID, planHints, chantierHints, prioHints, SHIP_ID } from '../jeu/liens.js';
import { habillage } from './navigation.js';
import { ordreListeJeu } from './ordre-planetes.js';
import { livraisonsEnRoute, flottesEnRoute } from '../plan/livraisons.js';
/**
 * Ce que la page du jeu doit savoir des autres planètes pour proposer une
 * tournée : leur nom, le niveau de chaque tuile, le prix du niveau suivant, la
 * fin de leur file et leur stock. Rangé par planète du jeu, comme les indices :
 * une planète que le jeu n'a pas encore nommée n'a pas d'identifiant à mettre
 * dans un lien, donc elle n'est pas d'une tournée.
 * La fin de file est publiée telle quelle, passée ou non : c'est la page qui la
 * compare à l'instant où le joueur la regarde.
 * @returns {object} { [planetId]: { n, b, cost, bq, lfq, st } }
 */
export function tourData(){
  const out = {};
  const fin = (p, q) => (S.timers || []).reduce((a,t)=> t.queue===q && t.pid===p.id && !t.done && t.end>a ? t.end : a, 0);
  // ISS-309 : l'Usine de nanites qui monte tient aussi la file des bâtiments de forme de vie.
  const nanites = p => (S.timers || []).reduce((a,t)=> t.kind==='b' && t.k==='nanite' && t.pid===p.id && !t.done && t.end>a ? t.end : a, 0);
  for(const p of S.planets){
    // même garde que pour les relevés de production : « __proto__ » & co ne
    // sont jamais une planète du jeu
    if(!/^\d+$/.test(String(p.gid || ''))) continue;
    const b = {}, cost = {}, ce = {};
    /* Le jeu nomme toutes les planètes dès la première page lue, mais ne dit
       les niveaux que de celle qu'on regarde : les autres sont à zéro par
       défaut. Publier ce zéro enverrait monter ce qui est peut-être au niveau
       huit. Tant que rien n'a été lu ni saisi, cette planète n'a pas de niveau
       à donner — la page sait le dire. */
    if(!p.bNeuve) for(const k of Object.keys(B)){
      const id = BUILD_ID[k];
      if(!id) continue; // une clé de B sans tuile du jeu : rien à montrer
      b[id] = p.b[k] || 0;
      cost[id] = levelCost(B[k], b[id] + 1);
      const e = energieRequise(B[k], b[id] + 1);
      if(e) ce[id] = e;
    }
    for(const [id, v] of Object.entries(p.lf || {})){
      const lvl = (v && v.lvl) || 0;
      b[id] = lvl;
      /* Un prix de forme de vie ne s'invente pas : il se lit sur le jeu. Un
         prix estimé reste au panneau, qui l'étiquette — une pastille qui
         grise sur une estimation ferait manquer ce qui ne manque pas. */
      const c = lfCost(v, lvl + 1);
      if(c && c.src === 'lu') cost[id] = c.cost;
    }
    /* ISS-209, ISS-226 : le seuil d'énergie se compare à la production de la
       planète (écart lu dans le jeu compris, #144), pas à son bilan. */
    out[p.gid] = {n: planetRef(p), b, cost, ce, ep: Math.round(production(p).eProd), bq: fin(p, 'building'), lfq: Math.max(fin(p, 'lfbuilding'), nanites(p)), lfn: nanites(p),
                  lfr: fin(p, 'lfresearch'),
                  // ISS-367 : la file des bâtiments de forme de vie tient aussi Robots et Nanites.
                  lfb: fin(p, 'lfbuilding'), at: Date.now(),
                  st: stockNow(p).map(x=>Math.round(x))};
  }
  return out;
}
/**
 * Qui peut livrer cette planète, et en combien de temps. La production locale
 * n'est pas la seule sortie : une autre planète qui a déjà le stock et des
 * transporteurs arrive souvent avant, et une livraison ignore le hangar.
 * Le temps de vol ne dépend que du vaisseau le plus lent, donc deux durées
 * suffisent — la page choisit la flotte selon ce qui manque.
 * Une mission part toujours de là où sont les vaisseaux : la colonie qui a le
 * stock n'a presque jamais de transporteur à quai, et il faut d'abord les y
 * amener à vide. C'est le cas courant, pas l'exception, donc ce vol-là compte
 * dans la durée annoncée.
 * ponytail: les vaisseaux datent de la dernière visite de leur planète, et le
 * deutérium du vol n'est pas déduit ; ajouter si ça trompe à l'usage.
 * ISS-372 : `st` est ce que la planète peut donner (`dispo` du plan : son
 * stock, moins ce que la connexion lance et ce que ses chantiers prévus et
 * ses priorités gardent), plus son stock brut. Sans plan, le stock brut.
 * @param {object} [dispo] { [id planète]: [m, c, d] }, du plan du jour
 * @returns {object} { [gid destination, planète ou lune]: [{n, st, lc, sc, sec, out, base, cp, vers, mission, t?}] }
 */
export function donorsOf(dispo){
  const cargoOf = p => { const sh = p.ships || {}; return (sh.lc||0)*25000 + (sh.sc||0)*5000; };
  const base = S.planets.reduce((a,p)=>(cargoOf(p) > (a ? cargoOf(a) : 0) ? p : a), null);
  if(!base || !base.coords || !cargoOf(base)) return {};
  const out = {};
  /* ENH-238 : une lune se fait livrer comme une planète. Elle n'est pas dans
     `S.planets` (ENH-184) : on la décrit par sa planète — mêmes coordonnées,
     son gid à elle — et le jeu la vise avec `type=3`. Sa propre planète est
     une donneuse comme les autres, à quelques secondes de vol. */
  const cibles = [];
  for(const p of S.planets){
    cibles.push({gid:p.gid, coords:p.coords, p});
    if(p.lune && p.lune.gid) cibles.push({gid:p.lune.gid, coords:p.coords, p:null, lune:true});
  }
  for(const dst of cibles){
    if(!dst.gid || !dst.coords) continue;
    const list = [];
    for(const src of S.planets){
      if(src === dst.p || !src.coords) continue;
      const sh = src.ships || {}, own = (sh.lc||0) + (sh.sc||0) > 0;
      const from = own ? src : base;
      if(from === src && !own) continue;
      const f = from.ships || {};
      const vol = (a, b, k) => { const x = flight(a, b, {[k]:1}, 100); return x ? x.secs : 0; };
      /* Le carburant d'un vaisseau pour la livraison. Il voyage dans la soute :
         sans lui, la page comptait juste assez de transporteurs pour la charge,
         et le jeu rognait les ressources du formulaire de ce qu'il fallait
         pour voler. */
      const plein = k => { const x = flight(src.coords, dst.coords, {[k]:1}, 100); return x ? x.fuel : 0; };
      // `cp` et la destination décrivent le premier trajet à faire : la
      // livraison elle-même quand les vaisseaux sont déjà sur place, sinon
      // l'aller à vide qui les y amène. Le jeu remplit son formulaire à
      // partir de là ; le second trajet se lance depuis la planète donneuse,
      // une fois les vaisseaux posés.
      const libre = dispo && Array.isArray(dispo[src.id]) ? dispo[src.id] : null;
      list.push({n:src.name, st:libre ? libre.slice() : stockNow(src).map(Math.floor), lc:f.lc||0, sc:f.sc||0,
        sec:[vol(src.coords, dst.coords, 'lc'), vol(src.coords, dst.coords, 'sc')],
        f:[plein('lc'), plein('sc')],
        out:own ? [0,0] : [vol(from.coords, src.coords, 'lc'), vol(from.coords, src.coords, 'sc')],
        base:own ? null : from.name,
        cp:from.gid || null, vers:own ? dst.coords : src.coords, mission:own ? 3 : 4,
        // l'aller à vide se pose sur la planète qui donne : seule la livraison vise la lune
        ...(own && dst.lune ? {t:3} : {})});
    }
    if(list.length) out[dst.gid] = list;
  }
  return out;
}
/**
 * ENH-275 — ce que le modèle de défense demande encore à chaque planète, case
 * par case du jeu. La page Défense ne donne que le coût d'une pièce ; le lot
 * qui manque pour tenir le modèle (au sol et en file comptés) ne se sait
 * qu'ici. Une pièce bloquée par ses prérequis n'est pas publiée : le jeu
 * refuserait de la construire, la faire livrer ne servirait à rien.
 * @returns {object} { [gid]: { nom, cases: { [case]: { n, cible, au } } } }
 */
export function defLots(){
  const out = {};
  const caseDe = Object.fromEntries(Object.entries(OG_DEF).map(([id, k])=>[k, id]));
  for(const p of S.planets){
    if(!/^\d+$/.test(String(p.gid || ''))) continue;
    const d = defPlan(p);
    if(!d) continue;
    const cases = {};
    for(const l of d.lignes) if(l.manque > 0 && l.ok && caseDe[l.k]) cases[caseDe[l.k]] = {n:l.manque, cible:l.cible, au:l.n + l.file};
    if(Object.keys(cases).length) out[p.gid] = {nom:d.nom, cases};
  }
  return out;
}
/**
 * Ce que la page du jeu doit afficher de notre part : les repères, les débits
 * de chaque planète, de quoi annoncer une livraison, et si le joueur a demandé
 * qu'on allège sa mise en page.
 * @param {object[]} acts actions de la session en cours
 * @param {object[]} [missions] missions du jour restantes
 * @param {object[]} [waits] ce que le plan attend faute de ressources
 * @param {object} [plan] simulateDay() : ses livraisons en vol, et `dispo`, ce que chaque planète peut donner
 * @returns {object} charge utile pour le script de page
 */
/**
 * Ce que le copilote a à dire sur chaque page du jeu, rangé par composant.
 * Le panneau est déjà à côté du joueur : répéter ses minuteurs et ses alertes
 * en bas de page ne lui apprend rien. Ce qu'il ne peut pas dire, c'est ce qui
 * se fait **ici**, sur la page ouverte — et c'est ce que la bande porte.
 * Le rangement se lit dans les liens que le plan produit déjà : une action qui
 * ouvre `component=defenses` est une action de la page Défense. Rien à tenir à
 * jour quand une action nouvelle apparaît.
 * Ce que le plan ne peut pas encore payer compte autant que ce qu'il lance :
 * un empire dont rien n'est payable n'a aucune action lançable, et la bande
 * serait vide partout. Ces lignes-là se grisent et portent leur date.
 * @param {object[]} acts actions de la session en cours
 * @param {object[]} [missions] missions du jour restantes
 * @param {object[]} [waits] ce que le plan attend faute de ressources
 * @returns {object} { pages: { [composant]: [{what, ou, quand, why, url, gris}] } }
 */
export function bandData(acts, missions, waits){
  const pages = {};
  const pose = (url, what, ou, why, quand, gris) => {
    const c = /[?&]component=([a-z]+)/.exec(url || '');
    if(!c || !what) return;
    const l = pages[c[1]] = pages[c[1]] || [];
    // quatre lignes au plus : au-delà, la bande redevient une liste à lire
    if(l.length < 4) l.push({what, ou: ou || '', quand: quand || '', why: why || '', url,
      gris: !!gris, pc: ou ? planetHue(ou) : null});
  };
  const RES_B = ['métal', 'cristal', 'deutérium'];
  const manque = w => (w.miss || []).map((x,j)=>x>0 ? `${fmt(Math.ceil(x))} ${RES_B[j]}` : '').filter(Boolean).join(' · ');
  // le lançable d'abord, l'attendu ensuite : c'est l'ordre dans lequel on agit
  for(const a of acts || []) pose(commandeUrl(a), a.what, (a.q || '').split(' · ')[1], a.why);
  for(const m of (missions || []).filter(x=>!x.info)) pose(missionGo(m), m.what, (m.tags || [])[0], m.why);
  for(const w of waits || []){
    const m = manque(w);
    pose(commandeUrl(w), w.what, (w.q || '').split(' · ')[1], m ? 'Il manque ' + m : '',
      isFinite(w.eta) ? 'vers ' + formatTime(Date.now() + w.eta*1000) : 'à faire livrer', true);
  }
  return {pages};
}
/* ISS-548 : la bande du jeu (une quarantaine de ko) se publiait à chaque
   dessin d'Aujourd'hui, et chaque onglet du jeu ouvert la recevait et se
   repeignait. D'un dessin à l'autre, seul le stock projeté de la tournée
   bouge le plus souvent : la page le compare à l'instant, quelques secondes
   d'écart ne changent rien. On ne republie donc que si le reste a changé,
   ou après SKIN_TENU_MS. Ce n'est pas un réglage du jeu, seulement la
   mécanique de la publication. */
const SKIN_TENU_MS = 30e3;
let skinPublie = null;
/**
 * Écrit la bande du jeu si elle dit autre chose que la dernière publiée.
 * @param {object} skin ce que gameSkin compose
 * @param {number} now
 * @returns {boolean} écrite ou non
 */
export function publieSkin(skin, now){
  /* Le stock projeté et son heure seuls : une file qui se remplit (bq, lfq)
     change aussi la tournée, et celle-là se republie tout de suite. */
  const tour = Object.fromEntries(Object.entries(skin.tour || {}).map(([g, e]) => [g, Object.assign({}, e, {st: null, at: null})]));
  const sans = JSON.stringify(Object.assign({}, skin, {tour}));
  if(skinPublie && skinPublie.sans === sans && now - skinPublie.at < SKIN_TENU_MS) return false;
  chrome.storage.local.set({skin});
  skinPublie = {sans, at: now};
  return true;
}

/* La surcouche entière se recalcule avec le plan, sur Aujourd'hui. Mais deux
   réglages ne changent que l'allure de la page du jeu : les attendre là-bas
   laissait croire qu'ils ne marchaient pas. On republie donc ces deux champs
   seuls, sans toucher au reste de ce que la page a déjà. */
export function pushLook(){
  if(!IS_EXT) return;
  // la bande republiée ici n'est plus celle que publieSkin croit en place
  skinPublie = null;
  try{ chrome.storage.local.get('skin', v => chrome.storage.local.set({
    skin: Object.assign({}, (v && v.skin) || {}, {lean: !!S.settings.lean, noshop: !!S.settings.noshop, large: !!S.settings.large,
      peau: !!S.settings.peau, clair: !!S.settings.clair, panneau: habillage(), ordrePl: ordreListeJeu(), ici: S.settings.iciPl !== false})
  })); }catch(e){}
}
/* Ce que le panneau sait, mis à plat pour la colonne de droite de la page :
   les mêmes lignes qu'Aujourd'hui, sans leur mise en page. La bande, elle,
   range par page ; ici on garde l'ordre du plan — le lançable d'abord. */
export function colonneData(acts, missions, waits){
  const l = [];
  const RES_B = ['métal', 'cristal', 'deutérium'];
  const manque = w => (w.miss || []).map((x,j)=>x>0 ? `${fmt(Math.ceil(x))} ${RES_B[j]}` : '').filter(Boolean).join(' · ');
  const pose = (url, what, ou, why, quand, gris) => {
    // douze lignes au plus : au-delà, la colonne redevient une liste à lire
    if(!what || l.length >= 12) return;
    l.push({what, ou: ou || '', quand: quand || '', why: why || '', url: url || '',
      gris: !!gris, pc: ou ? planetHue(ou) : null});
  };
  for(const a of acts || []) pose(commandeUrl(a), a.what, (a.q || '').split(' · ')[1], a.why);
  for(const m of (missions || []).filter(x=>!x.info)) pose(missionGo(m), m.what, (m.tags || [])[0], m.why);
  for(const w of waits || []){
    const m = manque(w);
    pose(commandeUrl(w), w.what, (w.q || '').split(' · ')[1], m ? 'Il manque ' + m : '',
      isFinite(w.eta) ? 'vers ' + formatTime(Date.now() + w.eta*1000) : 'à faire livrer', true);
  }
  return l;
}
/* Ce que la page Ferrailleur ne dit qu'après coup : un lot trop gros pour
   les hangars est refusé sans dire de combien (demande de Wilfried,
   2026-12-03). Le panneau publie de quoi le chiffrer avant le clic : le prix
   de chaque coque, le taux de base, la capacité des hangars de chaque planète
   et, quand il en conseille une, la vente du plan. Tout est indexé par
   identifiant du jeu, la seule chose que la page connaisse. */
export function ferrailleData(missions, now){
  const couts = {}, noms = {}, ids = Object.assign({}, SHIP_ID, {sat:'212', crawl:'217'});
  for(const [k, id] of Object.entries(ids)){
    const c = k === 'sat' ? SAT_COST : k === 'crawl' ? CRAWLER_COST : SHIP_COST[k];
    if(c) couts[id] = c.slice(0, 3);
    noms[id] = k === 'sat' ? 'Satellite solaire' : k === 'crawl' ? 'Foreuse' : SHIPS[k] ? SHIPS[k].n : k;
  }
  // l'onglet Installations de défense se vend aussi
  for(const [id, k] of Object.entries(OG_DEF)) if(DEF[k]){ couts[id] = DEF[k].c.slice(0, 3); noms[id] = DEF[k].n; }
  const caps = {}, vente = {};
  for(const p of S.planets) if(p.gid) caps[p.gid] = production(p).cap;
  const vend = (p, k, n) => {
    if(!p || !p.gid || !ids[k] || !(n > 0)) return;
    const v = vente[p.gid] = vente[p.gid] || {};
    v[ids[k]] = (v[ids[k]] || 0) + n;
  };
  if(modeMineur()){
    const r = flotteCible(now);
    // ISS-759 : le conseil tient dans les entrepôts, sinon le jeu refuse la vente
    for(const p of S.planets) for(const [k, n] of Object.entries(venteQuiTient(p, r).ships)) vend(p, k, n);
  }
  for(const m of missions || []){
    if(!m || !m.vend || !/^sats-ferraille:/.test(m.id || '')) continue;
    const p = S.planets.find(x => 'sats-ferraille:' + x.id === m.id);
    for(const [k, n] of Object.entries(m.vend)) vend(p, k, n);
  }
  return {taux: mineurReglages().tauxFerrailleur, couts, noms, caps, vente};
}
/* ENH-371 : demande de Wilfried (2026-12-04). La carte « Livraison en route »
   (ENH-311) ne se lisait que dans le panneau ; en jouant, on oubliait pour
   quel chantier on avait fait venir la charge. La page ne sait relier ni un
   vol à un chantier, ni l'heure à la façon du panneau : on lui publie la
   phrase toute faite, rangée par gid de la planète qui reçoit. L'arrivée
   reste en chiffre, pour que la page retire d'elle-même ce qui est arrivé. */
/**
 * Les livraisons en vol, pour la page du jeu.
 * @param {object} plan simulateDay()
 * @param {number} [now]
 * @returns {Object<string, Array<{de:string, cargo:number[], arrivee:number, heure:string, pour:string, flotte?:string}>>}
 */
export function livData(plan, now){
  const out = {};
  if(!plan) return out;
  for(const l of livraisonsEnRoute(plan, now)){
    const p = S.planets[l.p], a = l.chantier;
    if(!p || !p.gid) continue;
    // ENH-561 : le gid de l'envoyeur, pour que la page relie les deux tuiles
    (out[p.gid] = out[p.gid] || []).push({de: l.de.name || planetRef(l.de), deGid: l.de.gid || '', cargo: l.cargo, arrivee: l.arrivee,
      heure: formatTime(l.arrivee), pour: a ? (a.titre || a.what || '') : ''});
  }
  // ENH-686 : `flotte` dit à la page que ce vol amène des vaisseaux, pas une charge
  for(const l of flottesEnRoute(now)){
    const p = S.planets[l.p];
    if(!p || !p.gid) continue;
    (out[p.gid] = out[p.gid] || []).push({de: l.de.name || planetRef(l.de), deGid: l.de.gid || '', cargo: [0, 0, 0], arrivee: l.arrivee,
      heure: formatTime(l.arrivee), pour: '', flotte: shipList(l.ships) || 'vaisseaux non lus'});
  }
  return out;
}
export function gameSkin(acts, missions, waits, plan){
  // Les débits suivent les indices : la page du jeu sait lire un coût et un
  // stock, mais pas à quelle vitesse une planète produit.
  const rates = {};
  for(const p of S.planets){ if(!p.gid) continue; const pr = production(p); rates[p.gid] = [pr.m, pr.c, pr.d]; }
  /* Le nom de chaque planète et sa teinte : une action nomme souvent ses
     planètes dans sa phrase — « Ramène 34 grands transporteurs de Tarpin land
     vers Caribou Land » — et la page doit pouvoir les y reconnaître. */
  const teintes = {};
  for(const [i, p] of S.planets.entries()){
    const c = i % PLANET_COLORS;
    if(p.name) teintes[p.name] = c;
    teintes[planetRef(p)] = c;
  }
  /* La teinte par identifiant du jeu : la page ne connaît de la planète
     ouverte que son `gid`, et une lune n'a pas de nom propre à reconnaître.
     La lune garde la teinte de sa planète — c'est la même position — et se
     signale à part (ENH-213). */
  const liseres = {};
  for(const [i, p] of S.planets.entries()){
    const pc = i % PLANET_COLORS;
    if(p.gid) liseres[p.gid] = {pc, lune:false};
    if(p.lune && p.lune.gid) liseres[p.lune.gid] = {pc, lune:true};
  }
  /* Une seule recherche pour tout l'empire, et le jeu refuse de monter un
     laboratoire tant qu'elle tourne, où qu'il soit. La page en a besoin : sans
     elle, une tournée de labos annonce « prête » une tuile qui ne partira pas.
     Une file sans planète se publie à part de la tournée, rangée par planète. */
  const rq = (S.timers || []).reduce((a,t)=> t.queue==='research' && !t.done && t.end>a ? t.end : a, 0);
  return {hints: planHints(acts), commande: chantierHints(acts), prio: prioHints(), rates, donors: donorsOf(plan && plan.dispo), defLot: defLots(), tour: tourData(), rq, teintes, liseres,
          band: bandData(acts, missions, waits),
          colonne: colonneData(acts, missions, waits),
          ferraille: ferrailleData(missions),
          /* Demande de Wilfried (2026-12-12) : la fenêtre de choix d'une technologie de forme de vie. */
          lfChoix: choixTechnoData(),
          cargo: [shipStats('lc').cargoEff, shipStats('sc').cargoEff],
          /* ENH-341 : le plancher des convois, pour que l'encart de livraison
             prévienne quand l'envoi demandé passe dessous. */
          convoi: Object.assign({ratio: (S.settings && S.settings.ratio) || [3, 2, 1]}, convoiSeuils()),
          lean: !!S.settings.lean, noshop: !!S.settings.noshop, large: !!S.settings.large,
          peau: !!S.settings.peau, clair: !!S.settings.clair, panneau: habillage(),
          /* ENH-353 : l'ordre et le carré de la liste des planètes du jeu, null option coupée. */
          ordrePl: ordreListeJeu(),
          /* ENH-365 : la planète ouverte surlignée dans la liste du jeu, allumé par défaut. */
          ici: S.settings.iciPl !== false,
          livs: livData(plan)};
}
