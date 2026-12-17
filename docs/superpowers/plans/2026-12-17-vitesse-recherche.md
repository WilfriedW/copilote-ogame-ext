# ENH-614 : conseil « Vitesse de recherche » (IRN et labos)

Issue : #614 (Geof). Choix de Wilfried du 2026-12-17 : la phase suit la
**règle du coût par point**, pas l'exemple de l'issue (labos montés au niveau 12).
ISS-613 (#615, v2.178.1) est fusionnée : aucun labo n'est proposé pendant une
recherche ni hors du Réseau (`laboAccelere`, `src/economie/centre.js`).

## Ce que voit le joueur

Une carte **Conseil** « Vitesse de recherche », dans Aujourd'hui › Conseils
seulement. Elle ne sort que si la phase conseillée raccourcit la prochaine
recherche d'au moins `gainMin` %. Elle ne touche ni `S.prio` ni le plan du jour.

Contenu :
- la phase, chantier par chantier (planète, niveau, coût) ;
- la somme effective de labos, avant et après (« 43 → 53 ») ;
- la durée de la prochaine recherche, avant et après (« 43 h → 36 h, −18 % ») ;
- le coût total ;
- l'ordre : les labos dans le creux entre deux recherches (le jeu les refuse
  pendant une recherche), l'IRN en dernier (c'est elle-même une recherche),
  puis reprendre la priorité. Pendant une recherche, l'heure du creux (fin de
  la recherche en cours).

Le bouton de la carte mène à la page Recherche, case IRN entourée
(`conseilUrl` : `repond {kinds:['t'], tk:'irn'}`). Le texte dit où poser l'IRN
en cible (Réglages › Recherche › Cibles). Je n'ajoute pas de second bouton
interne vers les Réglages, sauf si un mécanisme existant le permet sans
nouvelle plomberie : je le dirai dans la PR.

## Exemple corrigé (empire de Geoffrey, 17/12/2026)

IRN 3, labos 12 (centre) / 11 / 10 / 10, cinq planètes sans labo, ratio 3:2:1.
Coûts en équivalent métal (1 C = 1,5 M ; 1 D = 3 M) :

| Option | Coût | Points gagnés | Par point |
|---|---|---|---|
| IRN 4 et un labo neuf 0→10 | ≈ 10,6 M + 1,4 M = 12,0 M | +10 | **≈ 1,20 M** |
| Labo 10→11 (Tourtierion ou Tabarnakis) | ≈ 1,43 M | +1 | 1,43 M |
| Labo 11→12 (Erablis) | ≈ 2,87 M | +1 | 2,87 M |
| Centre 12→13 | ≈ 5,7 M | +1 | 5,7 M |

Aucun niveau de labo n'est moins cher par point que l'IRN : la phase est
**Saguenaia 0→10, puis IRN 4**, somme 43 → 53, recherches **≈ −18 %**
(≥ 15 %, la carte sort). C'est ce que le test vérifiera à la place du premier
critère de l'issue.

## Calcul

Nouveau module `src/economie/vitesse-recherche.js` :

- `sommeLabos(labs, centreId, irn, requis)` : la somme effective, pure, même
  règle que `labEffectif` (centre + N meilleurs labos des autres planètes,
  ceux qui ont au moins le labo requis). Un test garde
  `sommeLabos(état réel) === labEffectif(requis)`. `labEffectif` ne change pas.
- `rechercheVisee()` : la première priorité de recherche du joueur, sinon
  `nextResearch().list[0]`. Son labo requis filtre la somme.
- `optionsVitesse()` : les options, chacune avec son coût brut, son coût en
  équivalent métal (`S.settings.ratio`), ses points gagnés et son coût par
  point :
  - **IRN n+1 et un labo neuf** monté de 0 à `niveauNouveauLabo` sur la planète
    sans labo qui a le plus de cases libres (`casesLibres`). Coût IRN :
    `levelCost(T.irn, n+1)`. Les prérequis de l'IRN (Labo 10, Ordinateur 8,
    Hyperespace 8) : s'il en manque, l'option n'existe pas (pas de chaîne de
    prérequis dans cette carte). Si aucune planète n'est libre, l'IRN seule
    (son labo relié en plus est alors le meilleur labo hors réseau, s'il y en a).
  - **+1 niveau** sur chaque labo relié, centre compris. Un labo qui n'entrerait
    pas dans le Réseau n'est jamais compté (`laboAccelere`).
- `phaseVitesse()` : on prend, du moins cher par point au plus cher, les
  niveaux de labo moins chers par point que l'option IRN. Après chaque niveau
  pris, l'option de ce labo est recalculée (le niveau suivant coûte le
  double). On s'arrête au premier qui coûte plus cher. L'IRN et son labo neuf
  ferment la phase. Gain = 1 − (1 + somme avant) / (1 + somme après), même
  formule que `researchTime`.
- Aucune simulation de journée par option : quelques sommes, c'est tout.

## Règle

`rules.json`, nouvelle règle `RECH_VITESSE` : domaine `recherche`,
cat `techeco`, niveau `conseil`, condition `researchSpeed`, effet `marquer`,
statut `heuristique`.
Paramètres : `gainMin` 15, `niveauNouveauLabo` 10, `dureeMinH` 0 (désactivé).
Elle se règle dans Réglages › Règles du moteur, comme les autres.

`EVAL.researchSpeed` (`src/plan/constats.js`) ne rend un constat que pour la
planète du centre (une seule carte pour l'empire), avec `vars` : phase, avant,
après, gain, durées, coût, heure du creux.

## Tests (`test/vitesse-recherche.test.js`, branché dans `test/run.js`)

1. L'empire de l'exemple donne la phase Saguenaia 0→10 puis IRN 4, 43 → 53,
   gain ≈ 18 %, et le coût total.
2. Avec des labos bas (par ex. 12 / 6 / 6 / 6), les niveaux de labo bon marché
   passent devant l'IRN, chacun recalculé après sa montée.
3. Sous `gainMin`, aucun constat.
4. `S.prio` et le plan du jour sont identiques avec et sans la règle.
5. Pendant une recherche, la carte donne l'heure du creux.
6. Un labo hors du Réseau n'est jamais compté dans le gain.
7. `sommeLabos` sur l'état réel égale `labEffectif`.
8. Mutations : saboter le coût par point et le seuil, voir 1 à 3 échouer.

Le point 6 de l'issue (IRN posée en priorité : le plan prépare-t-il les labos
dans le creux ?) : je le vérifie par un test d'observation. S'il ne le fait
pas, je le signale dans la PR sans le coder ici.

## Hors périmètre

Bonus de formes de vie et officiers sur la durée, labos de lune, IRN devant les
priorités d'office.

## Fichiers touchés

`src/economie/vitesse-recherche.js` (nouveau), `src/plan/constats.js`,
`rules.json`, `test/vitesse-recherche.test.js` (nouveau), `test/run.js`
(une ligne), `docs/releases/v<version>.md`, `app.js` et `manifest.json`
(version, mineure).
