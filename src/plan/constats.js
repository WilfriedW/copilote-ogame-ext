/* ---------- les constats du moteur sur l'empire ----------
   Les évaluateurs que les règles de rules.json appellent par leur condition
   (`EVAL.energyBalance`, `EVAL.nextLevelCost`, `EVAL.queueEmpty`,
   `EVAL.researchIdle`, `EVAL.mineBalanceTarget`, `EVAL.nanitesLagging`,
   `EVAL.fieldsFree`, `EVAL.labNetworkGap`, `EVAL.colonySlotFree`,
   `EVAL.researchElsewhere`, `EVAL.techBelow`…), et `rechercheAilleurs`, qui ne
   sert qu'à eux.

   Domaine de l'issue #49. Ce module ne fait que s'inscrire dans `EVAL` au
   chargement : app.js l'importe pour cela seul. Il lit le plan du jour, les
   chantiers et la production, et emprunte encore à app.js la colonisation et
   `rankUpgrades`, appelés et jamais lus au chargement. */
import { colSentNow, maxPlanets, coloFrom } from '../colonisation/colonisation.js';
import { S } from '../core/etat.js';
import { B, B_SHORT, T, levelCost } from '../core/formules.js';
import { hyperCargoPct, buildTime } from '../core/serveur.js';
import {
  fileDe, enCours, fileBat, mineEnRetard, mineDuGroupeEnRetard, signe, naniteRetard, naniteRentable,
  robotsOuNanites, laboEnRetard, labOkPour, profilVise, robotsEnRetard
} from '../economie/chantiers.js';
import { production, stockNow, upLabel, bridage, waitFor, foreusesFin } from '../economie/production.js';
import { planeteRecherche, labPlanet, reqOk } from '../economie/centre.js';
import { rechercheEnCours, nextResearch, casesBasses, casesLibres, derniereCase, nanitesVars } from './journee.js';
import { fmt, coutTexte } from '../core/format.js';
import { dur, formatTime } from '../core/temps.js';
import { energyOptions, energyLine } from './missions.js';
import { satsTemporaires } from './satellites.js';
import { goulotDeut } from './goulot.js';
import { prios } from './priorites.js';
import { rankUpgrades, mineSurBoost, VOC_NOM } from './vocations.js';
import { phaseVitesse } from './vitesse-recherche.js';
import { EVAL, HANGARS, regleActive } from '../regles/moteur.js';
import { aSoi } from '../regles/fichier.js';
import { LUNE_B, luneCases, luneEnCours, luneFileOccupee, luneNomDe, luneOrdre, luneProchain, lunePage, luneUrl } from '../lunes/lunes.js';
import { quaiAGarer } from '../lunes/quai.js';
import { shipList } from '../flotte/vaisseaux.js';
/* L'option satellites est respectée par energyOptions : un satellite écarté
   ne sort pas comme la solution, il se dit à part dans planetAlerts.
   La solution proposée est la moins chère par point qui se paie sur le stock
   du moment : la plus avantageuse menait à une centrale de fusion que le jeu
   refusait faute de deutérium. Quand rien ne se paie, la moins chère reste
   nommée avec son prix : la ligne passe « pas encore payable », hors compte,
   et dit ce qui manque. */
/**
 * L'option que la carte d'énergie nomme : la moins chère par point qui se paie
 * sur le stock, sinon la moins chère. Partagée avec les satellites temporaires
 * (ENH-356), qui se comparent à elle.
 */
