/* ---------- qui te voit à la phalange ----------
   ENH-635 (Geof, 2026-12-19) : le 19/12, une attaque est partie d'une lune
   ennemie dans le même système que Poutinia ; avec une phalange, son joueur
   voyait chaque retour d'expédition et pouvait caler sa frappe dessus. Une
   flotte qui part d'une planète, ou y arrive, se lit à la phalange ; une
   flotte qui part d'une lune ou y arrive, non. Savoir quelles planètes sont
   vues est la base des cartes de lune (quai, nuit, expéditions).

   Tout vient de l'univers publié (`universe.xml` : la lune de chaque planète)
   et de `players.xml` (statut, alliance). Le niveau de phalange d'une lune
   n'est dans aucune API, et la messagerie n'en publie pas (le rapport
   d'espionnage n'a pas d'attribut de bâtiments) : il est supposé, et la carte
   le dit. */
import { S } from '../core/etat.js';
import { API } from '../core/serveur.js';
import { REGLES } from '../regles/fichier.js';
import { parseC } from '../flotte/vaisseaux.js';
import { sysDiff } from '../univers/univers.js';

const PHALANGE_DEFAUT = {niveauSuppose: 5, ignorerInactifs: true, ignorerAllies: true};
function phalangeReglages(){
  const r = REGLES && REGLES.phalange && typeof REGLES.phalange === 'object' ? REGLES.phalange : {};
  return Object.assign({}, PHALANGE_DEFAUT, r);
}

/**
 * Portée d'une phalange de niveau L, en systèmes de la même galaxie.
 * @param {number} L niveau
 * @returns {number} L² − 1, jamais négative
 */
export function porteePhalange(L){
  const n = Math.max(0, Math.trunc(+L) || 0);
  return Math.max(0, n * n - 1);
}

let _lunesCle = null, _lunes = [];
/**
 * Les lunes ennemies de l'univers publié : ni les miennes, ni celles de mon
 * alliance, ni celles d'un joueur inactif (selon `rules.json` › phalange).
 * @returns {Array<{coords: string, joueur: string, nom: string, niveau: number, suppose: boolean, portee: number}>}
 */
export function lunesEnnemies(){
  if(!API || !Array.isArray(API.planets)) return [];
  const R = phalangeReglages();
  const cle = [API.at && API.at.universe, API.at && API.at.players, S.me, JSON.stringify(R)].join('|');
  if(cle === _lunesCle) return _lunes;
  const joueurs = API.players || {};
  const monAlliance = (joueurs[S.me] || [])[2] || '';
  const niveau = Math.max(0, Math.trunc(+R.niveauSuppose) || 0);
  const out = [];
  for(const x of API.planets){
    // une ligne lue par une version d'avant ENH-623 n'a pas de lune
    if(!x || x[4] == null || String(x[1]) === String(S.me)) continue;
    const [nom = '', statut = '', alliance = ''] = joueurs[x[1]] || [];
    if(R.ignorerInactifs && /[iI]/.test(statut)) continue;
    if(R.ignorerAllies && monAlliance && String(alliance) === String(monAlliance)) continue;
    out.push({coords: x[0], joueur: String(x[1]), nom: nom || `joueur ${x[1]}`, niveau, suppose: true, portee: porteePhalange(niveau)});
  }
  _lunesCle = cle; _lunes = out;
  return out;
}

/**
 * Une planète du joueur est-elle vue par une phalange ennemie ? Une phalange
 * ne voit que des planètes : la lune du joueur n'est jamais vue.
 * @param {object} p planète de l'état
 * @returns {{vue: boolean, par: Array<{coords: string, joueur: string, nom: string, distance: number, niveau: number, suppose: boolean}>}}
 */
export function planeteVue(p){
  const c = parseC(p && p.coords);
  if(!c) return {vue: false, par: []};
  const par = [];
  for(const l of lunesEnnemies()){
    const d = parseC(l.coords);
    if(!d || d[0] !== c[0]) continue;
    const ecart = sysDiff(c[1], d[1]);
    if(ecart <= l.portee) par.push({coords: l.coords, joueur: l.joueur, nom: l.nom, distance: ecart, niveau: l.niveau, suppose: l.suppose});
  }
  par.sort((a, b) => a.distance - b.distance);
  return {vue: par.length > 0, par};
}

/**
 * ENH-639 : une planète ennemie active est-elle à portée d'une phalange de
 * niveau L posée sur la lune en `coords` ? Ce que la phalange du joueur
 * verrait : les planètes (pas les lunes) des joueurs actifs, hors les
 * miennes et celles de mon alliance (selon `rules.json` › phalange).
 * @param {string} coords la planète qui porte la lune
 * @param {number} L niveau de phalange envisagé
 * @returns {boolean}
 */
export function ennemiAPortee(coords, L){
  const c = parseC(coords);
  if(!c || !API || !Array.isArray(API.planets)) return false;
  const R = phalangeReglages(), joueurs = API.players || {};
  const monAlliance = (joueurs[S.me] || [])[2] || '', portee = porteePhalange(L);
  return API.planets.some(x => {
    if(!x || String(x[1]) === String(S.me)) return false;
    const [, statut = '', alliance = ''] = joueurs[x[1]] || [];
    // vacances et bannis ne jouent pas : rien à surveiller chez eux
    if(/[iIvb]/.test(statut)) return false;
    if(R.ignorerAllies && monAlliance && String(alliance) === String(monAlliance)) return false;
    const d = parseC(x[0]);
    return !!d && d[0] === c[0] && sysDiff(c[1], d[1]) <= portee;
  });
}
