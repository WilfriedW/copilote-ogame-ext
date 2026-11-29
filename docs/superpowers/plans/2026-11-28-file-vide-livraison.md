# ISS-166 (reprise) : une file vide reçoit un plan pour se remplir

Demande de Wilfried (2026-11-28) : une file vide reste **critique** quand l'empire peut la remplir, et le copilote propose alors comment ; quand il ne peut pas, l'alerte passe en **important** et dit qu'il n'y a pas moyen de faire plus.

## Ce que fait le moteur aujourd'hui

- Une file vide sans carte dans Maintenant prend le chantier « En attente » le plus tôt financé (`chantierConseille`) et la carte dit « Lancer… » alors que rien n'est payable.
- Les convois entre planètes existent déjà, mais seulement pour les **priorités** posées par le joueur (`livrePaliers`, ENH-70 / ISS-154) et pour les rapatriements de surplus (ISS-137). Rien ne livre une file vide.

## Ce qui change

1. **Convoi de file vide** (src/plan/journee.js, à côté de `livrePaliers`, mêmes briques `choisirSources`, `besoinPalier`, `soutePour`) : pour chaque planète dont la file de bâtiments est vide et dont le chantier conseillé attend ses ressources, les autres planètes envoient ce qui manque.
   - Une source ne donne que ce qui dépasse son propre prochain chantier et son épargne (`keep`, comme les convois de priorité).
   - Le convoi n'est proposé que s'il **arrive avant** que la production seule ait réuni les ressources ; sinon il ne sert à rien.
   - Les priorités passent d'abord : une planète qui reçoit ou envoie un palier n'entre pas dans ce convoi.
   - Mêmes garde-fous : emplacements de flotte, transporteurs libres, seuil `transfertMin`.
2. **La carte** : « Transporter … vers HQ 88 4 » dans Maintenant, titre « Remplir la file · Transporter », bouton Préparer qui pré-remplit la page Flotte (ENH-145). Elle sert le constat : elle prend son niveau **Critique** et l'alerte ne se répète pas dans Alertes (plus de doublon).
3. **Sans solution** : si aucun convoi ne peut partir ou n'arriverait plus tôt, l'alerte reste dans Alertes, au niveau **Important**, avec ce texte : « Rien de payable, même avec le reste de l'empire : Centrale électrique solaire 26 vers demain 06:03. Pas moyen de faire plus vite. » Plus de bouton qui mène à une page où l'on ne peut rien faire.
4. Le Labo à l'arrêt suit la même règle (la recherche se paie sur la planète du labo).
5. Gardé de la première PR : « Voir tout » ne répète plus les lignes de tête. Retiré : masquer l'alerte.

## Seuils

Aucun en dur : `transfertMin` (règle Stockage plein) pour la taille minimale d'un convoi ; le niveau « important » de la file sans solution vit dans `rules.json` (nouveau paramètre de la règle `INST_QUEUE_EMPTY`).

## Tests prévus (test/run.js ou test/file-vide.test.js)

- Deux planètes, la colonie vide et pauvre, la mère riche : une carte de transport vers la colonie, niveau critique, l'alerte absente d'Alertes.
- Même cas, la mère sans transporteur : alerte en Important, texte « pas moyen de faire plus ».
- Convoi plus lent que la production : pas de convoi, Important.
- Une priorité en cours sur la colonie : son convoi de palier passe, pas de second convoi.
- « Voir tout » sans doublon.
- Mutation de chaque garde.

## Non vérifiable ici

En jeu : la durée réelle du vol et l'arrivée avant la fin d'attente. À regarder sur ton prochain relevé.
