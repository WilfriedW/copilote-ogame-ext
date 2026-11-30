# ISS-246 : compter les lots du chantier sans relire la page

Demande de Wilfried (2026-11-30) : lire une fois, puis extrapoler côté copilote
plutôt que relire. Issue ISS-246 (Geof : un lot de défense lancé dans le jeu
n'est pas compté), étendue aux vaisseaux.

## Ce que dit le jeu (pages enregistrées par Wilfried, `/mnt/project-files/iss-246/`)

L'encadré `#productionboxshipyardcomponent` est présent sur **Vue d'ensemble,
Chantier spatial et Défense** (vérifié sur les trois pages) :

| Élément | Exemple | Sens |
|---|---|---|
| `th` | « Grand transporteur » | pièce en cours |
| `a[href*="openTech="]` | `openTech=203` | son identifiant |
| `.shipSumCount` | `547` | unités restantes du lot, celle en cours comprise |
| `time.shipyardCountdownUnit[datetime]` | `PT1M43S` | reste de l'unité en cours, **au chargement de la page** |
| `time.shipyardCountdown[datetime]` | `P2DT17H41M20S` | reste de **toute la file**, au chargement |
| `table.queue td` : `img[alt]` + texte | « Lanceur de missiles », `7` | lots suivants, **sans identifiant** (nom seul) |

Sur la page Chantier/Défense, la tuile du lot en cours porte aussi
`data-start`, `data-end`, `data-total` (déjà lus : c'est le minuteur actuel).

Recoupement : 547 × ~431 s + 7 lanceurs ≈ 2 j 17 h 41 m, cohérent.
Le jeu ne donne pas la durée unitaire directement : on la déduit.

## Ce qui change

1. **content.js** : `lireFileChantier()` lit l'encadré sur toute page qui le porte
   et publie, par planète, `fileChantier = {at, lot:[{id, n}], uniteFin, fileFin}`
   (`at` = heure de lecture ; `uniteFin`/`fileFin` = heures absolues, datetime
   ajouté à l'heure de chargement de la page). Les lots suivants passent du nom
   à l'identifiant par une table française (vaisseaux : `OG_SHIP_NOMS` existe ;
   défenses : table à ajouter dans `ids.js`). Nom inconnu : lot gardé sans id
   (`?`). Lecture seule, test dans `test/page.js` sur les pages enregistrées.
2. **Panneau** (`src/jeu/releve.js`, nouveau `src/flotte/file-chantier.js`) :
   - durée unitaire de chaque lot = `shipTime` (formule existante), **recalée**
     par le rapport entre la durée lue (`fileFin − uniteFin`) et la durée
     calculée : les bonus (classe, formes de vie) sont pris en compte sans les connaître ;
   - `sortisDepuis(p, now)` : unités sorties depuis la lecture, lot par lot ;
   - `enFile(p, now)` : ce qui reste à sortir.
3. **Branchements** :
   - `flotteAuSol(p)` ajoute les vaisseaux sortis ; `defsOf(p)` les défenses sorties ;
   - `defEnFile(p)` compte la file lue (et ignore un minuteur « Lancé » déjà
     présent dans la file lue, pour ne pas compter deux fois) ;
   - `chantierFlou(p)` reste faux quand la file a été lue après le lot vu :
     plus de bouton Actualiser après chaque lot ;
   - onglet Défense : colonne « En file », manque = cible − au sol − en file ;
     un lot dont le nom n'est pas reconnu affiche « ? » ;
   - Aujourd'hui : une attente « Défense · <planète> : chantier occupé jusqu'à
     HH:MM, puis … » quand le modèle a encore un manque.

## Limites (dites, pas cachées)

- Un lot **annulé** ou **accéléré à l'antimatière** fausse l'extrapolation
  jusqu'à la prochaine lecture de l'encadré (toute visite de Vue d'ensemble,
  Chantier ou Défense de la planète la recale).
- L'encadré ne donne la file que de la planète affichée : une autre planète
  reste comme aujourd'hui jusqu'à ce qu'on y passe.

## Tests

- `test/page.js` : les trois pages enregistrées → lot 203 × 547, file
  [lanceur × 7], heures cohérentes.
- Moteur : unités sorties à t0, t0 + 1 unité, fin du lot, lot suivant ;
  scénario Tabarnakis (300 au sol, 199 en file, manque 1) ; pas de double
  compte avec « Lancé » ; plus de `chantierFlou` quand la file est lue.
- Chaque test validé par mutation.
