/* ---------- deux postes, un seul plan ----------
   Le stockage local ne voyage pas : sur un deuxième ordinateur le panneau
   repart d'une copie à lui, et ne propose pas la même chose. Ce qui se
   redécouvre en jouant — niveaux, files, relevé de l'empire — reste local :
   chaque poste le relit des pages du jeu, et le partager donnerait au poste en
   retard le pouvoir d'écraser le poste à jour. Ce que le joueur décide, lui, ne
   se redécouvre pas : c'est cela qui voyage.
   Le pid est tiré au sort à la création de la planète, donc propre au poste ;
   le gid vient du jeu et vaut sur les deux. Même règle qu'à la frontière de la
   page du jeu : on traduit en sortie et en entrée, et S ne garde jamais de gid.

   Domaine de l'issue #49 : ce qui voyage (`syncOut`, `syncPush`), ce qui
   revient (`syncApply`), le ménage des clés d'avant (`syncNettoie`) et
   l'enregistrement qui précède l'envoi (`save`, `saveFailed`). Les
   écoutes du stockage partagé restent dans app.js, à leur place dans l'ordre
   du démarrage. */
import { S, ecritEtat, oublieEcrit } from '../core/etat.js';
import { gidDe } from '../core/planetes.js';
import { render, sainEtat, publieLePlan, toast } from '../../app.js';
import { REGLES } from '../regles/fichier.js';
import { esc } from '../core/format.js';
import { formatTime } from '../core/temps.js';
/* gidDe, l'aller, vit dans src/core/planetes.js ; le retour, qui ne sert qu'ici, reste ici. */
export const pidDe = gid => { const p = (S.planets || []).find(x => x.gid != null && String(x.gid) === String(gid)); return p ? p.id : null; };
/* Une recherche ne porte pas de pid : elle voyage telle quelle.
   L'ordre des clés compte, et c'est tout sauf cosmétique : syncApply compare au
   JSON, et le stockage partagé nous renvoie notre propre écriture. Reconstruite
   clé par clé dans un autre ordre, elle revenait méconnaissable — S.prio était
   remplacé, chg passait à vrai, et render() repassait toutes les dix secondes.
   Le joueur voyait le volet qu'il venait d'ouvrir se refermer sous ses doigts.
   On rebâtit donc dans l'ordre exact où prioPose range. */
export function prioOut(l){
  return (l || []).map(e => {
    if(!e || e.kind === 't' || !e.pid) return e;
    const gid = gidDe(e.pid); if(gid == null) return e;
    const o = {kind:e.kind, gid, k:e.k, lvl:e.lvl};
    if(Number.isInteger(e.puis)) o.puis = e.puis;
    return o;
  });
}
export function prioIn(l){
  return (l || []).map(e => {
    if(!e || e.gid == null) return e;
    // planète pas encore relevée ici : l'entrée attend, applyGame repassera
    const pid = pidDe(e.gid); if(!pid) return e;
    const o = {kind:e.kind, pid, k:e.k, lvl:e.lvl};
    if(Number.isInteger(e.puis)) o.puis = e.puis;
    return o;
  });
}
/* ENH-446 : un chemin engagé voyage d'un poste à l'autre. Sa clé et ses
   convois nomment des planètes : par leur gid, comme une priorité. Un chemin
   dont une planète n'a pas de gid reste sur ce poste. */
const gidPl = i => { const p = (S.planets || [])[i]; return p ? gidDe(p.id) : null; };
export function cheminOut(m){
  const out = {};
  for(const [k, e] of Object.entries(m || {})){
    const [kind, pid, c, lvl] = k.split('|'), g = pid ? gidDe(pid) : '';
    if(g == null) continue;
    const etapes = (e.etapes || []).map(x => Object.assign({}, x, {de: x.de == null ? null : gidPl(x.de)}));
    out[[kind, g, c, lvl].join('|')] = Object.assign({}, e, {etapes});
  }
  return out;
}
export function cheminIn(m){
  const out = {};
  for(const [k, e] of Object.entries(m || {})){
    const [kind, g, c, lvl] = k.split('|'), pid = g ? pidDe(g) : '';
    if(!pid && g) continue;
    const etapes = (e.etapes || []).map(x => Object.assign({}, x, {de: x.de == null ? null : (S.planets || []).findIndex(p => p.id === pidDe(x.de))}));
    out[[kind, pid, c, lvl].join('|')] = Object.assign({}, e, {etapes});
  }
  return out;
}
/* ---------- ENH-509 : pid et gid dans ce qui voyage ----------
   Les réglages et les cartes du jour nomment des planètes au fil de leurs
   clés et de leurs valeurs : `daily.no['def:3i6muor:ll']`, `settings.grpPl`,
   `settings.secu.vaults`, `pasAvant`. Le pid y est un jeton de 7 caractères
   tiré au sort, que rien d'autre dans ces blocs ne peut imiter : on le
   remplace par `@<gid>` à la sortie, et l'inverse à l'entrée. Un `@<gid>` que
   ce poste ne connaît pas encore reste tel quel : il ne désigne rien ici, mais
   il revient intact au prochain envoi, au lieu de s'effacer chez l'autre. */
