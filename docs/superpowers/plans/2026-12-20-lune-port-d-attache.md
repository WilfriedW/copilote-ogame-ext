# Plan : la lune, port d'attache de la flotte (ENH-636, 637, 638)

Issues de Geof, déclenchées par l'attaque du 19/12 sur Poutinia depuis une lune ennemie du même système. Choix de Wilfried le 2026-12-20 : un plan commun, validé avant de coder.

Déclencheur commun, choix du joueur : une planète **vue** (`planeteVue(p).vue`, ENH-635) **et** qui a une lune. Sinon, rien ne change.

## Ce que le code fait aujourd'hui (constaté)

- La lune vit dans `p.lune` (gid, b, stock, ships), pas dans `S.planets`. Ses vaisseaux viennent de sa page Flotte ou de la vue Empire des lunes (`background.js` `fondLune`, `fondLuneEmpire`), avec `shipsAt`. `luneFond` ne recopie pas `shipsAt` dans `p.lune`.
- Les mouvements savent déjà distinguer la lune (`originLune`, `destLune` lus par content.js, ENH-400).
- **Défaut existant** : `posesDepuisReleve(p)` (vaisseaux.js) ne regarde pas ces drapeaux. Un retour ou un Stationner **vers la lune** est donc compté **au sol de la planète**. Une flotte garée sur la lune gonflerait les cartes de la planète.
- `fleetUrl` (liens.js) sait partir d'une lune (`gid`), mais met toujours `type=1` sur la destination : impossible aujourd'hui de viser une lune.
- `transportSuggere` sait partir de la lune (`o.lune`, ENH-400, évacuation). `fsFor` (nuit) part toujours de la planète.
- `expoJournal` range les expéditions par coordonnées : une expédition de la lune s'y confondrait avec celles de la planète (sans casse : même système, même position 16).

## Découpage : 4 PR, en série

### Lot 0 : socle (correctif, pas de comportement nouveau)
- `posesDepuisReleve` : une arrivée sur la lune (`ret` avec `originLune`, ou mission 4 avec `destLune`) ne compte plus pour la planète.
- `flotteLune(p, now)` : `p.lune.ships` + ce qui s'est posé sur la lune depuis son `shipsAt` (recopié par `luneFond`).
- `fleetUrl` : `a.destLune` donne `type=3`. Le memo note `type=3` comme non vérifié en jeu : à confirmer à la première carte.
- Tests : un retour vers la lune ne gonfle pas `flotteAuSol` ; `flotteLune` le compte.

### Lot 1 : ENH-636, le quai de jour
- Règle `LUNE_QUAI` dans `rules.json` (niveau `important`, `garageDelaiMin` 60).
- Carte « Garer la flotte sur la lune » (Maintenant) : Stationner planète → sa lune pour les vaisseaux à quai **hors** kit d'expédition gardé (`kitsReserves`) et hors transports prévus dans les 60 min.
- Un retour (expédition, transport) qui se pose sur une planète vue est signalé : « ce retour se pose sur Poutinia, vue par X : repars dans la seconde ».
- Flotte cible et rééquilibrages : les vaisseaux de la lune **comptent avec leur planète** (sinon le plan proposerait de les ramener). Voir décision 3.

### Lot 2 : ENH-638, expéditions depuis la lune
- `expoCandidats` : pour une planète vue avec lune, la source est la lune (`flotteLune`), `gid` de la lune dans le lien ; la carte dit « depuis la lune de Poutinia ». Cible inchangée (position 16).
- Journal : l'entrée garde `lune:true` (lu sur `originLune`) ; le compteur d'expéditions ne change pas (il compte toutes les missions 15).
- Lune vide, flotte sur la planète : voir décision 2.

### Lot 3 : ENH-637, la nuit depuis la lune
- `fsFor` : pour une planète vue avec lune, deux étapes sur la carte de nuit :
  1. Stationner planète → lune, **avec le stock** (`cpcharge`) : vol court ;
  2. départ de la lune (`transportSuggere` avec `lune`), calé sur le réveil comme ENH-617.
- Destination, dans l'ordre : une autre lune du joueur (`destLune`), puis une planète que personne ne voit, puis ENH-617 avec « l'arrivée se verra à la phalange de X ».
- Variante « aller rappelé » (`rules.json` `abriRappel`, vrai par défaut) quand aucune destination invisible n'existe : départ D de la lune, rappel à T = (D + réveil) / 2, retour invisible sur la lune à l'heure du réveil. La carte donne l'heure du rappel ; le rappel reste un clic du joueur.

## Décisions à prendre (mes recommandations en premier)

1. **Transports chargés depuis une planète vue** (lot 1). OGame ne charge que là où la flotte décolle : un transport qui porte le stock de la planète part forcément de la planète, et ce départ se voit.
   - (a) **Recommandé** : garder le départ de la planète, et la carte prévient que l'aller et le retour se voient.
   - (b) Deux sauts : Stationner du stock vers la lune, puis transport depuis la lune. Plus discret, mais un vol et du deutérium de plus à chaque convoi.
2. **Expédition alors que la flotte est sur la planète** (lot 2).
   - (a) **Recommandé** : la proposer quand même depuis la planète, avec « le retour se verra », à côté de la carte du quai.
   - (b) Ne proposer que « garer d'abord ».
3. **Flotte cible** : les vaisseaux garés sur la lune comptent avec leur planète (**recommandé**), sinon chaque garage déclencherait des rééquilibrages.

## Risques
- Le niveau de phalange est supposé (rapports sans bâtiments, ENH-635) : une planète peut être marquée vue à tort, ou l'inverse.
- `type=3` dans le lien Flotte : à vérifier en jeu au lot 0.
- Lot 3 touche la nuit (ENH-617, ISS-505) : tests de nuit existants à garder verts sans modification.

## Vérifications
Par lot : tests du moteur d'abord, validés par mutation (saboter le déclencheur `planeteVue`, l'origine lune, l'ordre des destinations) ; `node test/run.js` vert ; version mineure à chaque lot (lot 0 : patch).