function energieRetenue(p, opts){
  const ok = (opts || energyOptions(p)).filter(o => o.prete), st = stockNow(p);
  const paie = o => o.pas.every((x, j) => x <= st[j]);
  return {ok, paie, best:ok.find(paie) || ok[0]};
}
EVAL.energyBalance = p => {
  const pr = production(p);
  // ISS-672 : boosteur fini, la carte des foreuses à baisser répond seule.
  if(!(pr.factor < 1) || foreusesFin(p)) return [];
  const {ok, paie, best} = energieRetenue(p), st = stockNow(p);
  let options = 'Monte la centrale solaire.';
  if(best){
    const autres = ok.filter(o => o !== best);
    const sinon = autres.length ? ` Sinon ${autres.map(energyLine).join(', ')}.` : '';
    if(!paie(best)){
      const manque = best.pas.map((x, j) => Math.max(0, x - st[j])), w = waitFor(p, best.pas);
      const quand = isFinite(w.sec) ? `, soit ${dur(w.sec)} de production ici` : '';
      options = `Rien n'est payable ici : ${best.pasLabel} demande encore ${coutTexte(manque)}${quand}. Le moins cher par point d'énergie : ${energyLine(best)}.${sinon}`;
    } else if(best !== ok[0]){
      options = `Payable maintenant : ${energyLine(best)}. Moins cher par point d'énergie, mais pas encore payable : ${energyLine(ok[0])}.${autres.length > 1 ? ` Sinon ${autres.slice(1).map(energyLine).join(', ')}.` : ''}`;
    } else options = `Le moins cher par point d'énergie : ${energyLine(best)}.${sinon}`;
  }
  /* Le bouton Ouvrir mène à la case de la première centrale nommée. */
  const ks = best && best.kind === 'fusion' ? ['fusion', 'solar'] : ['solar', 'fusion'];
  return [{valeur:0, cost:best ? best.pas : null, repond:{kinds:['b', 'sats'], ks},
    vars:{pct:Math.round(pr.factor * 100), quoi:best ? best.pasLabel : B.solar.n, options}}];
};
/* ENH-356 (demande de Wilfried) : des satellites posés le temps que la
   centrale se construise, revendus ensuite au ferrailleur. Ils ne se
   proposent que s'ils se remboursent avant que la centrale nommée par la carte
   d'énergie soit prête : sinon la perte à la revente l'emporte. Proposés même
   refusés dans les Réglages : le refus dit de ne pas en dépendre, et ceux-là
   repartent. Quand les satellites sont déjà la solution de la carte
   d'énergie, elle les dit seule. */
EVAL.energySatsTemp = (p, par) => {
  if(!(production(p).factor < 1) || foreusesFin(p) || !((p.b.shipyard || 0) >= 1)) return [];
  const opts = energyOptions(p), lot = opts.find(o => o.kind === 'sats');
  if(!lot || !(lot.n >= 1)) return [];
  const {best} = energieRetenue(p, opts);
  if(best && best.kind === 'sats') return [];
  const t = satsTemporaires(p, lot.n), maxH = +(par && par.remboursementMaxH) > 0 ? +par.remboursementMaxH : 48;
  if(!(t.rembourseH <= maxH)) return [];
  const central = best && best.kind !== 'sats' ? best : null;
  /* La centrale est prête quand ses ressources sont là et ses niveaux bâtis ;
     la file des bâtiments, déjà prise, la retarderait encore : c'est un « au
     plus tôt ». */
  let pretH = Infinity;
  if(central){
    const w = waitFor(p, central.cost).sec;
    let b = 0; for(let L = central.lvl - central.n + 1; L <= central.lvl; L++) b += buildTime(central.k, L, p);
    pretH = (w + b) / 3600;
  }
  if(!(t.rembourseH < pretH)) return [];
  const h = x => dur(Math.max(60, Math.round(x * 3600)));
  const gainH = t.gain.map(x => Math.max(0, Math.round(x)));
  const centrale = !central ? 'Aucune centrale n\'est à portée : ils servent jusqu\'à ce qu\'une le soit. '
    : isFinite(pretH) ? `${central.label} sera prête au plus tôt dans ${h(pretH)} : d'ici là, ils rapportent environ ${fmt(Math.round(t.gainMse * pretH - t.perteMse))} de plus que leur perte, en équivalent métal. `
    : `${central.label} n'est pas en vue (hangars trop petits) : ils servent jusqu'à ce qu'elle le soit. `;
  /* Sous le goulot deut (ENH-352), les satellites coûtent aussi du
     deutérium : le joueur compare ce qu'ils en prennent à la centrale. */
  let deut = '';
  if(goulotDeut()){
    const cd = central ? central.cost[2] || 0 : 0;
    deut = `Le deutérium retient tes priorités : ils en coûtent ${fmt(t.cost[2])}, dont ${fmt(t.perte[2])} perdus à la revente${central ? `, ${central.label} ${cd ? `en demande ${fmt(cd)}` : 'n\'en demande pas'}${central.kind === 'fusion' ? ` et ${central.note.replace(/.*brûle/, 'brûle')}` : ''}` : ''}. `;
  }
  const pct = Math.round(production(p).factor * 100);
  return [{valeur:t.n, cost:t.cost, repond:{kinds:['sats']}, vars:{n:t.n, energie:fmt(Math.round(t.energie)), pct,
    gain:coutTexte(gainH) || '0', cout:coutTexte(t.cost), rendu:coutTexte(t.rendu), perte:coutTexte(t.perte),
    taux:Math.round(t.taux * 100), rembourse:h(t.rembourseH), centrale, deut}}];
};
/* Le meilleur pas du classement ne tient pas dans le hangar : le plan monte le
   hangar d'abord (pickBuildings). Sans cette règle l'attente serait infinie et
   setGoal la tairait, d'où son verrou. */