const SYNC_BORD = '[A-Za-z0-9_]';
const syncReEsc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function syncVersGids(v){
  if(v == null) return v;
  const ps = (S.planets || []).filter(p => p.id && p.gid != null);
  let j = JSON.stringify(v);
  for(const p of ps) j = j.replace(new RegExp(`(?<!${SYNC_BORD})${syncReEsc(p.id)}(?!${SYNC_BORD})`, 'g'), '@' + p.gid);
  return JSON.parse(j);
}
function syncVersPids(v){
  if(v == null) return v;
  const j = JSON.stringify(v).replace(/(?<![A-Za-z0-9_])@(\d+)(?![0-9])/g, (m, g) => pidDe(g) || m);
  return JSON.parse(j);
}
/* Les choix faits planète par planète (Empire, Défense) vivent dans
   S.planets, qui ne voyage pas : on n'en sort que ces champs-là, par gid. Ceux
   d'une planète que ce poste n'a pas encore relevée attendent dans
   `S.syncPlAttente`, pour repartir intacts. */
const SYNC_CHOIX_PLANETE = ['defModele', 'defPalier', 'satsOk'];
function syncPlanetesOut(){
  const out = Object.assign({}, S.syncPlAttente || {});
  for(const p of S.planets || []){
    if(p.gid == null) continue;
    const c = {};
    for(const k of SYNC_CHOIX_PLANETE) if(p[k] != null) c[k] = p[k];
    if(Object.keys(c).length) out[String(p.gid)] = c; else delete out[String(p.gid)];
  }
  return out;
}
function syncPlanetesIn(m){
  const connus = new Set((S.planets || []).filter(p => p.gid != null).map(p => String(p.gid)));
  const attente = Object.fromEntries(Object.entries(m || {}).filter(([g]) => !connus.has(g)));
  for(const p of S.planets || []){
    if(p.gid == null) continue;
    const c = (m || {})[String(p.gid)] || {};
    for(const k of SYNC_CHOIX_PLANETE){ if(c[k] != null) p[k] = c[k]; else delete p[k]; }
  }
  S.syncPlAttente = attente;
}
const syncBrut = k => ({out: () => syncVersGids(S[k]), in: v => { S[k] = syncVersPids(v); }});
/* Ce qui voyage, domaine par domaine. `prof` dit à quelle profondeur un bloc
   se fusionne : 1, champ par champ ; 2, entrée par entrée (une carte faite ou
   refusée est une entrée de `daily.done` ou `daily.no`) ; 0, le bloc entier,
   pour une liste dont l'ordre compte. */
