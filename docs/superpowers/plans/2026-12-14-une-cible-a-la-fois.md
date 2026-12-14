# Plan : une cible à la fois (ENH-589)

Choix de Wilfried (2026-12-14, carte de décision) : une option **coupée par
défaut** qui concentre l'empire sur la cible de tête, plus un scan qui compare
l'ordre actuel des cibles à un ordre conseillé. Point de départ : Nanites 5 sur
M 79 8, trois convois de HQ 88 4 étalés sur ~28 h, parce que chaque source
garde d'abord ses propres chantiers.

## Ce qui existe

- Ordre des cibles = ordre de pose dans `S.prio` ; `prioRang` (journeeSimulee)
  le porte, `livrePaliers` sert les paliers dans cet ordre (ISS-154).
- Une source ne donne que ce qui dépasse `gardeSource` (ses chantiers, 3 sur
  12 h) et `reserveOf` (ses objectifs, dont ses propres cibles).
- `choisirSources` : une source, ou deux au plus.
- « En tête » (`prioDevant`) : devant les cibles de sa planète seulement. Neuf
  vérifications le figent : on n'y touche pas.

## Étapes

1. **Réglage** (src/vues/reglages.js, `S.settings.uneCible`, synchro comme les
   autres réglages) : case « Une cible à la fois », coupée par défaut, avec un
   ⓘ qui dit le prix (mines des autres planètes à l'arrêt, stock concentré).
   rules.json : `uneCible: {sources: 4}`.
   Test : réglage absent = `false` ; plan identique, option coupée, sur la
   save de test (empreinte des actes).
2. **Tête seule servie** (`livrePaliers`) : option allumée, la boucle s'arrête
   après la première cible qui a encore un besoin ≥ `surplusMin()`. Une cible
   qui dort (`dort`, ISS-497) ou à qui rien ne manque laisse passer la
   suivante, comme aujourd'hui.
   Test : deux cibles sur deux planètes, option allumée → convoi vers la
   première seulement ; coupée → les deux.
3. **Sources sans garde** : pour le convoi de la cible de tête, `donne` prend
   le stock moins le carburant, sans `gardeSource` ni `reserveOf`. Le secours
   d'énergie, le plafond et l'emplacement d'expédition gardé restent.
   Test : une source avec un chantier prévu donne quand même ; option
   coupée, elle le garde (la vérif ISS-372 reste verte).
4. **Plus de deux sources** : `choisirSources(besoin, cands, valeur, max)`,
   `max` = 2 par défaut (comportement inchangé), `uneCible.sources` option
   allumée ; au-delà de deux, gloutonne (la plus grosse part d'abord, la plus
   proche à égalité). Bornée par les emplacements libres.
   Test unitaire de `choisirSources` à 3 sources ; les tests existants
   inchangés.
5. **Bouton Focus** : `prioFocus(ref)` (priorites.js) place l'entrée en tête
   de `S.prio`, toutes planètes confondues. Bouton sur les lignes de Tes
   priorités et de Prévu, visible seulement option allumée, sur une cible qui
   n'est pas déjà en tête (`data-prio-focus`, evenements.js).
   Test : la cible passe en tête ; `prioDevant` intact.
6. **Ordre proposé par le copilote** (précision de Wilfried, 2026-12-14 :
   « au moment où je mets ma cible, qu'il me dise : ça, c'est la première
   planète qui peut passer à la construction, etc. »). Module
   `src/plan/ordre-cibles.js` :
   - Déclencheur : option allumée, toute pose de cible (une case, ou la même
     cible posée sur plusieurs planètes d'un coup). Pas de bouton à chercher :
     la proposition s'affiche d'elle-même, en tête de Tes priorités et de
     Prévu. Option coupée : un bouton « Comparer l'ordre » dans Prévu.
   - `ordreConseille()` : les cibles rangées par date de lancement possible
     la plus tôt, « celle qui peut passer à la construction en premier ».
     Premier tri immédiat par manque croissant (coût du niveau suivant −
     stock de sa planète − en route, en `mse`), affiché tout de suite ; puis
     les dates exactes par `journeeSimulee` en mode une cible à la fois
     (option `o.ordre` qui remplace `prioRang`, sans toucher `S.prio`),
     calculées en tâche découpée comme le plan d'un relevé (#516).
   - Affichage : liste numérotée, une ligne par planète à sa couleur :
     « 1. M 79 8 · Nanites 5 · lancement demain 15:30 », puis 2, 3…, avec
     la fin dans l'ordre actuel quand elle diffère, le gain en heures, et
     « Appliquer cet ordre » (réécrit l'ordre de `S.prio`) ou « Garder le
     mien ». Le copilote propose, le joueur décide : rien ne se réordonne
     seul.
   - Jamais à chaque battement : à la pose, au clic, et quand la proposition
     ouverte a plus de `previsionnel.tenuMinutes`.
   Tests : `ordreConseille` sur un décor à 3 planètes (celle qui manque le
   moins sort première) ; une pose option allumée fait apparaître la
   proposition, option coupée non ; `o.ordre` change le rang sans changer
   `S.prio` ; « Appliquer » réordonne, « Garder le mien » ferme.
7. Version mineure au dernier commit, notes `docs/releases/v<version>.md`,
   capture Playwright de Prévu avec le scan.

## Ce qui ne change pas

- Option coupée : le plan d'aujourd'hui, à l'identique.
- Niveau par niveau (ENH-522), garde des sources hors cible de tête, ordre des
  planètes (ENH-288), aucune écriture dans le jeu.

## Risques à vérifier en jeu

- Une source vidée ne lance plus ses mines tant que la tête n'est pas payée :
  c'est le but, mais la production totale peut baisser sur plusieurs jours.
- Le stock rassemblé sur une planète est plus exposé la nuit (le plan de la
  nuit le met à l'abri comme le reste).
- Plus de vols : plus de deutérium et d'emplacements pris.
- Le tri « il manque le moins d'abord » réduit l'attente moyenne, pas la date
  de la dernière cible.

## Fichiers

src/plan/journee.js, src/plan/palier.js, src/plan/priorites.js,
src/plan/ordre-cibles.js, src/vues/prevu.js,
src/vues/aujourdhui.js, src/vues/reglages.js, src/vues/evenements.js,
rules.json, test/run.js, app.js + manifest.json (version).
