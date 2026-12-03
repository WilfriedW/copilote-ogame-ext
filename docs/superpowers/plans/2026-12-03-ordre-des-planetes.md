# Proposition : planètes du jeu triées par éloignement, carré de ressource

> Validée par Wilfried le 2026-12-03 (carte de décision : « A et B, au choix dans Réglages »). Les commandes vivent dans la carte Page du jeu, pas dans une carte à part.

Maquette : /mnt/project-files/planetes-eloignement/maquette.png (tes 8 planètes, icônes tirées de ta capture, chiffres calculés sur ta save du 3 décembre).

## Ce que fait l'option (coupée par défaut)
Réglages › Affichage › « Liste des planètes du jeu » : **Ordre du jeu** (défaut, rien ne change pour Geof) · **Éloignement** · **Ressource puis éloignement**, et une case « Carré de ressource ».

## « Éloignement » : recommandé = distance de vol depuis la planète mère
- Formule du jeu déjà dans le code (`distance`, src/flotte/vaisseaux.js) : même système 1 000 + 5/position, autre système 2 700 + 95/système.
- Planète mère = la première de la liste du jeu (réglable si besoin). Égalité : ordre des coordonnées.
- Résultat chez toi : HQ 88 4 (0) · C 88 1 (1 015) · C 90 1, C 90 3, D 90 13 (2 890) · C 85 3 (2 985) · D 92 11 (3 080) · M 79 8 (3 555).
- Écartés : depuis la planète ouverte (la liste bougerait à chaque clic) ; ordre brut des coordonnées (garde les voisines ensemble, mais ne dit pas « loin de quoi »).

## « Ressource à optimiser » : recommandé = spécialité du terrain
- Pour chaque planète, la ressource où son sol est le plus proche du meilleur de l'empire (position et température seulement, même calcul que la vocation existante `terrainRates`).
- Sur ta save, elle redonne exactement tes lettres : M 79 8 métal, C × 4 cristal, D × 2 deutérium ; HQ 88 4 sort métal (de peu : 0,79 contre 0,77 en cristal).
- Écartés : la mine la plus rentable du moment (`rankUpgrades`) change au fil des niveaux et contredit tes noms (C 88 1 → métal, D 90 13 → cristal) ; la ressource qui bloque la prochaine priorité, trop changeante pour un repère fixe.

## Comment, sans toucher au jeu
- Affichage seulement : `order` CSS sur les `.smallplanet` de `#planetList`. Le DOM du jeu ne bouge pas, donc la lecture de content.js et `ordrePlanetes()` voient toujours l'ordre réel.
- Option coupée : aucune classe posée, rien ne change (ENH-288 intact).
- Option allumée : le panneau suit le même ordre que la liste affichée (esprit d'ENH-288 : même ordre partout), via une seule fonction de tri partagée.

## Angles morts
- Les flèches « planète précédente / suivante » du jeu gardent l'ordre réel du jeu.
- OGame a peut-être déjà un tri natif (Options, par coordonnées) : non vérifié ; il ne fait pas l'éloignement ni la ressource.
- Une planète moyenne (position 4 à 12, température tiède) a une spécialité faible : la HQ est métal à 3 % près. Option possible : carré estompé sous un écart réglable dans rules.json.
- La vue « peau » qui monte les planètes en haut doit garder le même ordre (même CSS, à vérifier).