const SYNC_DOMAINES = {
  settings: Object.assign({prof:1}, syncBrut('settings')),
  day: Object.assign({prof:1}, syncBrut('day')),
  expo: Object.assign({prof:1}, syncBrut('expo')),
  lf: Object.assign({prof:1}, syncBrut('lf')),
  raids: Object.assign({prof:1}, syncBrut('raids')),
  /* Une carte « Faite » ne vaut que sa période (24 h au plus) : les vieilles
     marques ne partent plus. Sans ce tri, `daily.done` grossissait de jour en
     jour jusqu'à passer les 8 Ko qu'une clé du stockage partagé admet, et
     tout l'envoi échouait d'un bloc. */
  daily: {prof:2, out: () => { const v = syncVersGids(S.daily); if(syncSimple(v) && syncSimple(v.done)){ const min = Date.now() - syncJours('faitJours', 2); v.done = Object.fromEntries(Object.entries(v.done).filter(([, x]) => !(+x < min))); } return v; }, in: v => { S.daily = syncVersPids(v); }},
  profil: Object.assign({prof:1}, syncBrut('profil')),
  pasAvant: Object.assign({prof:1}, syncBrut('pasAvant')),
  planetes: {prof:1, out: syncPlanetesOut, in: syncPlanetesIn},
  /* Une priorité posée sur une planète que le jeu ne nomme pas n'a pas de gid :
     l'envoyer la ferait disparaître au retour, puisque l'autre poste renverrait
     la liste sans elle. On n'envoie pas la liste, voilà tout. */
  prio: {prof:0, out: () => { const l = prioOut(S.prio); return l.every(e => !e || e.kind === 't' || e.gid != null) ? l : undefined; }, in: v => { S.prio = prioIn(v); }},
  centre: {prof:0, out: () => { const g = gidDe(S.centre); return g == null ? undefined : g; }, in: v => { const pid = pidDe(v); if(pid) S.centre = pid; }},
  chemin: {prof:1, out: () => cheminOut(S.chemin), in: v => { S.chemin = cheminIn(v); }},
};
/* ---------- ENH-509 : fusion champ par champ ----------
   Avant, chaque bloc voyageait entier : le dernier poste qui écrivait gagnait
   sur tous les réglages, y compris ceux qu'il n'avait pas touchés. Désormais
   chaque champ porte l'heure où ce poste l'a vu changer (`S.syncT`, propre au
   poste, envoyée à côté du bloc sous `sy:t:<domaine>`), et à la réception le
   plus récent gagne, champ par champ. Un retrait se date comme un ajout : la
   date reste après le champ, le temps que l'autre poste l'apprenne. */
const SYNC_SEP = '\u001f';
const syncSimple = v => v && typeof v === 'object' && !Array.isArray(v);
function syncAplatit(v, prof){
  const f = {};
  if(v === undefined) return f;
  if(prof === 0 || !syncSimple(v)){ f[''] = v; return f; }
  for(const [k, x] of Object.entries(v)){
    if(prof === 2 && syncSimple(x)) for(const [s, y] of Object.entries(x)) f[k + SYNC_SEP + s] = y;
    else f[k] = x;
  }
  return f;
}
/* Rebâtir dans l'ordre d'origine : syncApply compare au JSON, et un ordre
   changé passerait pour un changement (voir prioOut). Les sous-blocs vides
   d'avant restent : `daily.no` disparu ferait lever le plan. */
function syncRebatit(base, f, prof){
  if(prof === 0 || '' in f) return f[''];
  const o = {};
  if(prof === 2 && syncSimple(base)) for(const [k, x] of Object.entries(base)) if(syncSimple(x)) o[k] = {};
  for(const [p, x] of Object.entries(f)){
    const i = p.indexOf(SYNC_SEP);
    if(prof === 2 && i >= 0){ const k = p.slice(0, i); if(!syncSimple(o[k])) o[k] = {}; o[k][p.slice(i + 1)] = x; }
    else o[p] = x;
  }
  return o;
}
const syncJson = f => Object.fromEntries(Object.entries(f).map(([p, x]) => [p, JSON.stringify(x)]));
/* Ce que ce poste a vu en dernier, domaine par domaine : ce qui en diffère au
   prochain enregistrement est un geste du joueur, et prend l'heure. */
let syncVu = null;
const syncDates = d => { if(!syncSimple(S.syncT)) S.syncT = {}; if(!syncSimple(S.syncT[d])) S.syncT[d] = {}; return S.syncT[d]; };
/** Le point de départ : ce que l'état contient à l'ouverture n'est le geste de personne. */
export function syncVuInit(){
  syncVu = {};
  for(const [d, D] of Object.entries(SYNC_DOMAINES)) syncVu[d] = syncJson(syncAplatit(D.out(), D.prof));
}
/* Combien de jours une date de retrait reste après son champ : le temps que
   l'autre poste rouvre son panneau, pas plus, car ces dates voyagent aussi et
   pèsent dans la même limite de 8 Ko. rules.json `synchro` : `oubliJours`,
   et `faitJours` pour l'âge d'une carte faite qui voyage encore. */
function syncJours(k, d){
  const v = REGLES.synchro && +REGLES.synchro[k];
  return (Number.isFinite(v) && v >= 1 && v <= 365 ? v : d) * 864e5;
}
const syncOubliMs = () => syncJours('oubliJours', 7);
/**
 * Date les champs que ce poste a changés depuis la dernière fois.
 * @param {number} [now] l'heure du geste
 */
