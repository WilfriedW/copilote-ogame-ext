/* ---------- ce qui se garde le temps d'un calcul ----------
   Le classement d'une planète (`pickBuildings`) relisait le goulot, le besoin
   de l'empire et le centre jusqu'à huit fois, sur un empire qui ne bouge pas
   pendant ce temps : des dizaines de milliers de productions par journée
   simulée chez Wilfried (ENH-479, ENH-503). `sousTenue` ouvre une table que ces
   lectures remplissent le temps d'un appel ; hors d'elle, rien n'est gardé.
   Dans le noyau pour que la production, le centre et le plan la partagent
   sans s'importer les uns les autres. */
let tenueClassement = null;
export function sousTenue(fn){
  const avant = tenueClassement;
  tenueClassement = {};
  try{ return fn(); } finally { tenueClassement = avant; }
}
/** La table de `sousTenue` en cours, ou null hors d'elle. */
export function tenueEnCours(){ return tenueClassement; }
