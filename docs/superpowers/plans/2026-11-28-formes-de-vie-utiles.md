# ENH-143 : formes de vie, ne monter que ce qui sert

Issue #143 (Geof). Wilfried a demandé un plan validé avant de coder (2026-11-28).
Fichiers touchés : `src/formes-de-vie/formes-de-vie.js` (`lfCandidates`, évaluateurs `FDV_*`), `rules.json`
(fichier chaud), `src/plan/journee.js` (lecture seule de `lfCandidates`, aucun changement attendu), tests dans
`test/formes-de-vie.test.js`.

## Ce que fait le code aujourd'hui (vérifié)
- `lfCandidates(p, queue)` trie les cases chiffrées : productives d'abord (`eff`, lu par `content.js` dans le
  texte de la case), puis **toutes les autres par prix**. L'appelant (`lfPass`, `journee.js` ~l. 1450) prend
  la première : c'est ce qui monte les Ambassadeurs intergalactiques (11201) et le Secteur résidentiel.
- `lfPousses` met déjà la base (habitat, nourriture) en tête quand une case est bloquée par la population
  (`FDV_POP_LIMIT`) ou quand la base est sous son palier (`FDV_BASE_FIRST`).
- Une priorité du joueur (`priosLf`) passe devant tout.
- Le niveau de la race (découvertes) n'est lu nulle part.

## Décisions à valider (mes choix par défaut entre crochets)
1. **Cases ni productives ni utiles.** L'issue veut qu'elles ne soient plus proposées. Le copilote ne connaît
   pas l'arbre des déblocages des bâtiments (quel niveau d'un bâtiment ouvre quel emplacement) : il ne lit que
   l'état `pop` ou `locked` des cases. [**Strict** : une case sans `eff` n'est proposée que si une règle la
   pousse (`FDV_POP_LIMIT`, `FDV_BASE_FIRST`), si elle débloque une case productive bloquée, ou si le joueur
   l'a mise en priorité. Les autres restent accessibles par une priorité. Une liste `lfUtiles` dans
   `rules.json` permet de rendre une case proposable sans code.]
2. **« Débloque une case productive ».** Le jeu ne dit pas quelle case en débloque une autre, il dit seulement
   « bloquée par la population ». [Seul ce cas est traité : une case productive à l'état `pop` rend l'habitat
   et la nourriture proposables (c'est déjà `FDV_POP_LIMIT`, élargi à la file de recherche si besoin).]
3. **Ambassadeurs intergalactiques au niveau 1.** C'est l'affirmation de la FAQ citée par l'issue, je ne l'ai
   pas recoupée. [`lfPlafonds` dans `rules.json` : `{"11201": {"niveau": 1, "portee": "compte"}}`, réglable ;
   à reprendre si le jeu dit autre chose. Les identifiants des trois autres races ne sont pas plafonnés tant
   qu'on ne sait pas lesquels jouent le même rôle.]
4. **« Signalée une fois ».** Une case au-delà de son plafond y reste pour toujours (un niveau ne baisse pas) :
   une carte qui s'affiche tant que la condition dure ne partirait jamais. [Nouvelle règle
   `FDV_OVER_CAP` (Conseil, `signaler`), qui ne sort que si la case est **en cours d'amélioration** ou
   **proposée** dans le jeu ; « Ignorer » la met de côté comme les autres. Sinon, silence.]
5. **« À coût proche ».** [Paramètre `coutProche: 1.25` sur une règle `FDV_PRODUCTION_FIRST` (statut
   « réglage du copilote ») : entre deux cases productives dont les prix sont à moins de 25 % l'un de l'autre,
   celle dont le niveau est le plus bas de l'empire passe devant.]
6. **Rappel des découvertes.** Le niveau de la race n'est pas lu. [Nouvelle règle `FDV_DISCOVERY_REMINDER`
   (Conseil, `signaler`, « réglage du copilote »), un rappel simple tant qu'une planète a une race ; « Ignorer »
   le met de côté 24 h, ce qui en fait un rappel quotidien. Lire le niveau de la race dans `content.js` est
   laissé à une issue à part.]
7. **`FDV_QUEUE_EMPTY`** : ne se déclenche plus quand `lfCandidates(p, file)` est vide.
8. **Réserve des mines.** L'issue demande que les dépenses de formes de vie ne passent pas devant la réserve
   des mines et de la recherche. C'est déjà le rôle de « Place des formes de vie » (avant, après les bâtiments,
   ou pas du tout) : [pas de changement ici].

## Tâches (tests d'abord, validés par mutation, un commit par tâche)
- [ ] `lfPlafonds` dans `rules.json`, `lfPlafond(p, id)`, appliqué dans `lfCandidates` avant le tri (portée
      `compte` : au plafond dès qu'une planète l'est). Une priorité du joueur reste servie.
- [ ] Filtre strict (décision 1) : sans `eff`, seulement poussée, déblocage, `lfUtiles` ou priorité.
- [ ] Tri : productives, puis cases de déblocage ; à coût proche, le niveau le plus bas de l'empire d'abord
      (décision 5).
- [ ] `FDV_OVER_CAP` (décision 4).
- [ ] `FDV_QUEUE_EMPTY` muet sans case utile (décision 7).
- [ ] `FDV_DISCOVERY_REMINDER` (décision 6).
- [ ] `GLOSSARY.md` et `docs/comment-ca-marche.md` (§ formes de vie).
- [ ] Version mineure, notes de version.

## Risques
- Tests existants qui attendent « la moins chère des N cases » sur une case sans effet : ils figent ce que
  l'issue change. Liste à donner avant de toucher leurs données, comme pour ISS-137.
- Un joueur dont les cases ne sont pas encore lues (`eff` inconnu) verra moins de propositions : c'est voulu,
  la carte « données manquantes » (`FDV_DATA_MISSING`) le dit déjà.
