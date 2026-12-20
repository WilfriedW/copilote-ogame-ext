# Plan : une page du jeu lue fait foi (ENH-644)

Issue de Geof. Choix de Wilfried le 2026-12-20 : un plan par étapes, une page par PR, en commençant par la page Flotte (`fleetdispatch`).

## Le principe
Après chaque lecture d'une page du jeu, chaque carte qui vise cette page sur cette planète (ou sa lune) est confrontée à la lecture. Elle reçoit un verdict :
- **possible** : rien ne bouge ;
- **déjà fait / en cours** : elle passe dans « Déjà en cours » ;
- **recomposée** : refaite sur la lecture (PT au lieu de GT absents, niveau décalé) ;
- **refusée** : elle quitte « À faire », avec la raison du jeu recopiée et l'heure où ça se libère quand la page la donne. Sinon elle part dans les cartes mises de côté.

Chaque écart entre l'estimé et le lu est noté dans un journal.

## Ce que le code fait aujourd'hui (constaté)
- `content.js` lit déjà les vaisseaux au sol de la page Flotte (`ships`, `flotteVide`) et les emplacements (`slots`). Le relevé met à jour `p.ships`/`shipsAt`, et `flotteAuSol(p)` part de là.
- En théorie, le plan suivant se recompose donc sur la lecture. Les écarts viennent sans doute d'ailleurs (hypothèses, pas encore prouvées) :
  - plan calculé avant la lecture, publié par tranches (ENH-517) ;
  - estimations ajoutées au relevé : poses depuis `shipsAt`, retours vers une lune comptés sur la planète (défaut trouvé en préparant le plan lune) ;
  - cartes figées : « Lancé », compositions préparées, garde des sources.
- Aucun journal de diagnostic n'existe. Les gardes calculées (ISS-500, ISS-613…) restent en place.

## Architecture
- `content.js` : à chaque page couverte, un relevé `geste` par élément visé `{id, lvl, enCours, actif, raison}`, plus `complet` (page entière ou panneau partiel). Sur `fleetdispatch` : `sol` (déjà lu) et, quand la page vient d'une carte, la **demande** du lien (`am…`) comparée au sol.
- `src/plan/confronte.js` : `confronte(carte, lecture) → {verdict, carte?, raison, libreA?, ecart?}`. Le module est pur et testable seul. Il est appelé quand un relevé arrive pour la planète, avant `publieLePlan`.
- Une lecture plus récente que le plan publié **force le recalcul de cette planète** tout de suite, sans attendre les tranches. Si la carte reste impossible après ce recalcul, le verdict est « refusée ».
- Lecture partielle : ne confronte que ce qu'elle a lu, ne retire rien.
- Journal `S.ecarts` : page, planète, objet, estimé, lu, heure. 100 lignes au plus, gardé sur le poste et non synchronisé. Il est inclus dans la sauvegarde.

## Lots (une PR chacun, en série)
1. **Flotte** (`fleetdispatch`) : transports, paliers, rééquilibrages, expéditions, mises à l'abri. Vaisseaux au sol, emplacements libres (flottes, expéditions).
   - Sur la page : encart « La page montre 0 GT, la carte en demandait 14 : elle se recalcule ».
   - Dans le panneau : la carte est recomposée (PT à la place des GT) ou refusée (« Il n'y a aucun vaisseau sur cette planète »).
   - Tests : le cas Tourtierion (14 GT demandés, 0 au sol, 1 494 PT), ISS-581 (aucun vaisseau), emplacements pleins, carte possible inchangée, lecture partielle qui ne retire rien.
2. **Bâtiments** (`supplies`, `facilities`) : niveau, en cours, bouton, raison (file pleine, nanites, labo pendant une recherche, cases). Cas ISS-570 et ISS-613.
3. **Recherches** (`research`) : recherche en cours, bouton, raison.
4. **Formes de vie** (`lfbuildings`, `lfresearch`) : case présente, niveau, bouton, population. Cas ISS-564 et ISS-619.
5. **Chantier et défense** (`shipyard`, `defenses`) : file, nanites, place au silo.
6. **Ferrailleur** : vaisseaux présents, stock plein.
7. **Pages de lune** : comme leur page planète. Ce lot dépend du lot 0 du plan lune.

## Décisions à prendre (mes recommandations en premier)
1. **Où ranger les verdicts** : dans les groupes qui existent déjà dans Maintenant (« Déjà en cours », « En attente de ressources », cartes mises de côté) avec la raison du jeu (**recommandé**), plutôt qu'un nouveau groupe « En attente ».
2. **Où lire le journal des écarts** : Réglages › Données, avec un bouton pour le copier (**recommandé**), plutôt qu'un onglet visible tous les jours.
3. **Lots 2 à 6** : lire le bouton grisé et sa raison demande le vrai HTML de chaque page, avec un bouton grisé (une capture ne suffit pas toujours). Je demanderai à Wilfried ou à Geof d'enregistrer la page au début de chaque lot, comme pour la page Flotte d'ENH-240.

## Risques
- La raison du jeu est en texte libre, et la langue dépend du serveur (s284-fr). On la recopie sans l'interpréter ; seul le bouton grisé décide.
- Recalculer une planète à chaque lecture coûte du temps (ENH-515/517). On mesure au lot 1.
- Lecture seule respectée : l'encart de la page est un marquage, jamais un clic.

## Vérifications
Par lot : tests du moteur (verdicts possible, en cours, recomposée, refusée) et `test/page.js` (content.js lit le sol, le bouton et sa raison), validés par mutation (saboter la confrontation). `node test/run.js` vert, version mineure.