export function syncDate(now = Date.now()){
  if(!syncVu){ syncVuInit(); return; }
  for(const [d, D] of Object.entries(SYNC_DOMAINES)){
    const f = syncJson(syncAplatit(D.out(), D.prof)), avant = syncVu[d] || {}, t = syncDates(d);
    for(const p of new Set([...Object.keys(f), ...Object.keys(avant)])) if(f[p] !== avant[p]) t[p] = now;
    for(const p of Object.keys(t)) if(!(p in f) && now - t[p] > syncOubliMs()) delete t[p];
    syncVu[d] = f;
  }
}
export function syncOut(){
  const out = {};
  for(const [d, D] of Object.entries(SYNC_DOMAINES)){
    const v = D.out();
    if(v === undefined) continue;
    out['sy:' + d] = v;
    out['sy:t:' + d] = Object.assign({}, (S.syncT || {})[d] || {});
  }
  return out;
}
/** Ce que dit le témoin sous la Sauvegarde : dernier envoi, dernière réception, échec. */
export const SYNC_ETAT = {envoi: null, recu: null, erreur: null};
/* ISS-513 : le témoin se réécrit dès que l'état change. Un envoi réussi ne
   redessine rien d'autre : sans cela « envoyée à » n'apparaissait qu'au
   prochain passage par l'onglet, et le joueur croyait que rien ne partait. */
function syncMontre(){
  try{ const el = typeof document !== 'undefined' && document.getElementById('syncTemoin'); if(el) el.innerHTML = syncTemoin(); }
  catch(e){ console.error('Copilote : témoin de synchro non redessiné', e); }
}
/* save() part dès le chargement d'app.js : ce module est évalué avant lui,
   la minuterie existe donc déjà. */
let syncT = 0;
/* Le dernier envoi réussi, tel qu'il est parti : le même contenu ne repart
   pas. Chrome compte les écritures (120 par minute, 1 800 par heure), et le
   relevé appelle save() toutes les cinq secondes. */
let syncEnvoye = null;
/* Le stockage partagé compte les écritures à la minute : on groupe, plutôt que
   d'écrire à chaque clic. ISS-511 : un envoi prévu n'est jamais repoussé. Le
   relevé du jeu appelle save() toutes les cinq secondes ; remettre le délai à
   dix secondes à chaque fois, c'était ne jamais rien envoyer tant qu'une page
   du jeu restait ouverte. */
export function syncPush(){
  if(typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) return;
  if(syncT) return;
  syncT = setTimeout(() => {
    syncT = 0;
    try{
      const out = syncOut(), j = JSON.stringify(out);
      if(j === syncEnvoye) return;
      const r = chrome.storage.sync.set(out);
      if(r && r.then) r.then(() => { syncEnvoye = j; SYNC_ETAT.envoi = Date.now(); SYNC_ETAT.erreur = null; syncMontre(); }, syncFailed);
    }
    catch(e){ syncFailed(e); }
  }, 10000);
}
/* Le quota dépassé ou le navigateur déconnecté : le poste continue de jouer sur
   sa copie locale, mais le taire laisserait croire les deux postes d'accord. */
export function syncFailed(e){ SYNC_ETAT.erreur = String((e && e.message) || e || 'erreur inconnue'); syncMontre(); console.error('Copilote : synchro entre postes impossible', e); }
/* Un domaine reçu d'une version d'avant ENH-509, sans dates : il gagne en
   entier, comme avant. */
function syncFusionne(d, D, R, RT){
  const L = D.out(), LF = syncAplatit(L, D.prof), RF = syncAplatit(R, D.prof), t = syncDates(d);
  const M = Object.assign({}, LF);
  let pris = false, pousse = false;
  for(const p of new Set([...Object.keys(LF), ...Object.keys(RF), ...Object.keys(t), ...Object.keys(RT)])){
    const rt = +RT[p] || 0, lt = +t[p] || 0;
    /* À égalité (les deux sans date, ou notre propre écriture revenue), le
       stockage partagé l'emporte s'il a le champ : les deux postes convergent. */
    if(rt > lt || (rt === lt && p in RF)){
      if(p in RF){ if(JSON.stringify(M[p]) !== JSON.stringify(RF[p])){ M[p] = RF[p]; pris = true; } }
      else if(p in M){ delete M[p]; pris = true; }
      if(rt) t[p] = rt;
    } else if(lt > rt) pousse = true;
  }
  if(pris) D.in(syncRebatit(L, M, D.prof));
  return {pris, pousse};
}
/* Ce que notre propre écriture nous renvoie est déjà dans S : comparer évite le
   rendu pour rien, et surtout le va-et-vient entre deux panneaux ouverts. */
