/* ---------- les missions Orion (ENH-697) ----------
   Le Scanner d'anomalies interstellaires trouve des missions ; une flotte les
   remplit ; la récompense s'encaisse contre du lithium, dans l'heure qui suit
   la dernière vague, sinon elle est perdue.

   Le copilote ne propose que les livraisons PvE : des transporteurs seuls, que
   personne ne peut attaquer là-bas. Combats et PvP demandent un choix que le
   plan ne sait pas faire à la place du joueur.

   Tout vient des pages que le joueur ouvre lui-même (content.js `lireOrion`).
   Aucune alarme ni notification : Gameforge les interdit aux extensions. */
import { S } from '../core/etat.js';
import { fmt, planetRef } from '../core/format.js';
import { mse } from '../economie/production.js';
import { REGLES } from '../regles/fichier.js';
import { isNight } from '../plan/nuit.js';
import { distance, flotteAuSol, parseC, shipStats } from './vaisseaux.js';

/** Préfixe du refus d'une anomalie : `m:orion-mission:1:97:15`. */
const NON_ORION = 'm:orion-mission:';

/** Réglages des missions Orion, lus dans rules.json (`orion`). */
export function orionReglages(){
  const f = REGLES.orion && typeof REGLES.orion === 'object' ? REGLES.orion : {};
  const lit = (v, d) => v != null && v !== '' && Number.isFinite(+v) && +v >= 0 ? +v : d;
  return {metalParLithium:lit(f.metalParLithium, 3), gainMin:lit(f.gainMin, 50000), scansReserve:lit(f.scansReserve, 5), heuresNon:lit(f.heuresNon, 24)};
}

/**
 * Fond le relevé du worker dans l'état. Tout est revérifié : ces valeurs
 * viennent de la page.
 * @param {object} o le relevé (background.js `fondOrion`)
 */
export function orionRecoit(o){
  if(!o || typeof o !== 'object') return;
  const n = v => v != null && Number.isFinite(+v) && +v >= 0 ? +v : null;
  const anomalies = (Array.isArray(o.anomalies) ? o.anomalies : []).filter(a => a && parseC(a.cible) && Array.isArray(a.gains) && n(a.cout) != null)
    .map(a => ({nom:String(a.nom || 'Anomalie'), cible:a.cible, niveau:n(a.niveau), minutes:n(a.minutes), vagues:n(a.vagues),
      livraison:!!a.livraison, pvp:!!a.pvp, cout:n(a.cout), gains:[0, 1, 2].map(j => n(a.gains[j]) || 0), autres:n(a.autres) || 0}));
  S.orion = {gain:!!o.gain, gainAt:n(o.gainAt) || 0, at:n(o.at) || 0, gid:String(o.gid || ''), lithium:n(o.lithium), reservoir:n(o.reservoir),
    sansFlotte:n(o.sansFlotte) || 0, places:Array.isArray(o.places) ? [n(o.places[0]) || 0, n(o.places[1]) || 0] : null, coutScan:n(o.coutScan), anomalies};
}

/** Le joueur a-t-il demandé les cartes Orion ? Réglages › Ma journée, coupé par défaut. */
export function orionActif(){ return !!(S.day && S.day.orion); }

/** L'adresse d'un onglet du scanner, sur une planète si elle est nommée. */
function orionUrl(onglet, p){
  return S.host ? `https://${S.host}/game/index.php?page=ingame&component=orion&tab=${onglet}${p && p.gid ? `&cp=${p.gid}` : ''}` : null;
}

/** Ce que les transporteurs posés sur cette planète peuvent emporter. */
function souteAuSol(p, now){
  const sol = flotteAuSol(p, now);
  return ['lc', 'sc'].reduce((s, k) => s + (sol[k] || 0) * shipStats(k).cargoEff, 0);
}

/**
 * La planète d'où remplir une mission : la plus proche qui a un scanner (le jeu
 * n'ouvre la page que là) et une soute d'au moins ce que la mission rapporte.
 * Le jeu demande « au moins autant de fret que la flotte en approche » sans
 * dire combien avant l'ouverture de la mission : la récompense en est
 * l'estimation.
 * @returns {{p:object, dist:number}|null}
 */
export function orionDepart(a, now = Date.now()){
  const vers = parseC(a.cible), fret = a.gains[0] + a.gains[1] + a.gains[2];
  return (S.planets || []).filter(p => parseC(p.coords) && (p.scan > 0 || (p.scan == null && p.gid && p.gid === S.orion.gid)) && souteAuSol(p, now) >= Math.max(1, fret))
    .map(p => ({p, dist:distance(parseC(p.coords), vers)})).sort((x, y) => x.dist - y.dist)[0] || null;
}

/** Ce qu'une mission laisse une fois le lithium payé, en équivalent métal. */
export function orionNet(a){ return Math.round(mse(...a.gains) - a.cout * orionReglages().metalParLithium); }

/** « Non » sur une anomalie, tant qu'il tient. */
function refusee(cible, now){
  const t = S.daily && S.daily.no && S.daily.no[NON_ORION + cible];
  return !!t && now - t < orionReglages().heuresNon * 3600e3;
}
/** Oublie les « Non » échus : une nouvelle anomalie peut revenir au même endroit. */
export function orionRefusSain(now = Date.now()){
  const no = S.daily && S.daily.no;
  if(!no || typeof no !== 'object') return;
  for(const k of Object.keys(no)) if(k.startsWith(NON_ORION) && !refusee(k.slice(NON_ORION.length), now)) delete no[k];
}