EVAL.nextLevelCost = p => {
  const best = rankUpgrades(p).filter(u => u.payback < Infinity && B[u.key])[0];
  if(!best) return [];
  const pr = production(p), bc = best.extraSolar ? levelCost(B.solar, p.b.solar + 1) : levelCost(B[best.key], best.lvl), out = [];
  for(let j = 0; j < 3; j++) if(bc[j] > pr.cap[j]){
    const [name, bk] = HANGARS[j];
    out.push({valeur:`${best.key}${best.lvl}:${j}`, cost:levelCost(B[bk], p.b[bk] + 1), repond:{kinds:['b'], ks:[bk]},
      vars:{mine:upLabel(best), hangar:name, niveau:p.b[bk]}});
  }
  return out;
};
/* La mine conseillée ferait passer l'énergie en négatif : la centrale d'abord,
   et son prix est compté dans celui de la mine (rankUpgrades). */
EVAL.nextMineEnergy = p => {
  const u = rankUpgrades(p).filter(x => x.payback < Infinity && B[x.key]).slice(0, 2).find(x => x.extraSolar);
  if(!u || p.satPending || mineSurBoost(p, u)) return [];
  return [{valeur:`${u.key}${u.lvl}`, cost:levelCost(B.solar, p.b.solar + 1), repond:{kinds:['b', 'sats'], ks:['solar']},
    vars:{mine:`${B_SHORT[u.key]} ${u.lvl}`, niveau:p.b.solar}}];
};
/* La valeur du constat est la fin du dernier chantier connu : une file revidée
   plus tard est une autre occurrence, et un « Ignorer » d'hier ne la cache pas. */
