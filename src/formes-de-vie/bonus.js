/* ---------- bonus de forme de vie des vaisseaux et des expéditions ----------
   ENH-611 : la page du jeu « Tous les bonus forme de vie » donne, par vaisseau,
   ce que les recherches de forme de vie ajoutent à la vitesse et au fret et
   retirent au carburant, et ce qu'elles ajoutent aux ressources trouvées en
   expédition. Ce sont des bonus globaux : un seul relevé pour tout l'empire.

   Sans relevé, tout vaut zéro et les calculs restent ceux d'avant. Les
   chiffres sont bornés : une page mal lue ne doit pas inventer une flotte
   deux fois plus rapide. */
import { S } from '../core/etat.js';

/* Bornes d'un pourcentage lu : le jeu plafonne la baisse du carburant ; la
   hausse n'a pas de plafond publié, 1000 % reste hors de portée d'un compte. */
const BORNE_BAISSE = -90, BORNE_HAUSSE = 1000;
const borneBonus = v => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, BORNE_BAISSE), BORNE_HAUSSE) : 0; };

/**
 * Les bonus de forme de vie d'un vaisseau, en fractions (0,0439 pour 4,39 %).
 * @param {string|number} id identifiant du vaisseau dans le jeu (202 = petit transporteur)
 * @returns {{v:number, f:number, c:number}} vitesse, fret, carburant ; zéros sans relevé
 */
export function bonusVaisseau(id){
  const r = (S.bonusFdv && S.bonusFdv.vx && S.bonusFdv.vx[id]) || {};
  return {v: borneBonus(r.v)/100, f: borneBonus(r.f)/100, c: borneBonus(r.c)/100};
}

/**
 * Le bonus de forme de vie sur les ressources trouvées en expédition, en
 * fraction ; zéro sans relevé.
 * @returns {number}
 */
export function bonusExpedition(){
  return Math.max(0, borneBonus(S.bonusFdv && S.bonusFdv.expo))/100;
}
