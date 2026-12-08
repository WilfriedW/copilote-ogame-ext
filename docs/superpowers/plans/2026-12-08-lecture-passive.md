# Plan : actualiser rarement, par une lecture passive renforcée (ENH-412)

> Choix de Wilfried le 2026-12-08 (carte de décision) : pas de relevé en arrière-plan, la lecture passive renforcée. Plan à valider avant de coder.

## Pourquoi pas de relevé automatique
Le fil officiel « Forbidden features » de Gameforge interdit le rafraîchissement automatique des pages, l'interrogation continue du serveur, les exécutions planifiées et tout appel qui allume l'étoile d'activité. Un relevé qui tourne seul est exactement cela, et il montrerait de l'activité sur chaque planète, la nuit comprise.

## Lot 1 : l'âge seul ne fait plus sortir le bouton (moteur, src/vues/entete.js)
Aujourd'hui `releveARelire` sort dès 60 min (planète avec carte) ou 3 h (les autres), alors que `stockNow` extrapole déjà le stock par la production, borné par les hangars. Ce qui rend l'extrapolation fausse n'est pas le temps, c'est un fait que le copilote n'a pas vu.

Nouvelle règle, par planète lue (`p.gid`) :
- **sort** si un de ces faits est postérieur à `p.stock.at` :
  - arrivée sur cette planète d'un vol hostile (combat possible, pillage) ;
  - arrivée d'un vol à nous dont la cargaison est inconnue (retour d'expédition, retour de pillage, stationnement sans fret lu) ;
- **sort** comme aujourd'hui : planète neuve ou jamais lue, chantier à recompter, défense jamais lue ;
- **sort** au-delà d'un plafond de sûreté, défaut 24 h (le marchand, une annulation, un réglage de production changé ailleurs : ce que rien ne trace). Le réglage « Relevé à refaire après » de Réglages › Données devient ce plafond (choix 6 h, 12 h, 24 h, 48 h). Un ancien réglage en minutes est ramené au défaut.
- L'infobulle du bouton dit pourquoi, planète par planète (« C 90 3 : retour d'expédition à 14:02, butin inconnu »).

Le calcul des arrivées passe par `mouvements()` (src/flotte/vaisseaux.js), qui sait déjà le camp, la cible, l'heure et la cargaison. La fonction nouvelle va dans src/economie/ (domaine du stock), pas dans entete.js.

## Lot 2 : une cargaison connue s'ajoute au stock
Un transport, un stationnement ou un retour dont le jeu montre la cargaison (liste des vols) se pose dans `stockNow` à son heure d'arrivée, toujours borné par les hangars. La planète ne devient pas « à relire ». Le plan simulé le fait déjà pour la journée (src/plan/livraisons.js) ; il faut l'état présent, et éviter de compter deux fois quand la planète est relue après l'arrivée (on n'ajoute que les arrivées postérieures à `p.stock.at`).

## Lot 3 : lire la page Empire du jeu
La page Empire (`component=empire`) montre en un écran toutes les planètes : stock, production, niveaux, vaisseaux, défense. Quand le joueur l'ouvre (clic, touche E du rail), content.js la lit et date chaque planète de ce chargement. Un seul clic remplace alors la cinquantaine d'arrêts du relevé.

Vérifié sur la page enregistrée par Wilfried le 2026-12-08 (s284-fr) : la page lui est accessible ; le jeu passe à `createImperiumHtml` un objet JSON avec, par planète, `id` (le `gid`), stock, niveaux de bâtiments, vaisseaux, défense, formes de vie, recherches et énergie (« consommée / produite »). Lu comme du texte par `ogEmpire` (ids.js), rangé par `fondEmpire` (background.js). Les lunes (vue séparée, `type` 3) ne sont pas lues : leur page n'a pas été vue.

## Critères
- Planète relevée il y a 2 h, rien arrivé : bouton caché.
- Retour d'expédition arrivé : bouton rouge, la planète et la raison dans l'infobulle.
- Transport à cargaison connue arrivé : bouton caché, stock = extrapolation + cargaison.
- Page Empire ouverte : toutes les planètes rajeunies.
- Aucune requête, navigation ou écriture ajoutée. Tests d'abord, validés par mutation.

## Angles morts
- Les retours d'expédition sont fréquents : la planète de départ des expéditions restera souvent « à relire ». Lire le butin dans le message d'expédition serait une suite possible, hors de ce plan.
- Le marchand et les annulations ne laissent aucune trace : seul le plafond de 24 h les rattrape.
- Le relevé multipage existant reste tel quel ; sa conformité aux règles Gameforge (et celle des notifications) est un sujet séparé.

## Découpage
Une PR par lot, dans l'ordre 1, 2, 3. Le lot 3 attend la page réelle.
