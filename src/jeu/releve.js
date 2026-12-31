/* ---------- le relevé du jeu ----------
   Ce que content.js a lu sur les pages du jeu entre dans l'état du panneau
   (`fondReleve`) : planètes reconnues par leur gid, niveaux, files, formes de
   vie, rapports d'expédition, panneau de production qui cale la planète.

   Module de domaine (issue #49). Le redessin qui suit le relevé
   (`applyGame`) reste dans app.js, avec le rendu : un domaine n'importe pas
   les vues. */
import { newPlanet, S } from '../core/etat.js';
import { parseProdPanel, production, calePlanete, boostPct, noteForeusesAvant } from '../economie/production.js';
import { expoJournal, expoMessages, expoLivraisons } from '../flotte/expeditions.js';
import { envoisSuivis } from '../flotte/envois.js';
import { suisLaFile } from '../flotte/file-chantier.js';
import { lfMetEnCommun, lfMerge, lfNomsRetiens } from '../formes-de-vie/formes-de-vie.js';
import { decouvertesRecoit } from '../formes-de-vie/decouverte.js';
import { orionRecoit } from '../flotte/orion.js';
import { espionsRecoit } from '../securite/attaquant.js';
import { casesSaines, dernierPlan } from '../plan/journee.js';
import { retiensLotsDef } from '../defense/defense.js';
import { lotDefenseHeures } from '../regles/moteur.js';
import { prioRecoit } from '../plan/priorites.js';
import { LUNE_B, luneFond, luneNomDe, planeteDeLune } from '../lunes/lunes.js';
import { prioIn, save } from '../synchro/synchro.js';
import { noteEcartFlotte } from '../plan/confronte.js';
/** Fond dans l'état du panneau ce que content.js a relevé sur les pages du
    jeu, et l'enregistre. Faux quand il n'y avait rien à fondre : le panneau
    n'a alors rien à redessiner. */
