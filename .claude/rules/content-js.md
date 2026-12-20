---
paths:
  - "content.js"
  - "masque.js"
  - "masque-conf.js"
  - "config/**"
---

# Code qui tourne dans la page du jeu

- Lire le DOM du jeu, ne jamais déclencher d'événement (`click`, `submit`, `dispatchEvent`), ne jamais remplir un champ du jeu.
  **Seule exception** (ENH-145, choisie par Wilfried le 2026-11-28) : sur `fleetdispatch`, quand le lien du Copilote porte
  `cpcharge`, `poseCharge` écrit une fois les trois champs de ressources (`#metal`, `#crystal`, `#deuterium`) et leur
  envoie `input` et `change`. Jamais de clic, jamais d'envoi, aucun autre champ. Ne pas l'étendre sans nouvelle décision.
  **Deuxième exception** (ISS-164, choisie par Wilfried le 2026-11-28) : sur `fleetdispatch` en mission 15, quand le lien
  porte `cpexpo=<h>`, `poseDureeExpo` règle une fois `#expeditiontime` sur `h` (si le menu l'offre) et lui envoie `change` :
  sans cela le jeu garde une durée à 0 et refuse l'envoi.
  **Troisième exception** (ENH-228, choisie par Wilfried le 2026-11-30) : sur `defenses` ou `shipyard`, quand le lien
  porte `openTech=<case>&cpnombre=<n>` et nomme la planète ouverte, `poseNombre` écrit une fois `n` dans le champ
  « Nombre » (`#build_amount`) du panneau de cette case, s'il est vide, et lui envoie `input` et `change`, puis lui
  retire le focus (ISS-272 : le jeu vide ce champ quand il reprend le focus). Jamais de clic sur Construire, aucun autre champ.
  **Quatrième exception** (ISS-505, choisie par Wilfried le 2026-12-11) : sur `fleetdispatch`, quand le lien porte
  `cpvitesse=<pct>`, `poseVitesse` clique une fois la case `<pct>` de la barre `#speedPercentage` (si elle n'est pas déjà
  choisie), puis relit la case choisie ; si le jeu n'a pas suivi, le témoin dit `refusee` et rien ne recommence. Seul clic
  permis, jamais sur Envoyer.
  **Cinquième exception** (ENH-604, choisie par Wilfried le 2026-12-16) : sur la page Ferrailleur (`#div_scrap`), au clic
  du joueur sur le bouton « Remplir le conseil » de l'encart, `remplitFerraille` écrit la vente conseillée (bornée par le
  stock et la place libre) dans `#ship_<id>` (valeur et attribut `data-quantity`, que lit le jeu), puis envoie un seul
  `focusout` au dernier champ : le jeu chiffre alors son offre (sa propre demande `scraptrade`, sans vente) et rallume
  son bouton. Jamais de `focus` (il vide le champ), jamais de clic sur « Mettre à la ferraille » ni « Négocier ».
- Seules écritures permises : les marquages et masquages déjà prévus (classes, éléments ajoutés par le Copilote, préfixés).
  Exemple : la ligne `.copilote-vols` sous la case choisie de la barre de vitesse de la page Flotte (ENH-240), qui lit le briefing et n'écrit dans aucun champ.
  Autre exemple : l'encart `.copilote-geste` en tête de la page Flotte (ENH-644), qui compare les vaisseaux du lien (`am<id>`) aux cases lues.
- Aucune requête `fetch`/XHR vers le serveur du jeu au nom du joueur.
- La page ne modifie pas l'état du panneau : elle **demande** dans le stockage (ex. `prioAsk`), le panneau reste le seul écrivain.
- Tout sélecteur du jeu va dans `config/hide-selectors.json` ou une constante nommée : le jeu change ses classes sans prévenir.
- Chaque changement ici a son test dans `test/page.js`.
