# Plan découpé : le clic passe pendant le calcul d'un relevé

Choix de Wilfried (2026-12-11, carte de décision) : avec onze cibles, le plan
tient le panneau 0,5 à 1 s à chaque relevé (toutes les 5 s) ; découper ce
calcul pour que les clics passent entre deux morceaux. Le plan se recalcule
toujours à chaque relevé (choix du 2026-12-10, inchangé).

## Ce qui change

1. `journeeSimulee` devient un générateur (`etapesJournee`) qui rend la main
   au début de chaque session simulée, après avoir remis `S.tech` et
   `S.planets` réels (la simulation les remplace par ses copies : rien hors
   d'elle ne doit les voir). `journeeSimulee` le déroule d'un trait : le chemin
   synchrone (tests, clics qui changent l'état) ne change pas.
2. `planPlusTard(fini)` (journee.js) déroule le générateur par tranches de
   quelques dizaines de ms, chacune dans sa tâche (MessageChannel, que Chrome
   ne bride pas). Avant chaque tranche : si `S` ou l'univers ont changé, le
   calcul est abandonné et repart sur l'état neuf. À la fin, le plan entre
   dans `planTenu` : `simulateDay()` le rend sans recalcul.
3. `applyGame` : le relevé se fond dans `S` tout de suite, puis
   `planPlusTard` ; le rendu (`renderReleve`/`refresh`), `releveLu`,
   `publieLePlan`, `publieCritiques` partent quand le plan est prêt. Un
   relevé plus récent annule le calcul en cours.
4. Onglet Prévu : s'il n'a pas de prévisionnel gardé, il s'affiche tout de
   suite avec « Calcul du prévisionnel… », et le remplit quand le calcul
   découpé finit (même générateur, horizon du prévisionnel).

## Ce qui ne change pas

- Les cartes : même générateur, mêmes données ; vérifié par empreinte du
  plan sur les sauvegardes réelles, et par un test qui compare le plan
  découpé au plan d'un trait.
- Un clic qui change l'état redessine tout de suite, comme avant.

## Risques

- Un état lu à mi-calcul : `S` est remis entre deux tranches, et tout
  changement de `S` abandonne le calcul.
- Un relevé jamais dessiné : un calcul abandonné repart (trois fois au plus,
  puis d'un trait).
