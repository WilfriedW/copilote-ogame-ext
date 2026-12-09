# ENH-454 : le profil remplace « Place de la recherche » et « Place des formes de vie »

Choix de Wilfried (2026-12-09, carte de décision) : « Cases + points par case ».

## Constat

Trois réglages disent la même chose de trois façons :

| Réglage | Ce qu'il fait aujourd'hui |
|---|---|
| Case « Recherche (armes et économie) » | +2 au poids des cartes de recherche (`poidsCat`) : ordre d'affichage seulement |
| Menu « Place de la recherche » | `first` : la prochaine recherche devient critique, le plan épargne pour elle avant les chantiers de la planète du labo |
| Menu « Place des formes de vie » | `first` / `after` / `off` : passe des formes de vie avant les bâtiments, après, ou jamais |

## Ce qui change

1. **Un poids par case.** Chaque case du profil, une fois cochée, porte un réglage de 1 à 3 points (●○○ à ●●●, un clic sur un point). Une case décochée garde le poids que le style lui donne, comme aujourd'hui. Valeur au premier cochage : celle d'aujourd'hui (poids du style + 2, plafonné à 3).
2. **Nouvelle case « Formes de vie »** : bâtiments et recherches de forme de vie (nouvelle catégorie `lf` dans profils.js, poids 0 pour tous les styles). Décochée = 0 = le plan n'y touche pas.
3. **Les deux menus disparaissent** de Profil et plan du jour et de Réglages. Le moteur les déduit du profil :
   - `lfMode()` : `off` si poids(lf) = 0 ; `first` si poids(lf) ≥ poids(mines) ; sinon `after`.
   - `researchMode()` : `first` si poids(recherche) ≥ poids(mines) ; sinon `normal`.
4. **Le même poids range les cartes** (`poidsCat`, déjà en place) et, depuis ENH-453, les familles de bâtiments.
5. **Reprise des anciens réglages, une seule fois** (`S.profil.points` absent) :
   - formes de vie `off` → case décochée ; `after` → cochée à 1 point ; `first` → cochée au poids des mines ;
   - recherche `normal` → si la case Recherche est cochée, ses points sont fixés juste sous les mines (2 pour un mineur) pour que rien ne bouge ; `first` → poids des mines.

## Ce que je ne change pas

- « Ce que le plan vise » (feuille de route de recherche), la livraison, les heures : ils restent.
- `S.day.research` et `S.day.lf` restent lus par la reprise puis ignorés (pas supprimés, pour la synchro entre deux postes d'une version plus ancienne).

## Point d'attention

Pour toi (mineur, Recherche cochée), la recherche vaut 3 aujourd'hui. La reprise la met à 2 pour garder « à son tour ». Mettre 3 points la fera passer avant les bâtiments, c'est le point de plus que tu évoquais.

## Vérifications

- Nouvelles : poids par case (UI et `poidsCat`), case Formes de vie à 0 = aucune carte FdV, `lfMode`/`researchMode` déduits, reprise des anciens réglages.
- Existantes : les tests qui posent `s.day.lf` ou `s.day.research` devront poser des points à la place. Liste exacte et accord avant de les toucher.
