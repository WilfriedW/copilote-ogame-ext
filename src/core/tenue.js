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

/* ISS-548 : le temps d'un dessin du panneau, l'état ne bouge pas. Aujourd'hui
   relisait pourtant 1 300 fois les vols du jeu (mouvements, livraisons d'une
   planète), une fois par projection de stock : un dixième de seconde par clic
   sur l'onglet. `sousDessin` ouvre une table que ces lectures remplissent le
   temps du dessin. Distincte de `sousTenue` : le classement simule des
   planètes qui changent sous lui, le dessin non. */
let tenueDessin = null;
export function sousDessin(fn){
  if(tenueDessin) return fn();
  tenueDessin = {};
  /* Le classement garde aussi ses lectures (goulot, besoin de l'empire,
     centre) le temps du dessin : les vues en relisaient des centaines. */
  try{ return sousTenue(fn); } finally { tenueDessin = null; }
}
/**
 * Hors de toute table : une simulation fait bouger les planètes sous elle, et
 * ne doit rien lire de ce qu'un dessin en cours a gardé.
 */
export function sansTenue(fn){
  const c = tenueClassement, d = tenueDessin;
  tenueClassement = null; tenueDessin = null;
  try{ return fn(); } finally { tenueClassement = c; tenueDessin = d; }
}
/** La table de `sousDessin` en cours, ou null hors d'un dessin. */
export function dessinEnCours(){ return tenueDessin; }