/**
 * Les cartes Orion du moment. Une seule à la fois parmi envoyer, choisir et
 * scanner : chacune est l'étape qui précède la suivante.
 * @param {number} now instant, en ms
 * @param {number[]|null} fs emplacements de flotte [pris, total]
 * @returns {object[]} missions du jour, au format de dailyMissions
 */
export function orionCartes(now, fs){
  const o = S.orion, out = [];
  // ENH-701 : le gain par mission reste petit face à une expédition ; qui n'y joue pas n'a pas à voir ces cartes.
  if(!o || !orionActif()) return out;
  const r = orionReglages();
  if(o.gain) out.push({id:'orion-gain', q:'Exploration', every:1, sev:'warn', url:orionUrl('missions'),
    what:'Récupérer ta récompense Orion',
    why:'Le jeu signale une récompense de mission d\'anomalie à encaisser. Elle disparaît une heure après la dernière vague, sans compensation.',
    how:['Ouvrir mène à l\'Aperçu des missions : clique sur <b>Récupérer les récompenses</b>.',
      ...(o.lithium != null ? [`L'encaissement se paie en lithium : ${fmt(o.lithium)} au dernier relevé.`] : [])]});
  // Sans emplacement de flotte, aucune des étapes suivantes ne peut aboutir.
  if(fs && fs[0] >= fs[1]) return out;
  if(o.sansFlotte > 0){
    const n = o.sansFlotte;
    out.push({id:'orion-envoi', q:'Exploration', every:1, sev:'warn', url:orionUrl('missions'),
      what:n > 1 ? `Envoyer une flotte vers tes ${n} missions Orion` : 'Envoyer une flotte vers ta mission Orion',
      why:`${n > 1 ? 'Ces missions sont ouvertes' : 'Cette mission est ouverte'} et aucune de tes flottes n'y va. Tout le monde la voit dans la Galaxie, et elle finit par disparaître.`,
      how:['L\'Aperçu des missions dit la soute demandée par chaque vague.', 'Pour une livraison, des transporteurs seulement : un seul vaisseau de combat et tu n\'as aucune récompense.',
        'Reste sur place jusqu\'à la dernière vague.']});
    return out;
  }
  if(!o.places || o.places[0] >= o.places[1] || o.lithium == null) return out;
  const valables = o.anomalies.filter(a => a.livraison && !a.pvp && a.cout <= o.lithium && orionNet(a) >= r.gainMin);
  /* Une mission qui finit pendant la nuit perd sa récompense : l'heure pour
     l'encaisser passe avant le réveil. Le trajet s'ajoute à la durée, il n'est
     pas connu ici : la marge d'une heure le couvre en partie. */
  const encaissable = a => { const fin = now + (a.minutes || 0) * 60e3; return !isNight(fin) && !isNight(fin + 3600e3); };
  const choix = valables.filter(a => encaissable(a) && !refusee(a.cible, now)).map(a => ({a, net:orionNet(a), de:orionDepart(a, now)}))
    .filter(x => x.de).sort((x, y) => y.net - x.net)[0];
  if(choix){
    const {a, net, de} = choix, lots = ['métal', 'cristal', 'deutérium'].map((nom, j) => a.gains[j] ? `${fmt(a.gains[j])} de ${nom}` : '').filter(Boolean);
    out.push({id:`orion-mission:${a.cible}`, q:'Exploration', every:1, sev:'info', tags:[planetRef(de.p)], p:S.planets.indexOf(de.p), url:orionUrl('scanner', de.p),
      what:`${a.nom} Orion en ${a.cible}, depuis ${planetRef(de.p)}`,
      why:`Livraison sans combat, sans attaque possible d'un autre joueur. Récompense annoncée : ${lots.join(', ')}, contre ${fmt(a.cout)} de lithium. Une fois le lithium payé, il reste environ ${fmt(net)} en équivalent métal.${a.minutes ? ` Durée : ${Math.floor(a.minutes / 60)} h ${String(a.minutes % 60).padStart(2, '0')}, ${a.vagues || 1} vague${a.vagues > 1 ? 's' : ''}.` : ''}`,
      how:[`Ouvrir mène au Scanner depuis ${planetRef(de.p)}, la plus proche qui a la soute : clique sur <b>Rechercher</b> sur la mission niveau ${a.niveau}.`,
        'Puis, dans l\'Aperçu des missions, envoie des transporteurs seulement. Le jeu y dit la soute demandée ; l\'estimation du copilote est la taille de la récompense.',
        'Reviens encaisser dans l\'heure qui suit la dernière vague. Le deutérium du trajet n\'est pas compté.']});
    return out;
  }
  /* Une livraison valable déjà scannée mais écartée (nuit, soute, « Non ») :
     un scan de plus dépenserait du lithium sans rien débloquer. */
  if(valables.length || !o.coutScan || o.lithium < o.coutScan * r.scansReserve || isNight(now)) return out;
  out.push({id:'orion-scan', q:'Exploration', every:6, sev:'info', url:orionUrl('scanner'),
    what:'Chercher une mission Orion',
    why:`${o.anomalies.length ? 'Aucune des anomalies scannées n\'est une livraison sans combat qui rapporte plus que son lithium' : 'Aucune anomalie scannée'}, et tu peux encore ouvrir ${o.places[1] - o.places[0]} mission${o.places[1] - o.places[0] > 1 ? 's' : ''}. Lithium : ${fmt(o.lithium)}${o.reservoir ? ` sur ${fmt(o.reservoir)}` : ''}.`,
    how:[`Scanner coûte ${fmt(o.coutScan)} de lithium.`, 'Vise les livraisons PvE. Plus l\'anomalie est loin, plus elle rapporte, mais plus le trajet est long.']});
  return out;
}
