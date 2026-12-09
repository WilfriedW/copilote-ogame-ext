# Prévisionnel des cibles (ENH-444 à ENH-447)

Conception validée par Wilfried le 2026-12-09 (« on va avec cette première version »).
Maquette : dossier de projet `previsionnel/maquette.png`.

## Idée

Le moteur réagit aux ressources du moment. Les cibles (priorités) doivent devenir
un chemin daté et visible, que le moteur suit et dont il signale les écarts.
Ce chemin existe déjà dans `simulateDay` : une session par connexion, avec le
convoi de palier, la garde des sources et les réserves des priorités. Il s'agit
de le pousser sur plusieurs jours et de le montrer, pas d'écrire un second moteur.

## Décisions

- **Horizon** : 72 h (`rules.json` › `previsionnel.heures`), calculé à part du plan
  du jour, sans le plafond de 80 connexions. Le calcul est gardé `tenuMinutes`
  (5) tant que cibles, files, vols et niveaux n'ont pas changé : le stock qui
  avance n'invalide pas le calcul, ce qui empêche les dates de clignoter.
- **Étape** : préalable (hangar, prérequis, labo occupé), convoi (vol qui porte
  la clé d'un objectif de la cible), lancer, cible. Un chantier qui passe avant
  sur la même planète est « hors chemin », en gris.
- **Dérive** : écart entre la fin recalculée et une fin engagée, bande morte de
  max(2 h, 10 %), hystérésis +2 h / +1 h, 2 relevés de suite. Les expéditions ne
  comptent jamais comme un revenu.
- **Carte qui retarde une cible** (choix de Wilfried, carte de décision) : elle est
  déclassée, avec le retard chiffré et un bouton « quand même ». Elle n'est
  jamais cachée. L'énergie, le stock au plafond, la nuit, une attaque, les
  satellites temporaires et les expéditions ne sont jamais déclassés.

## Découpage

- [x] **ENH-444 (moteur)** : `simulePrevision`, `previsionnel()` (journee.js),
  `cheminDe` / `ensuiteDe` (src/plan/chemin.js, fonctions pures), les actes portent
  `pour` (clés des objectifs servis), `previsionnelReglages` (moteur.js).
  Tests : test/chemin.test.js.
- [x] **ENH-445 (vue)** : onglet « Prévu » dans Aujourd'hui, juste après Maintenant.
  Il remplace « Tes priorités ». Le calcul se lance à l'ouverture de l'onglet,
  jamais à chaque relevé hors de l'onglet (environ 700 ms sur la save réelle).
- [x] **ENH-446** : chemin engagé (`S.chemin`, synchronisé), dérive et cause.
- [ ] **ENH-447** : déclassement des cartes hors chemin, avec le retard chiffré.

## Points de vigilance

- Le plan du jour reste identique : `simulateDay` et `dernierPlan` ne voient
  rien du prévisionnel (testé sur la première connexion).
- Le rattachement d'un convoi à une cible se lit dans `pour` (clé
  `prio:<pid>:…`, `t:<k><lvl>`, `prio:lf:…`), jamais dans le texte d'une carte.