EVAL.queueEmpty = p => {
  const l = fileDe(p, fileBat);
  if(l.some(enCours)) return [];
  return [{valeur:l.reduce((m, t) => Math.max(m, +t.end || 0), 0), repond:{kinds:['b'], remplit:'b'}, vars:{}}];
};
EVAL.researchIdle = p => {
  const lab = planeteRecherche();
  if(!lab || lab.id !== p.id || !(p.b.lab >= 1)) return [];
  const l = (S.timers || []).filter(t => t && (t.kind === 't' || (t.kind === 'x' && t.queue === 'research')));
  if(l.some(enCours)) return [];
  return [{valeur:l.reduce((m, t) => Math.max(m, +t.end || 0), 0), repond:{kinds:['t'], partout:true, remplit:'t'}, vars:{}}];
};
EVAL.mineBalanceTarget = p => {
  const r = mineEnRetard(p); if(!r) return [];
  return [{valeur:`${r.k}:${r.cible}:${r.actuel}`, cost:levelCost(B[r.k], p.b[r.k] + 1), repond:{kinds:['b'], ks:[r.k]},
    vars:{cible:signe(r.cible), actuel:signe(r.actuel), mine:B[r.k].n, niveau:p.b[r.k], position:r.position,
      style:((PROFILS.styles[S.profil.style] || {}).n || '') + (r.styleIgnore ? `, ignoré sur une planète à ${VOC_NOM[r.styleIgnore].toLowerCase()}` : '')}}];
};
EVAL.mineGroupeEnRetard = p => {
  const r = mineDuGroupeEnRetard(p); if(!r) return [];
  return [{valeur:`${r.k}:${r.niveau}:${r.max}`, cost:levelCost(B[r.k], r.niveau + 1), repond:{kinds:['b'], ks:[r.k]},
    vars:{mine:B[r.k].n, niveau:r.niveau, max:r.max, groupe:VOC_NOM[r.k].toLowerCase()}}];
};
EVAL.nanitesLagging = p => {
  const r = naniteRetard(p); if(!r) return [];
  return [{valeur:`${r.n}:${r.max}`, cost:levelCost(B.nanite, r.n + 1), repond:{kinds:['b'], ks:['nanite']}, vars:{niveau:r.n, max:r.max}}];
};
// Le retard sur les autres planètes dit déjà de monter les nanites : un second constat doublerait la carte.
EVAL.nanitesPayback = p => {
  if(naniteRetard(p)) return [];
  const r = naniteRentable(p); if(!r) return [];
  return [{valeur:`${r.vise}`, cost:levelCost(B.nanite, r.vise), repond:{kinds:['b'], ks:['nanite']}, vars:nanitesVars(r)}];
};
EVAL.nanitesOverRobots = p => {
  const pr = prios().find(x => x.kind === 'b' && x.pid === p.id && x.k === 'robot');
  const r = pr && robotsOuNanites(p, (p.b.robot || 0) + 1);
  return r ? [{valeur:`${r.robots}:${r.nanite}`, cost:levelCost(B.nanite, r.nanite), vars:r}] : [];
};
EVAL.fieldsFree = p => {
  const l = casesBasses(p); if(l == null) return [];
  const manque = reqOk(B.terra.req, p);
  return [{valeur:l, cost:manque.length ? null : levelCost(B.terra, (p.b.terra || 0) + 1), repond:{kinds:['b'], ks:['terra']},
    vars:{libres:l, pris:p.cases.pris, max:p.cases.max, niveau:p.b.terra || 0,
      terra:manque.length ? `Le Terraformeur en ajouterait, mais il demande ${manque.join(', ')}.` : 'Le Terraformeur en ajoute à chaque niveau.'}}];
};
EVAL.robotsTarget = p => {
  const r = robotsEnRetard(p); if(!r) return [];
  return [{valeur:`${r.niveau}:${r.cible}`, cost:levelCost(B.robot, r.niveau + 1), repond:{kinds:['b'], ks:['robot']}, vars:r}];
};
/* Les trois alertes que planetAlerts écrivait à la main (ENH-136) : on ne
   pouvait ni les éteindre ni les voir dans Règles du moteur. Leurs textes
   restent ceux d'avant, mot pour mot ; `sev` garde la couleur de chaque cas,
   que le niveau de la règle ne distingue pas (0 case : rouge, 1 case : orange). */
/* Chaque niveau de bâtiment occupe un emplacement, et le Terraformeur est un
   bâtiment comme un autre : il lui en faut un de libre pour être posé. Le
   classement par amortissement ne compte pas les emplacements — il proposait
   donc le dernier sans un mot, et le joueur ne l'apprenait que dans la fenêtre
   du jeu, au moment de lancer. */
EVAL.fieldsFull = p => {
  const libres = casesLibres(p);
  if(libres === 0) return [{valeur:0, vars:{sev:'bad', titre:'Plus un emplacement libre',
    detail:`${p.cases.max} emplacements, tous pris. Le jeu refuse toute construction ici, Terraformeur compris. Démolis un bâtiment que tu ne sers pas — un hangar surdimensionné, le Dépôt de ravitaillement — pour en rendre un.`}}];
  /* ISS-226 : ce qui manque au Terraformeur se chiffre, en satellites. */
  const dc = libres === 1 ? derniereCase(p) : null;
  const manque = dc && dc.manque > 0 ? ` Terraformeur ${dc.lvl} : il manque ${fmt(dc.manque)} d'énergie, soit ${dc.n} satellites.` : '';
  if(libres === 1) return [{valeur:1, vars:{sev:'warn', titre:'Un seul emplacement libre',
    detail:`${p.cases.pris} sur ${p.cases.max}. La prochaine construction prend le dernier, et plus rien ne se posera ensuite. Le Terraformeur en agrandit la planète, mais il lui faut cet emplacement-là pour être construit : garde-le-lui si tu le vises.${manque}`}}];
  return [];
};
/* ENH-184 : une lune connue par la liste du jeu, jamais ouverte. Sans ses
   niveaux, conseiller un chantier lunaire serait deviner : on demande d'abord
   de l'ouvrir, d'un clic du joueur. */
