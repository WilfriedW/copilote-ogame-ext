# ENH-136 : sortir les seuils en dur et faire entrer les alertes cachées dans rules.json

Issue #136. Après ISS-135 (#141), qui touche `rules.json` et `surplus.js`.
Gros changement (fichiers chauds `rules.json` et `app.js`, 3 nouvelles règles) : ce plan se valide avant de coder.

## Principe
Aucun changement visible avec les valeurs par défaut : le plan, les cartes et les textes restent les mêmes
octet pour octet, et les vérifications existantes passent sans modification. Chaque étape se termine par
`node test/run.js` au vert.

## Décisions à valider
1. **Textes du plan.** Les raisons de `pickBuildings` (nanites, labo, équilibre, énergie négative) ne sont pas
   les `raison` des règles : elles sont plus courtes et portent d'autres variables. Les remplacer par `raison`
   changerait l'écran et casserait les tests. Proposition : un champ `plan` par règle dans `rules.json`
   (et `REGLES_SECOURS`), lu par `regleTexte(id, 'plan', …)`, qui reprend le texte actuel mot pour mot.
2. **Durée d'« Ignorer » (24 h).** Proposition : une clé générale `ignorerHeures: 24` en tête de `rules.json`,
   réglable dans Réglages › Règles du moteur (un champ en tête de carte, avant les volets), stockée dans
   `S.settings.ignorerHeures`.
3. **Nouvelles règles venues de `planetAlerts`.**
   - `INST_FIELDS_FULL` (critique) : 0 case libre (bad) et 1 case libre (warn). Verrou : non, la simulation n'en
     dépend pas (le refus de construire sur planète pleine reste dans `pickBuildings`, indépendant de la règle).
   - `RES_MINES_THROTTLED` (conseil) : « Remonter les mines à 100 % » et « Mines bridées ».
   - `RES_ENERGY_OPTION_SKIPPED` (conseil) : satellites ou fusion écartés.
   Leurs niveaux de sévérité actuels (bad, warn, good) sont gardés tels quels : le niveau de la règle n'en décide
   que s'il est plus fort.

## Tâches
- [ ] **Seuils en paramètres** (un commit par ligne du tableau de l'issue, test d'abord pour chacun : changer le
      paramètre change le comportement, la valeur par défaut ne change rien)
  - [ ] `INST_LAB_NETWORK.facteurCout: 3` (`journee.js`, borne du labo)
  - [ ] `INST_ROBOTS_TARGET` (nouvelle règle conseil, `pousser`, `plafond: 10`, `diviseur: 2`, `facteurCout: 3`),
        raison du plan « Accélère toutes les constructions »
  - [ ] `RES_STORAGE_FULL.fenetreJours: 7` (`SURPLUS_GARDE_MS`)
  - [ ] `RES_STORAGE_FULL.vise: 0.9` (`DEF_SURPLUS_VISE`), distinct d'`avertir`, qui n'est pas touché
  - [ ] `RES_STORAGE_FULL.transfertMin: 5000` (`SURPLUS_MIN`, lu par palier, surplus et plan)
  - [ ] `ignorerHeures: 24` (`IGN_MS`, décision 2)
  - [ ] `RES_STORAGE_SOON.horizonLivraisons: 24` (`EVAL.storageEta`)
- [ ] **Alertes hors moteur → règles** (décision 3) : évaluateurs dans `EVAL`, `planetAlerts` les lit par `deRegle`,
      règles critiques ajoutées à `REGLES_SECOURS`
- [ ] **Raisons du plan depuis `rules.json`** (décision 1)
- [ ] Les nouveaux champs se règlent dans Réglages › Règles du moteur (les paramètres numériques y sont déjà rendus)
- [ ] Version mineure, notes `docs/releases/v<version>.md`

## Tests prévus
- Par seuil : la valeur par défaut donne le même résultat qu'avant ; une autre valeur le change (mutation : remettre
  la constante en dur → échec).
- Les trois alertes : décocher la règle les fait taire ; cochée, l'alerte est identique à avant.
- `REGLES_SECOURS` couvre `INST_FIELDS_FULL` ; le test existant « secours = rules.json » passe.
- Raisons du plan : modifier le champ `plan` dans un `rules.json` de test change le texte de l'acte.

## Hors périmètre
`avertir` (décision de Wilfried), les horizons de hangar et le texte à 98 % (#135), l'affichage en volets (#133).
