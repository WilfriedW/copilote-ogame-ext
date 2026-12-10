# Une planète à la fois, partout (suite d'ENH-475)

Demande de Wilfried (2026-12-10) : la ligne ‹ planète ▾ › de l'onglet Défense
sur les autres listes de planètes ; pour les expéditions, pas de planètes,
seulement les expéditions à envoyer.

## Où

| Liste | Fichier | Planètes proposées |
|---|---|---|
| Aujourd'hui › Maintenant (À faire, En attente, En cours, De côté) | `src/vues/aujourdhui.js` | celles qui ont quelque chose dans la vue |
| Aujourd'hui › Prévu | `src/vues/prevu.js` | celles qui portent une cible ; la recherche reste visible |
| Aujourd'hui › Conseils | `src/vues/conseils.js` | celles qui ont un conseil (filtres inchangés) |
| Aujourd'hui › Sécurité (plan de la nuit) | `src/vues/aujourdhui.js` | toutes |
| Empire › Planètes | `src/vues/empire.js` | toutes |
| Recherche / Cibles › Cibles par planète | `src/vues/empire.js` | toutes |
| Défense | `src/vues/defense.js` | toutes (déjà fait) |

« Pour tout l'empire » (Maintenant) et ce qui n'a pas de planète restent
toujours visibles sous la planète choisie.

## Expéditions

Plus de ligne par planète : la liste des expéditions proposées (une par
emplacement libre), chacune avec « Depuis <planète> ». Rien à lancer : une
phrase qui dit pourquoi (emplacements pris, prochain retour).

## Comment

- `choixPlanete(cle, ps, {compte, etat})` dans `src/vues/navigation.js` :
  la ligne ‹ ▾ › et les points, tirés de la version de la Défense.
- Les points portent le nombre de choses à faire (Maintenant, Conseils) ou
  l'état (Défense) ; cerclés de rouge s'il y a un critique.
- La planète choisie : la planète ouverte dans le jeu au départ et à chaque
  arrivée ; « Toutes les planètes » rend la liste actuelle avec Tout ouvrir.
- Une planète choisie qui n'a rien dans une liste : la liste montre la
  première qui a quelque chose (le point de la planète du jeu reste visible).

## Question à trancher

Le choix est-il commun à toutes les pages (on choisit une planète, tout la
suit) ou propre à chaque page ?

## Vérifications

Les vérifications qui exigent « Tout ouvrir » ou une ligne par planète dans
ces listes (plier-tout, ENH-410, ENH-398, expéditions) seront à adapter, avec
accord.

## Découpage

1. `choixPlanete` + Maintenant + Expéditions.
2. Conseils, Prévu, Sécurité.
3. Empire, Cibles par planète, Défense branchée sur `choixPlanete`.