EVAL.luneNonLue = p => {
  const L = p.lune;
  if(!L) return [];
  const vars = {lune:luneNomDe(p), url:luneUrl(p, 'facilities')};
  if(!L.bLu) return [{valeur:L.gid, vars:Object.assign(vars, {titre:`Ouvre une fois ${vars.lune}`,
    detail:'Le copilote voit ta lune dans la liste du jeu, mais pas encore ses installations. Ouvre sa page Installations : il lira ses niveaux et te dira quoi y construire.'})}];
  /* ISS-220 : des niveaux lus avant que d'autres soient montés. Le chantier
     en cours compte comme connu : le jeu ne le met pas dans ses cases. */
  const ec = luneEnCours(p), b = Object.assign({}, L.b);
  if(ec) b[ec.k] = Math.max(b[ec.k] || 0, ec.lvl);
  const c = luneCases(p, b);
  if(!c || !c.perime) return [];
  return [{valeur:`${L.gid}:${c.pris}`, vars:Object.assign(vars, {titre:`Rouvre ${vars.lune}`,
    detail:`Le jeu y compte ${c.pris} cases prises, le copilote n'en connaît que ${c.connus} : des installations ont été montées depuis sa dernière lecture. Ouvre sa page Installations, il conseillera la suite.`})}];
};
/* ENH-184 : le prochain chantier de la lune. Une lune ne produit rien : le
   plan du jour ne la sert pas, ce conseil est sa seule voix. Son coût se
   compare au stock de la lune, pas à celui de la planète. */
EVAL.luneProchain = (p, par) => {
  const x = luneProchain(p, Number.isFinite(par.casesLibres) ? par.casesLibres : 1);
  if(!x) return [];
  const def = LUNE_B[x.k], L = p.lune;
  const nomDe = e => `${LUNE_B[e.k].n} ${e.lvl}`;
  const pourquoi = x.source === 'cases'
    ? `${x.cases.libres ? `Plus qu'${x.cases.libres === 1 ? 'une case libre' : `${x.cases.libres} cases libres`}` : 'Plus une case libre'} sur ${x.cases.max} : chaque niveau de base lunaire en ajoute, et rien d'autre ne se pose sans elles.`
    : x.pour ? `${nomDe(x.pour)} l'exige d'abord${x.source === 'prio' ? ' : c\'est ta priorité sur cette lune' : ''}.`
    : x.source === 'prio' ? `Ta priorité sur cette lune : ${LUNE_B[x.k].n} ${x.cible}.`
    : `Ordre par défaut des lunes : ${luneOrdre().map(nomDe).join(', ')}. Une priorité posée sur la lune passe devant.`;
  const occ = luneFileOccupee(p);
  const encours = x.enCours ? ` Après ${nomDe(x.enCours)}, en cours jusqu'à ${formatTime(x.enCours.end)}.`
    : occ ? ` La file de la lune est prise jusqu'à ${formatTime(occ.end)}.` : '';
  // ENH-639 : ce que l'ordre a écarté, et pourquoi
  const sautes = (x.sautes || []).map(e => ` ${nomDe(e)} sautée : ${e.raison}.`).join('');
  return [{valeur:x.k + x.lvl, cost:levelCost(def, x.lvl),
    vars:{lune:luneNomDe(p), quoi:def.n, niveau:x.lvl, detail:pourquoi + sautes + encours, occupee:!!occ,
      stock:L.stock ? [L.stock.m, L.stock.c, L.stock.d] : null, go:luneUrl(p, lunePage(x.k))}}];
};
/* ENH-636 : une planète vue par une phalange ennemie expose chaque retour de
   sa flotte. Garée sur sa lune, la flotte ne se voit plus. La carte de
   Maintenant (missionsQuai) en retire les transports prévus dans l'heure. */
