/* ---------- le choix d'une technologie de forme de vie ----------
   Demande de Wilfried (2026-12-12) : la fenêtre du jeu qui fait choisir, contre
   des artéfacts, la technologie d'un emplacement propose quatre technologies
   de races différentes, et rien ne dit laquelle sert le joueur. La page les
   lit et en désigne une ; le panneau lui publie ce qu'elle ne sait pas : le
   poids de chaque catégorie pour le profil (`poidsCat`), la classe du compte,
   la race de chaque planète, et la table qui range un effet décrit en toutes
   lettres dans une catégorie (rules.json `lfChoixTechno`). */
import { S } from '../core/etat.js';
import { REGLES } from '../regles/fichier.js';
import { poidsCat } from '../plan/profil.js';
import { LIFEFORMS, LF_RACES, raceDe } from './cases.js';

/**
 * Ce que la fenêtre de choix d'une technologie de forme de vie doit savoir
 * pour en désigner une. Null quand rules.json n'a pas de table : la page se
 * tait plutôt que de conseiller au hasard.
 * @returns {null|{poids:object, neutre:number, cls:string, style:string,
 *   nomsClasses:object, motifs:object[], classes:object, bonusClasse:number,
 *   bonusRace:number, races:object, prefixes:object}}
 */
export function choixTechnoData(){
  const t = REGLES.lfChoixTechno;
  if(!t || typeof t !== 'object' || !Array.isArray(t.motifs) || !t.motifs.length) return null;
  const poids = {};
  for(const c of Object.keys(PROFILS.cats)) poids[c] = poidsCat(c);
  const races = {};
  for(const p of S.planets || []){ const r = raceDe(p).race; if(r && p.gid) races[p.gid] = r; }
  /* La race d'une technologie se lit dans son identifiant : 11xxx Humains,
     12xxx Roctas… (`idPrefix` des bâtiments, deux premiers chiffres). */
  const prefixes = {};
  for(const [k, v] of Object.entries(LF_RACES)) if(LIFEFORMS[k] && /^\d{3}$/.test(String(v.idPrefix || ''))) prefixes[k] = String(v.idPrefix).slice(0, 2);
  const st = PROFILS.styles[S.profil && S.profil.style] || null;
  return {poids, neutre: PROFILS.neutre, cls: (S.settings && S.settings.cls) || '', style: st ? st.n : '',
    nomsClasses: PROFILS.classes, motifs: t.motifs, classes: t.classes || {},
    bonusClasse: +t.bonusClasse || 0, bonusRace: +t.bonusRace || 0, races, prefixes};
}
