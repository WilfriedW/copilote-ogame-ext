/* ---------- l'ordre des planètes à l'affichage (ENH-353) ----------
   Le joueur peut ranger ses planètes par éloignement, ou par ressource puis
   éloignement, au lieu de l'ordre de la liste du jeu. C'est un ordre
   d'affichage seulement : `S.planets` garde l'ordre du jeu, parce que le plan,
   les couleurs de planète et les rangs (`a.p`, `data-pi`) en dépendent. Les
   vues rangent leurs lignes par `planetesEnOrdre`, et la page du jeu reçoit
   le même rang par `ordreListeJeu`. Option coupée, rien ne change : ENH-288
   (l'ordre du jeu partout) tient. */
import { S } from '../core/etat.js';
import { distance, parseC } from '../flotte/vaisseaux.js';
import { specialites, VOC_KEYS, VOC_NOM } from '../plan/vocations.js';

/** Les ordres proposés dans Réglages › Affichage, la clé vers son libellé. */
export const ORDRES_PLANETES = {jeu: 'Ordre du jeu', eloignement: 'Éloignement', ressource: 'Ressource puis éloignement'};

/** L'ordre choisi ; une valeur inconnue revient à l'ordre du jeu. */
export function ordrePlanetesChoisi(){
  const v = S.settings && S.settings.ordrePl;
  return Object.prototype.hasOwnProperty.call(ORDRES_PLANETES, v) ? v : 'jeu';
}

/**
 * Le groupe de ressource de chaque planète, à l'affichage (ENH-436) : celui
 * que le joueur a choisi dans Réglages, sinon celui de sa position. Un joueur
 * peut tenir une planète pour autre chose que ce que dit sa position : il
 * garde le dernier mot. Les vocations du plan, elles, ne lisent pas ce choix.
 * @returns {Object<string,string>} id local de planète → 'metal' | 'crystal' | 'deut'
 */
export function groupesPlanetes(){
  const out = specialites(), choix = (S.settings && S.settings.grpPl) || {};
  for(const p of S.planets) if(VOC_NOM[choix[p.id]]) out[p.id] = choix[p.id];
  return out;
}

/* La planète mère : celle que le jeu désigne dans sa liste, lue par la page
   (`S.mereGid`). Sans elle, la première de la liste, qui est la mère tant
   que le joueur n'a pas changé le tri du jeu. */
function planeteMere(){
  return (S.mereGid && S.planets.find(p => p.gid === S.mereGid)) || S.planets[0] || null;
}

/**
 * Des planètes dans l'ordre d'affichage choisi.
 * Éloignement : la mère, puis la distance de vol du jeu depuis elle ; à
 * égalité (un même système), les coordonnées. Ressource : métal, cristal,
 * deutérium, puis le même éloignement dans chaque groupe.
 * @param {object[]} [ps] des planètes de S.planets, S.planets entier par défaut
 * @returns {object[]} une copie, jamais `ps` lui-même
 */
export function planetesEnOrdre(ps = S.planets){
  const mode = ordrePlanetesChoisi(), l = (ps || []).slice();
  if(mode === 'jeu') return l;
  const mere = planeteMere(), m = parseC((mere || {}).coords);
  const spe = mode === 'ressource' ? groupesPlanetes() : {};
  const cle = new Map(l.map((p, i) => {
    const c = parseC(p.coords);
    const g = mode === 'ressource' ? (VOC_KEYS.indexOf(spe[p.id]) + 1 || VOC_KEYS.length + 1) : 0;
    const d = p === mere ? 0 : (m && c ? distance(m, c) : Infinity);
    return [p, {g, d, c: c || [Infinity, Infinity, Infinity], i}];
  }));
  return l.sort((a, b) => {
    const x = cle.get(a), y = cle.get(b);
    return x.g - y.g || x.d - y.d || x.c[0] - y.c[0] || x.c[1] - y.c[1] || x.c[2] - y.c[2] || x.i - y.i;
  });
}

/**
 * Ce que la page du jeu pose sur sa liste des planètes : le rang de chaque
 * planète, par identifiant du jeu, et sa spécialité quand le carré est
 * allumé. Rien du tout quand l'option est coupée : la page ne touche alors
 * pas à sa liste.
 * @returns {{rang:Object<string,number>|null, res:Object<string,string>|null}|null}
 */
export function ordreListeJeu(){
  const mode = ordrePlanetesChoisi(), carre = !!(S.settings && S.settings.carrePl);
  if(mode === 'jeu' && !carre) return null;
  let rang = null, res = null, grp = null;
  const spe = (carre || mode === 'ressource') ? groupesPlanetes() : {};
  if(mode !== 'jeu'){
    rang = {};
    planetesEnOrdre().forEach((p, i) => { if(p.gid) rang[p.gid] = i; });
  }
  if(carre){
    res = {};
    for(const p of S.planets) if(p.gid && spe[p.id]) res[p.gid] = spe[p.id];
  }
  /* ENH-359 : rangées par ressource, les planètes d'un groupe se suivent ; la
     page les entoure d'un cadre à sa couleur, carré allumé ou non. */
  if(mode === 'ressource'){
    grp = {};
    for(const p of S.planets) if(p.gid && spe[p.id]) grp[p.gid] = spe[p.id];
  }
  return grp ? {rang, res, grp} : {rang, res};
}
