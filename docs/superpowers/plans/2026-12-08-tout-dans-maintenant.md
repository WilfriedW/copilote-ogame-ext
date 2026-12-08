# Plan : tout ce qui se fait, dans Maintenant

> Choix de Wilfried le 2026-12-08 (carte de décision : « Tout l'actionnable dans Maintenant »). Plan à valider avant de coder.

## Pourquoi
Aujourd'hui a trois onglets d'actions qui ne sont pas nés d'un choix d'affichage, mais de trois moteurs :
- **Maintenant** : le plan du jour (`simulateDay`), la connexion en cours seulement.
- **Alertes** : le moteur de règles (#16). Une alerte que Maintenant sert en disparaît (`c.servi`) : il n'y reste que ce que le plan ne fait pas.
- **Ressources en trop** : les deux règles de hangar (#44), sorties d'Alertes avec trois remèdes.

Le joueur doit donc ouvrir trois onglets pour tout voir. Exemples relevés sur ses saves : 87 satellites temporaires (2 déc.) et deux bâtiments de population (8 déc.) proposés dans Alertes seulement, alors que Maintenant était vide.

## Ce qui change pour le joueur
1. **Maintenant › À faire** reçoit, rangées sous leur planète comme le reste :
   - les cartes **Stock** (ex-Ressources en trop) qui ont au moins un remède : dépenser, envoyer, agrandir. La carte garde sa forme actuelle (constat + remèdes à plat) ;
   - les **alertes qui se font maintenant** (`conseilAFaire`) : énergie, satellites temporaires, population, file vide avec convoi, scanner…
2. **L'onglet Ressources en trop disparaît.** Un plafond sans remède (« la prochaine dépense le fera redescendre ») passe dans l'onglet d'info ci-dessous.
3. **Alertes devient un onglet d'info, sans chiffre** : « En cours » et « Pour info ». Proposition : le renommer **Conseils**, son titre intérieur actuel (à trancher, voir plus bas).
4. **Un seul « Non »** dans Maintenant. Sur une carte Stock ou d'alerte, il fait ce que faisait « Ignorer » (masquée jusqu'à ce que la situation change, ou après le délai des Réglages), et la carte apparaît dans **De côté** avec « Remettre ». Aujourd'hui une alerte ignorée ne se remet nulle part.
5. Le chiffre de Maintenant (onglet, `tdNowN`, météo inchangée) compte tout ce qui est À faire, sources confondues. La météo garde son calcul (état réel, ENH-348).

## Ordre dans une planète
Critique d'abord (attaque mise à part, elle garde son onglet), puis les cartes du plan dans leur ordre, puis Stock, puis les autres alertes. Les cartes « Pour tout l'empire » restent en bas.

## Pas de doublon
- Un remède « Dépenser » d'une carte Stock qui vise **la même file** qu'une carte du plan sur cette planète (bâtiment, forme de vie, chantier spatial, labo) n'est pas montré : la file ne prend qu'un chantier, le plan a la main. S'il ne reste aucun remède, la carte passe en Pour info.
- Un remède identique à une carte du plan (même `what`) n'est pas répété.
- Une alerte déjà servie reste hors liste (règle actuelle).

## Correctif au passage
« Attendre que la population monte » est compté comme une action (FDV_POP_LIMIT, `conseilFaisable` voit une action sans prix). Attendre n'est pas un geste : la ligne passe en Pour info. Effet : 3 des 5 alertes « à faire » de la save du 8 déc. sortent du chiffre.

## Hors périmètre
- Sécurité, Expéditions et Attaque gardent leur onglet (ils dépendent du moment ou d'un évènement).
- La bande et la colonne de la page du jeu (`gameSkin`) ne reçoivent pas les cartes Stock et alertes dans cette PR : à décider ensuite.
- Le plan ne choisit pas lui-même les remèdes (option B écartée pour l'instant).

## Code
- `src/vues/aujourdhui.js` : `REFRESH_AUJOURDHUI.today` ajoute à `cartesNow` les cartes Stock (rendu de `surplusHtml` découpé en une fonction par entrée) et les alertes à faire (`conseilHtml` exporté de `src/vues/conseils.js`), avec leur `p`. Filtre anti-doublon dans `src/plan/a-faire.js` (`aFaire` reçoit les actes de la connexion 0).
- `src/vues/navigation.js` : `surplus` retiré de `CARTES.today` ; `alertes` sans chiffre (et peut-être renommé).
- `src/vues/conseils.js` : ne montre plus que En cours et Pour info.
- `src/vues/carte-action.js` / `evenements.js` : « Non » sur une carte de constat pose l'ignorance existante ; `noListe` liste aussi les constats ignorés, « Remettre » les rend.
- Version mineure (amélioration).

## Tests
Nouveaux, validés par mutation :
- une carte Stock avec remède et une alerte à faire apparaissent dans Maintenant, sous leur planète, et comptent ;
- un remède Dépenser sur la même file qu'une carte du plan n'est pas montré ;
- plus d'onglet Ressources en trop ; Alertes n'a plus de chiffre ;
- « Non » sur une alerte la met dans De côté, « Remettre » la rend ;
- « Attendre que la population monte » ne compte pas.

**Vérifications existantes touchées** (environ 20 lectures de `tdSurplus`, `tdAlerts`, `RESUMES.surplus`, `RESUMES.alertes` dans a-faire, regles, formes-de-vie, meteo-navigation, plier-tout, maintenant-hauteur et run.js). Elles décrivent l'ancien rangement : il faudra les réécrire pour lire Maintenant. Accord demandé avec ce plan.

Capture avant/après sur ta save du 8 déc. (Playwright) dans la PR.

## Points à trancher
1. Nom de l'onglet d'info : **Conseils** (recommandé, c'est déjà son titre) ou garder Alertes.
2. Réécrire les vérifications existantes qui lisent les anciens onglets : oui / non.