EVAL.luneQuai = p => {
  const x = quaiAGarer(p, Date.now());
  if(!x) return [];
  const par = x.vue.par.map(v => v.nom).filter((j, i, a) => j && a.indexOf(j) === i);
  return [{valeur:p.lune.gid, vars:{lune:luneNomDe(p), ships:x.ships, joueurs:par,
    titre:`Gare ${shipList(x.ships)} de ${p.name} sur ${luneNomDe(p)}`,
    detail:`${p.name} est à portée de la phalange de ${par.join(', ') || 'un voisin'} : chaque départ et chaque retour s'y voit, et une frappe peut se caler sur l'arrivée. Posée sur la lune, la flotte échappe à la phalange, pas à une sonde.`}}];
};
/* Le jeu dit son énergie libre mines bridées ; le moteur les compte à 100 %.
   La marge est donc ce qui resterait une fois le bridage levé. */
EVAL.minesThrottled = p => {
  const br = bridage(p); if(!br) return [];
  const pr = production(p), marge = Math.round(pr.eBal - br.extra);
  if(marge >= 0) return [{valeur:'remonter', vars:{sev:'good', titre:'Remonter les mines à 100 %',
    detail:`Tu les as bridées à ${br.min} %. L'énergie suffit de nouveau : il en resterait ${marge} de libre une fois les mines remontées.`}}];
  if(pr.factor >= 1) return [{valeur:'bridees', vars:{sev:'warn', titre:`Mines bridées à ${br.min} %`,
    detail:`Il manque ${-marge} d'énergie pour les remonter à 100 %. Monte la centrale solaire, je te dirai quand les remonter.`}}];
  return [];
};
/* Une option écartée ne se dit que si elle aurait été la moins chère : sinon
   l'avertissement ferait regretter un réglage qui ne changeait rien. Elle ne
   parle que quand l'énergie manque et que la règle d'énergie est allumée. */
EVAL.energyOptionSkipped = p => {
  if(!(production(p).factor < 1) || foreusesFin(p) || !regleActive('RES_ENERGY_NEGATIVE')) return [];
  const opts = energyOptions(p), best = opts.filter(o => o.prete)[0];
  return opts.filter(o => !o.prete && (!best || o.perPoint < best.perPoint)).map(o => ({valeur:o.kind, vars:{sev:'warn',
    titre:o.kind === 'sats' ? 'Satellites écartés' : 'Fusion écartée',
    detail:`${energyLine(o)} : moins cher par point d'énergie que ${best ? best.label.toLowerCase() : 'la centrale'}, mais ${o.pourquoiPas}.${o.kind === 'sats' ? ' Un satellite part en débris au premier raid, et l\'énergie retombe avec lui.' : ''}`}}));
};
EVAL.labNetworkGap = p => {
  if(rechercheEnCours()) return [];
  const r = laboEnRetard(p); if(!r) return [];
  return [{valeur:`${r.niveau}:${r.centre}`, cost:levelCost(B.lab, r.niveau + 1), repond:{kinds:['b'], ks:['lab']}, vars:r}];
};
/* ENH-614 : une seule carte pour l'empire, portée par le centre. Elle ne fait
   que conseiller : les priorités et le plan restent ceux du joueur. */
