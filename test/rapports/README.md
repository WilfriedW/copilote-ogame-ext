# Rapports d'espionnage de test

Ce que l'analyseur doit savoir lire. Leur provenance décide de ce qu'ils prouvent.

- **`faible.txt` — réel.** Transcrit d'une capture du jeu du 18 novembre 2026,
  fournie par le joueur : un rapport où l'espionnage était trop faible pour
  montrer autre chose que les ressources. Il prouve les titres de section, la
  phrase par laquelle le jeu avoue n'avoir rien vu, et l'accent grave que le jeu
  emploie à la place de l'apostrophe.
- **`complet.txt`, `nue.txt` — construits.** Le joueur n'avait aucun rapport
  montrant une flotte ou une défense. Ils fixent les *règles* — section lue,
  section vide, libellé inconnu — et non le vocabulaire : le format exact d'une
  ligne d'objet n'a jamais été vu.

C'est pourquoi l'analyseur se replie toujours sur « inconnu ». Un libellé mal
orthographié ne peut pas produire un « sans défense » : « nue » exige une
section vide, qu'aucune faute de vocabulaire ne fabrique. Le jour où un vrai
rapport complet arrive, il remplace `complet.txt` et corrige la table d'un mot.

## Rapports d'expédition

- **`expedition.json` — réel.** Quatre rapports (type 41) et deux retours de
  flotte (type 34) de s284-fr, pages de la messagerie enregistrées par Wilfried
  le 27 décembre 2026 (ISS-738) : attributs `data-raw-*` du bloc caché, texte du
  corps, infobulle de la flotte. Il prouve quatre valeurs de
  `data-raw-expeditionresult` : `ressources`, `shipwrecks`, `combatPirates`,
  `nothing`. Les autres (aliens, retard, marchand, objet, trou noir) n'ont pas été
  vues : leur type se lit toujours dans le texte.

Le vocabulaire de `EXPO_MOTS` (src/flotte/expeditions.js) reste **construit** :
un texte qui ne contient aucun mot connu donne « autre », jamais une supposition.

# Encadré du chantier spatial

- **`file-chantier.html` — réel.** L'encadré `#productionboxshipyardcomponent`
  de la page Chantier spatial, enregistrée par Wilfried le 30 novembre 2026
  pendant un lot de 547 grands transporteurs suivi de 7 lanceurs de missiles
  (ISS-246). Images retirées. Il prouve où le jeu écrit la pièce en cours, son
  reste, les deux comptes à rebours et les lots suivants (nom seul).

## Rapports d'espionnage de la messagerie (ENH-629)

- **`espionnage.json` — réel.** Les attributs `data-raw-*` du bloc caché
  `.rawMessageData` de trois messages de s284-fr du 19 décembre 2026 : un
  rapport complet (Breizh-Fighter, défense et flotte détaillées), un rapport
  masqué faute de sondes (neko, `data-raw-hiddendef="1"`, valeurs « - ») et
  une alerte « flotte étrangère repérée », qui n'a pas `data-raw-hiddendef`.
  Pages entières dans les fichiers du projet (attaquant/).
