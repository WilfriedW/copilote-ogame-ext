/* ---------- le nom d'une nouvelle colonie (ENH-726) ----------
   Le jeu appelle « Colonie » toute planète neuve. Le nom proposé suit la façon
   dont le joueur a nommé les autres : un thème reconnu, sinon une dernière
   lettre par ressource. Rien n'est demandé au joueur : son modèle se lit dans
   ses planètes, et change avec elles.

   Domaine de la colonisation. Il ne lit que l'état et les groupes de
   ressource ; rien n'est écrit dans le jeu, le joueur copie le nom. */
import { S } from '../core/etat.js';
import { parseC } from '../flotte/vaisseaux.js';
import { groupesPlanetes, groupeDePosition } from '../plan/vocations.js';

/* Le ciel et ses mythes, un registre par ressource. L'ordre compte : le premier
   nom libre est proposé, et il ne doit pas changer d'un relevé à l'autre. */
const CIEL = {
  metal:['Apollo', 'Juno', 'Virgo', 'Calypso', 'Pluto', 'Cosmo', 'Dido', 'Leo', 'Vulcain', 'Titan', 'Hyperion', 'Ganymede'],
  crystal:['Vega', 'Aura', 'Luna', 'Electra', 'Capella', 'Aurora', 'Gaia', 'Carina', 'Maia', 'Altair', 'Bellatrix', 'Prisme'],
  deut:['Boreas', 'Ceres', 'Pallas', 'Eris', 'Helios', 'Phobos', 'Deimos', 'Antares', 'Hermes', 'Triton', 'Neptune', 'Europe'],
};
/* Les thèmes reconnus à leurs racines : `racines` sont les débuts de noms qui
   le trahissent, en plus de ses propres noms. Le climat suit la position, du
   plus chaud (cristal) au plus froid (deutérium). */
const THEMES = [
  // Le Québec latinisé de Geof : Poutinia, Saguenaia, Tourtierion, Montrealis…
  {racines:['poutin', 'saguen', 'canicul', 'tabarnak', 'erabl', 'montreal', 'tourtier', 'gaspes'],
    noms:{
      metal:['Chicoutimia', 'Abitibion', 'Gatinia', 'Laurentidis', 'Rimouskia', 'Charlevoia', 'Shawinigania', 'Maskinongis'],
      crystal:['Siropia', 'Estivalis', 'Cabanasucria', 'Moustikion', 'Terrassia', 'Guedillia', 'Cretonia', 'Festivalion'],
      deut:['Nordikia', 'Poudrerion', 'Verglassia', 'Nunavikis', 'Toundrion', 'Tuquia', 'Banquisia', 'Caribouia'],
    }},
];
/* Le nom que le jeu donne à une planète neuve, selon la langue du serveur. */
const PAR_DEFAUT = /^(colonie|colony|kolonie)$/i;
const nomNu = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Vrai tant qu'une planète porte le nom que le jeu lui a donné. */
export function planeteSansNom(p){ return !!p && PAR_DEFAUT.test(String(p.name || '').trim()); }

/** Le thème dont viennent au moins la moitié des noms, deux au minimum, ou null. */
function themeDe(noms){
  return THEMES.find(th => {
    const debuts = th.racines.concat(Object.values(th.noms).flat().map(nomNu));
    const n = noms.filter(x => debuts.some(d => nomNu(x).startsWith(d))).length;
    return n >= 2 && n*2 >= noms.length;
  }) || null;
}
/** La lettre qui finit les noms de chaque ressource, ou null s'il n'y a pas de
 *  règle : il faut deux ressources à lettre dominante, et des lettres
 *  différentes, sans quoi une rime de hasard passerait pour un modèle. */
function lettresParGroupe(planetes){
  const grp = groupesPlanetes(), out = {};
  for(const g of Object.keys(CIEL)){
    const fins = planetes.filter(p => grp[p.id] === g).map(p => nomNu(p.name).slice(-1)), n = {};
    for(const f of fins) n[f] = (n[f] || 0) + 1;
    const [l, c] = Object.entries(n).sort((a, b) => b[1] - a[1])[0] || [];
    // Deux tiers : un seul nom hors modèle ne l'efface pas.
    if(c >= 2 && c*3 >= fins.length*2) out[g] = l;
  }
  const l = Object.values(out);
  return l.length >= 2 && new Set(l).size === l.length ? out : null;
}
/**
 * Les noms à proposer pour une planète, le meilleur d'abord.
 * @param {string} coords coordonnées de la colonie, présente ou à venir
 * @param {number} [n] combien de noms
 * @returns {string[]} vide si les coordonnées sont illisibles
 */
export function nomsProposes(coords, n = 3){
  const pos = (parseC(coords) || [])[2];
  if(!pos) return [];
  const ici = S.planets.find(p => p.coords === coords);
  const g = (ici && groupesPlanetes()[ici.id]) || groupeDePosition(pos);
  const nommees = S.planets.filter(p => p.name && !planeteSansNom(p)), pris = new Set(nommees.map(p => nomNu(p.name)));
  const theme = themeDe(nommees.map(p => p.name)), lettres = theme ? null : lettresParGroupe(nommees);
  const listes = theme ? theme.noms : CIEL, lettre = lettres && lettres[g];
  /* La liste de la ressource d'abord ; une lettre qu'elle n'a pas, ou plus, se
     cherche dans les autres avant de renoncer au modèle. */
  const tous = [...listes[g], ...Object.keys(listes).filter(k => k !== g).flatMap(k => listes[k])];
  const suit = x => !lettre || nomNu(x).endsWith(lettre);
  // « Poutinia Prime » prend aussi « Poutinia » : le premier mot suffit.
  const libre = x => ![...pris].some(p => p === nomNu(x) || p.startsWith(nomNu(x) + ' '));
  const choix = tous.filter(x => libre(x) && suit(x));
  return (choix.length ? choix : tous.filter(libre)).slice(0, n);
}