EVAL.researchSpeed = (p, prm) => {
  const c = labPlanet(); if(!c || c.id !== p.id) return [];
  const ph = phaseVitesse(Math.max(1, +prm.niveauNouveauLabo || 10));
  if(!ph || ph.gain * 100 < (+prm.gainMin || 0)) return [];
  if(+prm.dureeMinH > 0 && ph.dureeAvant < prm.dureeMinH * 3600) return [];
  const nom = id => (S.planets.find(x => x.id === id) || {}).name || id;
  // Les niveaux d'un même labo se lisent d'un trait : « Erablis 6 → 10 ».
  const labos = [];
  for(const x of ph.pas.filter(x => x.kind === 'lab')){
    const l = labos.find(y => y.pid === x.pid);
    if(l){ l.a = x.a; l.cout = l.cout.map((v, j) => v + x.cout[j]); } else labos.push({pid:x.pid, de:x.de, a:x.a, cout:x.cout.slice()});
  }
  const irn = ph.pas[ph.pas.length - 1];
  const etapes = labos.map(l => `${nom(l.pid)} : Laboratoire de recherche ${l.de} → ${l.a} (${coutTexte(l.cout)})`)
    .concat(`Réseau de recherche intergalactique ${irn.lvl} (${coutTexte(irn.cout)})`);
  const pct = `−${Math.round(ph.gain * 100)} %`;
  const fin = Math.max(0, ...(S.timers || []).filter(t => t.kind === 't' && !t.done && t.end > Date.now()).map(t => t.end));
  const creux = fin ? ` La recherche en cours finit à ${formatTime(fin)} : c'est le prochain creux.` : '';
  const titre = ph.v && ph.dureeAvant > 0 ? `${T[ph.v.k].n} ${ph.v.lvl} en ${dur(ph.dureeApres)} au lieu de ${dur(ph.dureeAvant)} (${pct})` : `recherches ${pct}`;
  return [{valeur:`${ph.avant}:${ph.apres}`, cost:ph.cout, repond:{kinds:['t'], tk:'irn', partout:true},
    vars:{titre, pct, avant:ph.avant, apres:ph.apres, irn:irn.lvl, phase:etapes.join(', puis '), cout:coutTexte(ph.cout),
      ordre:(labos.length ? 'Monte les labos dans un creux entre deux recherches : le jeu refuse toute montée de labo pendant une recherche.' + creux + ' ' : '')
        + 'Lance l\'IRN en dernier, c\'est elle-même une recherche, puis reprends ta priorité.'}}];
};
EVAL.colonySlotFree = p => {
  const f = coloFrom();
  if(!f || f.id !== p.id || S.planets.length >= maxPlanets() || colSentNow()) return [];
  return [{valeur:`${S.planets.length}/${maxPlanets()}`, repond:{kinds:['ship', 'fleet'], partout:true},
    vars:{planetes:S.planets.length, max:maxPlanets(), astro:S.tech.astro,
      note:S.day.focus === 'eco' ? ' Avec « Économie pure », le plan ne colonise pas de lui-même : c\'est à toi de lancer le vaisseau.' : ''}}];
};
/* La recherche de tête, impayable au centre, payable ici avec un labo qui
   remplit le prérequis. Une seule planète le dit : la première qui peut. */
function rechercheAilleurs(){
  const lab = labPlanet(); if(!lab || rechercheEnCours()) return null;
  const R = nextResearch().list[0]; if(!R) return null;
  const c = levelCost(T[R.k], R.lvl), peut = q => { const st = stockNow(q); return c.every((x, j) => x <= st[j]); };
  if(peut(lab)) return null;
  const q = S.planets.find(x => x.id !== lab.id && labOkPour(R.k, x) && peut(x));
  return q ? {R, c, q} : null;
}
EVAL.researchElsewhere = p => {
  const r = rechercheAilleurs(); if(!r || r.q.id !== p.id) return [];
  return [{valeur:`${r.R.k}${r.R.lvl}`, cost:r.c, repond:{kinds:['t'], partout:true},
    vars:{recherche:`${T[r.R.k].n} ${r.R.lvl}`, depuis:p.name}}];
};
EVAL.techBelow = (p, prm, r) => {
  const lab = labPlanet();
  if(!lab || lab.id !== p.id || !aSoi(T, r.tech) || !profilVise(r)) return [];
  const n = S.tech[r.tech] || 0;
  if(!(n < prm.niveauCible)) return [];
  return [{valeur:String(n), cost:levelCost(T[r.tech], n + 1), repond:{kinds:['t'], partout:true, tk:r.tech},
    vars:{niveau:n, cible:prm.niveauCible, style:(PROFILS.styles[S.profil.style] || {}).n || '', pct:hyperCargoPct()}}];
};
