# Gabarits de carte communs (ENH-324 à ENH-328)

Revue des cartes du 2026-12-02 (inventaire, défauts, maquettes avant/après) :
https://claude.ai/artifact/3CoRHdQTU3w31rsSU24hBV — choix de Wilfried : les
trois gabarits.

## Les gabarits

- **A · Action** : sur-titre (niveau, domaine, verbe, ⓘ) et boutons en haut à
  droite ; titre « quoi → où » ; une ligne de faits sur toute la largeur. La
  carte de vol de l'ENH-319 en est le modèle.
- **B · Constat** : la même tête, puis les remèdes à plat, un par ligne, chacun
  avec son bouton. Jamais plus d'un niveau de cadre sous la ligne de planète.
- **C · Ligne d'état** : nom, échéance alignée à droite, ⓘ.

Règles communes : niveau = liseré gauche + un mot en tête ; planète non
répétée ; boutons en haut à droite ; coûts en puces M / C / D ; aide, tableau
des vitesses et « À recopier » derrière le ⓘ.

## Étapes (issues d'interface : en série)

- [x] ENH-324 : `src/vues/carte.js` (`gabCarte`, `gabRemede`, `gabLigne`,
      `gabPuces`, `gabNiv`), règles CSS, Alertes (`conseilHtml`).
- [ ] ENH-325 : Maintenant (après la PR #320).
- [x] ENH-326 : Ressources en trop (`envoiRemede` dans aujourdhui.js, réutilisable par Sécurité ;
      tests ISS-157 et ISS-192 réécrits avec l'accord de Wilfried : le fond reste, la forme change).
- [x] ENH-327 : Sécurité, plan de la nuit (constat + « Mettre à l'abri » via envoiRemede), flottes en vol
      au gabarit C (volEnCours). L'alerte d'attaque garde son itinéraire (tests ISS d'attaque), à reprendre.
- [ ] ENH-328 : Expéditions.

## Tests

`test/gabarits.test.js` : la forme des briques, chaque conseil des Alertes au
gabarit B ou C, la raison en une phrase, les règles CSS présentes. Validé par
mutation (liseré retiré, remède retiré, raison retirée, Pour info en carte).

## Reste ouvert

Les textes des règles nomment encore la planète (« … sur HQ 88 4 ») : ils
viennent du moteur et des tests l'épinglent ; à reprendre à part si gênant.
