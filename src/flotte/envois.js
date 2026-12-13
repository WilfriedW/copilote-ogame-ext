/* ---------- les envois préparés, puis vus partir ----------
   « Préparer » ouvre le formulaire de envoiFlotte du jeu ; l'envoi reste le clic du
   joueur, et le copilote ne le voit pas : la page Flotte, relue après l'envoi,
   ne montre pas les vols tant que l'encart des événements est fermé. Sans
   rien de plus, la destination gardait son besoin entier et la carte
   reproposait le même transfert (ISS-161).

   Ce que la page relue montre, en revanche, ce sont les vaisseaux à quai :
   ceux qui viennent de partir n'y sont plus. Un envoi préparé dont les
   vaisseaux ont quitté la source compte donc comme un vol « supposé », qui
   livre sa charge à l'heure prévue — jusqu'à ce que le vrai vol soit lu, qui
   prend alors sa place. Rien n'est envoyé ni cliqué : on lit, on retient. */
import { S } from '../core/etat.js';
import { regleParam } from '../regles/moteur.js';
import { flight } from './vaisseaux.js';

const ENVOIS_MAX = 20;
/* Combien de temps un envoi préparé attend d'être vu partir, en heures. */
const envoiAttenteMs = () => regleParam('RES_STORAGE_FULL', 'envoiAttente', 2) * 3600e3;
/* Un vol supposé arrivé reste compté comme un vol arrivé (S.arrived) : sa
   charge est sur la planète, mais le stock lu avant son arrivée ne la porte pas. */
const ENVOI_GARDE = 12 * 3600e3;
const envoiFlotte = o => o && typeof o === 'object' && !Array.isArray(o)
  ? Object.fromEntries(Object.entries(o).filter(([, n]) => Number.isFinite(+n) && +n > 0).map(([k, n]) => [k, +n])) : {};
const envoiCoords = c => typeof c === 'string' && /^\d+:\d+:\d+$/.test(c);
const envoiMission = m => m === 3 || m === 4;

/** La liste relue du stockage : ce qui n'a pas la forme attendue tombe. */
function envoisLus(){
  const l = Array.isArray(S.envois) ? S.envois : [];
  S.envois = l.filter(e => e && envoiCoords(e.de) && envoiCoords(e.dest) && envoiMission(+e.mission) && Number.isFinite(+e.at) && Array.isArray(e.charge))
    .slice(-ENVOIS_MAX);
  for(const e of S.envois){ e.ships = envoiFlotte(e.ships); e.avant = envoiFlotte(e.avant); }
  return S.envois;
}

/**
 * Retient l'envoi que « Préparer » vient d'ouvrir, avec les vaisseaux à quai
 * de la source à cet instant : c'est leur baisse qui dira qu'il est parti.
 * @param {{de:string, dest:string, mission:number, ships:object, charge:number[]}} x
 */
export function envoiPrepare(x, now){
  const p = x && S.planets.find(q => q.coords === x.de);
  if(!p || !envoiCoords(x.dest) || !envoiMission(+x.mission)) return;
  const e = {de:x.de, dest:x.dest, mission:+x.mission, ships:envoiFlotte(x.ships), avant:envoiFlotte(p.ships),
    charge:[0, 1, 2].map(j => Math.max(0, Math.floor(+(x.charge || [])[j] || 0))), at:now, parti:0};
  /* Un second clic sur le même trajet remplace le premier : c'est le même envoi. */
  S.envois = envoisLus().filter(y => y.parti || y.de !== e.de || y.dest !== e.dest).concat([e]);
}

/** Le vrai vol, lu dans le jeu, qui correspond à cet envoi. */
function envoiVolLu(e){
  const tol = 30 * 60e3, de = e.parti || e.at;
  return (S.moves || []).concat(S.arrived || []).some(m => m && !m.ret && m.origin === e.de && m.dest === e.dest
    && envoiMission(+m.mission) && m.arrival * 1000 > de && (!e.arrivee || Math.abs(m.arrival * 1000 - e.arrivee) < tol));
}

/**
 * Après chaque relevé : un envoi dont les vaisseaux ont quitté la source est
 * parti, un envoi que le jeu montre en vol cède la place au vrai vol, un envoi
 * jamais parti expire. Appelée par le relevé, une fois les vaisseaux relus.
 */
export function envoisSuivis(now){
  S.envois = envoisLus().filter(e => {
    if(envoiVolLu(e)) return false;
    if(e.parti) return now < e.arrivee + ENVOI_GARDE;
    const p = S.planets.find(q => q.coords === e.de);
    if(p && (p.shipsAt || 0) > e.at){
      /* La moitié au moins de chaque type préparé a quitté le quai : le
         joueur a pu retoucher le nombre, pas envoyer autre chose. Le relevé
         de la page ouverte par Préparer, lui, montre le quai intact. */
      const types = Object.entries(e.ships);
      const partis = types.length && types.every(([k, n]) => (e.avant[k] || 0) - ((p.ships || {})[k] || 0) >= Math.ceil(n / 2));
      if(partis){
        const fl = flight(e.de, e.dest, e.ships, 100);
        e.parti = p.shipsAt; e.arrivee = p.shipsAt + (fl ? fl.secs * 1000 : 0);
        return true;
      }
    }
    return now - e.at < envoiAttenteMs();
  });
}

/** L'envoi préparé, pas encore vu partir, de `de` vers `dest`. */
export function envoiEnAttente(de, dest){
  const now = Date.now();
  return envoisLus().find(e => !e.parti && e.de === de && e.dest === dest && now - e.at < envoiAttenteMs()) || null;
}

let attenteAt = new Map();
/* Disparu du suivi parce que son délai d'attente est passé, pas parti. */
const envoiExpire = (k, now) => attenteAt.has(k) && now - attenteAt.get(k) >= envoiAttenteMs();
/**
 * Les trajets (« de>dest ») dont l'envoi préparé attendait encore son départ.
 * Pris avant un relevé, comparé après par `envoisPartisDepuis`.
 * @returns {Set<string>}
 */
export function envoisEnAttente(){
  attenteAt = new Map(envoisLus().filter(e => !e.parti).map(e => [e.de + '>' + e.dest, e.at]));
  return new Set(attenteAt.keys());
}
/**
 * ISS-566 : les trajets qui attendaient avant le relevé et que le relevé vient
 * de voir partir (vaisseaux sortis du quai, ou vol lu dans le jeu). Un envoi
 * simplement expiré n'en est pas : sa carte reste.
 * @param {Set<string>} avant `envoisEnAttente()` d'avant le relevé
 * @param {number} now
 * @returns {string[]}
 */
export function envoisPartisDepuis(avant, now){
  const apres = new Map(envoisLus().map(e => [e.de + '>' + e.dest, e]));
  return [...avant].filter(k => apres.has(k) ? !!apres.get(k).parti : !envoiExpire(k, now));
}