export function fondReleve(g){
  if(!g) return false;
  const m = g.meta || {};
  if(m.playerId) S.me = m.playerId;
  if(m.host) S.host = m.host;
  S.explored = g.explored || S.explored || {};
  // ENH-394 : l'exploration des systèmes, lue dans la Galaxie
  decouvertesRecoit(g.decouvertes);
  // ENH-697 : le scanner d'anomalies et ses missions
  orionRecoit(g.orion);
  // ENH-629 : les rapports d'espionnage du joueur, lus dans la messagerie
  espionsRecoit(g.espions);
  /* ENH-611 : les bonus de forme de vie des vaisseaux et des expéditions ; un
     relevé plus ancien (l'autre poste) ne remplace pas le plus récent. */
  if(g.bonusFdv && g.bonusFdv.vx && !(S.bonusFdv && S.bonusFdv.at > g.bonusFdv.at)) S.bonusFdv = g.bonusFdv;
  // le décalage du serveur, relu à chaque page : formatTime en tire l'heure serveur
  if(g.srvTz && Number.isFinite(g.srvTz.off)) S.srvTz = {off: g.srvTz.off, at: g.srvTz.at || 0, ok: g.srvTz.ok !== false};
  if(m.eco) S.settings.eco = m.eco;
  if(m.fleet) S.settings.fleet = m.fleet;
  if(m.cls) S.settings.cls = m.cls;
  Object.assign(S.tech, g.tech || {});
  /* ENH-353 : la planète mère, telle que la liste du jeu la désigne ; l'ordre
     par éloignement part d'elle. */
  if(g.mere) S.mereGid = g.mere;
  /* ISS-411 : avant que ce relevé ne dise ce que le joueur vient de
     commander, le lot de défense qu'il avait sous les yeux est retenu avec
     le sol d'avant. Le plan gardé est celui de ces planètes, dans cet ordre. */
  const plan = dernierPlan();
  retiensLotsDef(plan && plan.sessions && plan.sessions[0] ? plan.sessions[0].acts : [], S.planets, Date.now(), lotDefenseHeures());
  const ids = (g.order && g.order.length) ? g.order : Object.keys(g.planets || {});
  const kept = [];
  for(const id of ids){
    const gp = (g.planets || {})[id]; if(!gp) continue;
    let p = S.planets.find(x=>x.gid===id) || S.planets.find(x=>!x.gid && x.coords===gp.coords);
    if(!p){
      p = (S.sample && kept.length===0) ? S.planets[0] : newPlanet(gp.name||'Planète', gp.coords||'', gp.tmax ?? 20, {});
      // révélée par la liste du jeu : elle a un nom, pas encore de niveaux
      if(p !== S.planets[0]) p.bNeuve = 1;
    }
    p.gid = id;
    if(gp.name) p.name = gp.name;
    if(gp.coords) p.coords = gp.coords;
    if(gp.lf){ const lf = Object.assign({}, p.lf); for(const [k,v] of Object.entries(gp.lf)) lf[k] = lfMerge(lf[k], v); p.lf = lf; }
    /* ISS-619 : une file de forme de vie lue en entier fait foi. Une case que
       le relevé ne connaît pas dans cette file a été réinitialisée, ou vient
       de l'ancienne forme de vie : elle n'a plus de niveau, et plus de case
       pour monter (ISS-758). */
    for(const file of Object.keys(gp.lfComplet || {})){
      if(!gp.lfComplet[file]) continue;
      for(const k of Object.keys(p.lf || {})) if(lfQueue(k) === file && !(gp.lf && gp.lf[k]) && p.lf[k] && p.lf[k].lvl){
        const v = Object.assign({}, p.lf[k], {lvl: 0, horsCase: true}); delete v.monte; p.lf[k] = v;
      }
    }
    if(gp.vie && Number.isFinite(gp.vie.pop)){
      /* ISS-674 : depuis quand la population n'a pas bougé. Le jeu affiche un
         taux de croissance même quand elle est bloquée : seuls deux relevés
         identiques et espacés le disent. */
      const av = p.vie, meme = av && av.pop === gp.vie.pop && av.logement === gp.vie.logement;
      p.vie = Object.assign({}, gp.vie);
      const depuis = meme ? av.fixe || av.at : gp.vie.at;
      if(depuis > 0) p.vie.fixe = depuis;
    }
    if(gp.lfSeen) p.lfSeen = Object.assign({}, p.lfSeen, gp.lfSeen);
    if(gp.tmax != null) p.tmax = gp.tmax;
    if(casesSaines(gp.cases)) p.cases = { pris: gp.cases.pris, max: gp.cases.max };
    Object.assign(p.b, gp.b || {});
    /* `bLu` est posé ici et nulle part ailleurs : c'est le seul endroit où le
       jeu rend une grille de niveaux. Un `gid` ne dit que le nom, et `bNeuve`
       s'efface à la première frappe du joueur — ni l'un ni l'autre ne peut
       servir de preuve que ces niveaux viennent du jeu. */
    if(gp.b && Object.keys(gp.b).length){ delete p.bNeuve; p.bLu = 1; }
    if(gp.sats != null) p.sats = gp.sats;
    if(gp.scan != null) p.scan = gp.scan;
    if(gp.crawlers != null) p.crawlers = gp.crawlers;
    if(gp.def != null) p.def = gp.def;
    if(gp.defs) p.defs = Object.assign({}, gp.defs);
    if(gp.defsAt) p.defsAt = gp.defsAt;
    if(gp.missiles){ p.missiles = Object.assign({}, gp.missiles); p.missilesAt = gp.missilesAt || 0; }
    if(gp.boostE) p.boostE = Object.assign({}, gp.boostE);
    /* ISS-672 : l'écart se mesure avec le boosteur de l'instant de la lecture.
       Compté avec celui de maintenant, un boosteur fini depuis entrerait dans
       l'écart et y resterait comme une énergie permanente. */
    if(gp.energy != null){ p.eAdj = 0; p.eAdj = gp.energy - production(p, {boost:boostPct(p, +gp.energyAt || Date.now())}).eBal;
      // ISS-650 : l'âge de cette énergie borne ce qu'on ose lui demander (foreuses)
      if(Number.isFinite(+gp.energyAt) && +gp.energyAt > 0) p.energyAt = +gp.energyAt;
      noteForeusesAvant(p, p.energyAt); }
    if(gp.ships){
      /* ENH-644 : avant d'écraser le compte, ce que le copilote croyait au sol
         face à ce que la page montre ; l'écart va au journal. */
      try{ noteEcartFlotte(p, gp.ships, gp.shipsAt, gp.shipsPage); }catch(e){ console.error('Copilote : journal des écarts', e); }
      p.ships = Object.assign({}, gp.ships); p.shipsAt = gp.shipsAt || 0;
      if(gp.shipsPage) p.shipsPage = gp.shipsPage; else delete p.shipsPage;
    }
    /* Après le sol : une lecture du sol remet le compte du chantier à zéro. */
    suisLaFile(p, gp.fileChantier || null);
    if(gp.stock && gp.stock.m != null && gp.stock.at !== p.stockGameAt){ p.stock = {...gp.stock}; p.stockGameAt = gp.stock.at; }
    /* ENH-184 : la lune suit la liste du jeu, qui la redit à chaque page. Une
       planète dont la tuile n'a plus de lien de lune n'en a plus. */
    const lune = gp.lune ? luneFond(gp.lune, (g.moons || {})[gp.lune.id]) : null;
    if(lune) p.lune = lune; else delete p.lune;
    kept.push(p);
  }
  if(kept.length) S.planets = kept;
  lfMetEnCommun();
  /* Une priorité reçue d'un autre poste attendait sa planète : le relevé vient
     de la nommer, elle peut enfin désigner la planète d'ici. */
  S.prio = prioIn(S.prio);
  S.timers = (S.timers || []).filter(t=>!t.game);
  for(const t of (g.timers || [])){
    const tm = {id:'g'+t.end+(t.techId||t.type)+(t.planetId||''), game:true, queue:t.type, end:t.end*1000, done:t.end*1000 <= Date.now(), action:finDemandeAction(t, g.timers)};
    const pi = S.planets.findIndex(p=>p.gid===t.planetId);
    /* Un chantier de lune a sa propre file : rangé comme un chantier de la
       planète, il aurait bloqué la planète, qui construit en même temps. */
    const pl = pi < 0 && !OG_TECH[t.techId] ? planeteDeLune(t.planetId) : null;
    if(pl){
      tm.kind='x'; tm.k='lune'; tm.queue='lune'; tm.pid=pl.id; tm.fileJeu=t.type;
      const k = OG_LUNE[t.techId];
      if(k && LUNE_B[k]) tm.lune = {k, lvl:(pl.lune.b[k] || 0) + 1};
      tm.label = `${k && LUNE_B[k] ? `${LUNE_B[k].n} ${tm.lune.lvl}` : t.label} · ${luneNomDe(pl)}`;
      S.timers.push(tm);
      continue;
    }
    if(OG_TECH[t.techId]){ tm.kind='t'; tm.k=OG_TECH[t.techId]; tm.lvl=S.tech[tm.k]+1; if(pi>=0){ tm.pid=S.planets[pi].id; if(!tm.done) S.rechPid = tm.pid; } }
    else if(OG_BUILD[t.techId] && pi>=0){ tm.kind='b'; tm.pid=S.planets[pi].id; tm.k=OG_BUILD[t.techId]; tm.lvl=S.planets[pi].b[tm.k]+1; }
    /* La mission fait foi quand le relevé la porte : « Retour (exploration) »,
       le retour d'une découverte de forme de vie, passait le filtre /exp/ et
       chaque découverte prenait un emplacement d'expédition (ISS-592). */
    else if(t.type==='fleet'){ tm.kind='x'; tm.k = (t.mission != null ? +t.mission === 15 : /exp[ée]dition/i.test(t.label)) ? 'expo' : 'fleet'; tm.label = t.label; }
    else {
      tm.kind='x'; tm.k = t.type!=='shipyard' ? 'other' : +t.techId===212 ? 'sats' : 'shipyard';
      tm.techId = t.techId || null;
      tm.pid = (S.planets[pi]||{}).id;
      tm.label = t.label + (pi>=0 && S.planets.length>1 ? ` · ${S.planets[pi].name}` : '');
      /* Le jeu nomme ce que son chantier sort, jamais combien : « Grand
         transporteur » peut en valoir un ou cent, et sa file enchaîne les lots
         sans annoncer les suivants. On retient donc l'heure du lot : le compte
         au sol ne vaut que jusque-là, et `chantierFlou` fait taire ce chantier
         jusqu'à ce que la page le redise. Sans ça, le copilote reproposait ce
         qui était déjà en construction, et la carte disparaissait au clic — au
         moment où la page relue lui apprenait la vérité. */
      if(t.type==='shipyard' && S.planets[pi]){
        const q = S.planets[pi], id = +t.techId || 0, def = id>=400 && id<500;
        if(!def) q.flotteFloue = Math.max(q.flotteFloue||0, tm.end);
        if(def || !id) q.defFloue = Math.max(q.defFloue||0, tm.end);
      }
    }
    S.timers.push(tm);
  }
  S.timers = S.timers.filter(t=>t.game || !t.manual || !S.timers.some(g=>g.game && !g.done && g.kind===t.kind && g.k===t.k && (g.kind!=='b' || g.pid===t.pid)));
  S.moves = g.moves || [];
  S.arrived = g.arrived || [];
  /* Les vaisseaux et les vols viennent d'être relus : un envoi préparé est
     peut-être parti, ou enfin lu en vol (ISS-161). */
  envoisSuivis(Date.now());
  /* Une sonde en vol vaut un « Fait » : la cible sort de la liste sans clic.
     Mission 6 = espionnage ; le jeu la montre tant qu'elle n'est pas rentrée. */
  for(const m of S.moves) if(m.mission===6 && !m.ret && m.dest) S.raids[m.dest] = {at:Date.now(), probe:true};
  /* L'historique des expéditions, pris sur les mouvements du jeu plutôt que
     sur un clic : le joueur envoie depuis l'écran Flotte, et le copilote ne le
     voit pas partir. L'aller ouvre l'entrée quand il est vu ; le retour la
     complète — c'est lui qui dit ce que l'expédition a ramené, et lui seul est
     sûr d'être vu : l'aller ne vole que quelques minutes. L'heure du retour
     date l'entrée : un système reste « sollicité » tant que la flotte y est.
     Les rapports de la messagerie, quand le joueur l'a ouverte, disent le
     type d'événement. */
  try {
    expoJournal(S.moves, Date.now(), +g.listeVue || 0);
    expoMessages(g.expoMsgs);
    expoLivraisons(g.expoRetours);
  } catch(e){ console.error('Copilote : journal des expéditions', e); }
  if(g.artefacts != null) S.artefacts = g.artefacts;
  if(g.slots) S.slots = g.slots;
  if(g.slotsBoost && Array.isArray(g.slotsBoost.liste)) S.slotsBoost = g.slotsBoost;
  /* L'heure de la dernière liste complète des vols : elle dit quand `moves` peut
     servir à corriger un compteur d'emplacements plus ancien. */
  if(g.listeVue) S.listeVue = +g.listeVue;
  if(g.prod && typeof g.prod === 'object'){
    S.prod = S.prod || {};
    for(const [gid, e] of Object.entries(g.prod)){
      if(!/^\d+$/.test(gid)) continue; // « __proto__ » & co : jamais une clé
      const r = e && parseProdPanel(e.text);
      if(r){ r.at = +e.at || 0; S.prod[gid] = r; calePlanete(S.planets.find(x=>x.gid===gid)); }
    }
  }
  if(g.prodUrl) S.prodUrl = g.prodUrl;
  if(g.lfMenu != null) S.lfMenu = g.lfMenu;
  if(g.cur) S.cur = g.cur;
  S.page = g.page || null;
  /* L'heure de lecture de chaque page, planète par planète (ENH-428) : c'est
     elle qui juge un arrêt du relevé, pas la dernière page vue. */
  if(g.lus && typeof g.lus === 'object')
    S.lus = Object.fromEntries(Object.entries(g.lus).filter(([k, v]) => /^\d+\|[a-z]+$/i.test(k) && Number.isFinite(+v)).map(([k, v]) => [k, +v]));
  S.sample = false;
  S.syncAt = g.at || Date.now();
  lfNomsRetiens(g.lfNoms); // les noms lus sur une planète servent à toutes
  prioRecoit(); // une planète vient peut-être d'être relevée
  save();
  return true;
}