export function syncApply(d){
  if(!d) return;
  let chg = false, pousse = false, recu = false;
  for(const [k, D] of Object.entries(SYNC_DOMAINES)){
    const R = d['sy:' + k];
    if(R === undefined) continue;
    recu = true;
    const RT = d['sy:t:' + k];
    if(syncSimple(RT)){ const r = syncFusionne(k, D, R, RT); chg = chg || r.pris; pousse = pousse || r.pousse; }
    else{
      const avant = JSON.stringify(D.out());
      D.in(R);
      if(JSON.stringify(D.out()) !== avant) chg = true;
    }
  }
  /* ISS-511 : « reçue » veut dire que l'autre poste a apporté quelque chose.
     L'écho de notre propre écriture, et la relecture à l'ouverture d'un
     stockage déjà connu, ne comptent pas. */
  if(chg){ SYNC_ETAT.recu = Date.now(); syncMontre(); }
  /* Toujours, même sans changement vu : un bloc reçu peut être l'objet même
     de S (un panneau qui se renvoie sa copie), truqué en place. */
  if(recu) sainEtat();
  /* Ce qui vient d'arriver n'est pas un geste d'ici : syncDate ne doit pas le
     dater, sinon il repartirait comme neuf et l'emporterait partout. */
  if(syncVu && recu) for(const [k, D] of Object.entries(SYNC_DOMAINES)) if(d['sy:' + k] !== undefined) syncVu[k] = syncJson(syncAplatit(D.out(), D.prof));
  if(pousse) syncPush();
  if(!chg) return;
  /* On enregistre sans repasser par save() : renvoyer ce qu'on vient de recevoir
     n'apprendrait rien à personne. */
  try{ ecritEtat(); }catch(e){ saveFailed(e); }
  render();
  publieLePlan();
}
/* Ce que le stockage partagé garde d'une version d'avant. La campagne du mode
   lune (`sy:lune`) n'a plus de lecteur depuis le retrait du mode : on l'efface
   une fois, plutôt que de la laisser occuper le quota. Rien d'autre n'est
   touché — un choix du joueur ne se réécrit pas. */
export function syncNettoie(d){
  if(!d || d['sy:lune'] === undefined) return;
  try{ const r = chrome.storage.sync.remove('sy:lune'); if(r && r.catch) r.catch(syncFailed); }catch(e){ syncFailed(e); }
}
/* Une sauvegarde perdue en silence est pire qu'une erreur : l'écran montre la
   case cochée, et le rechargement suivant l'a oubliée. */
export function saveFailed(e){ oublieEcrit(); console.error('Copilote : sauvegarde impossible', e); try{ toast('Sauvegarde impossible : recharge le panneau'); }catch(err){} }
/* Écrire sur ce poste, puis pousser ce qui voyage : les deux vont ensemble,
   sinon un réglage changé ici n'arriverait jamais sur l'autre poste. */
export function save(){ try{ syncDate(); }catch(e){ console.error('Copilote : synchro, dates non posées', e); } try{ ecritEtat(); }catch(e){ saveFailed(e); } syncPush(); }
/**
 * ENH-509 : la ligne qui dit où en est la synchro entre postes, sous la
 * Sauvegarde. Un échec ne
 * se voyait que dans la console, et le joueur croyait ses deux Chrome d'accord.
 * @returns {string} du HTML échappé
 */
export function syncTemoin(){
  const e = SYNC_ETAT;
  if(e.erreur) return `Synchro entre tes Chrome en échec : ${esc(e.erreur)}. Ce poste garde sa copie.`;
  const l = [];
  if(e.envoi) l.push(`envoyée à ${esc(formatTime(e.envoi))}`);
  if(e.recu) l.push(`reçue à ${esc(formatTime(e.recu))}`);
  return l.length ? `Synchro entre tes Chrome : ${l.join(', ')}.` : 'Synchro entre tes Chrome : rien d\'envoyé ni reçu depuis l\'ouverture du panneau.';
}
