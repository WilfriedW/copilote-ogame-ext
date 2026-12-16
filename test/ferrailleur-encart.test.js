/* L'encart de la page Ferrailleur (demande de Wilfried, 2026-12-03) : le jeu
   refuse un lot qui rendrait plus que la place libre des entrepôts, sans dire
   de combien. L'encart chiffre chaque type avant le clic. Page relevée sur le
   jeu : /mnt/project-files/ferrailleur/page-ferrailleur.html (C 88 1, 140 000
   de deutérium au plus). ENH-358. Lancé par test/run.js. */
const { runPage } = require('./page');

module.exports = ({ t, assert }) => {
  const PAGE = '?page=ingame&component=trader&action=scrap';
  const ICI = '33668005';
  const SKIN = {
    ferraille: {
      taux: 0.35,
      couts: { 202: [2000, 2000, 0], 203: [6000, 6000, 0], 206: [20000, 7000, 2000], 207: [45000, 15000, 0], 212: [0, 2000, 500], 401: [2000, 0, 0] },
      noms: { 202: 'Petit transporteur', 203: 'Grand transporteur', 206: 'Croiseur', 207: 'Vaisseau de bataille', 212: 'Satellite solaire', 401: 'Lanceur de missiles' },
      // le panneau compte d'autres hangars que la page : la page fait foi quand elle les dit
      caps: { [ICI]: [2920000, 1590000, 865000] },
      vente: { [ICI]: { 206: 5 } }
    }
  };
  // la planète de la capture : 587 838 de métal, du cristal, et du deutérium presque plein
  const page = o => runPage(Object.assign({ search: PAGE, planetId: ICI, skin: SKIN, stock: [587838, 1000000, 139000],
    ferrailleur: { ships: { 202: 40, 203: 676, 204: 0, 206: 9 }, defs: { 401: 399 }, caps: [1590000, 1590000, 140000] } }, o));
  const ligne = (f, nom) => f.lignes.find(l => l[0].txt === nom);

  t('ENH-358 : une ligne par type en stock, ce que rend le lot entier', () => {
    const f = page().ferraille();
    assert.ok(f, 'encart posé');
    assert.equal(f.n, 1);
    assert.match(f.tete, /taux de 35 %/);
    assert.deepEqual(f.lignes.map(l => l[0].txt), ['Petit transporteur', 'Grand transporteur', 'Croiseur'], 'pas de ligne pour un type à 0');
    const gt = ligne(f, 'Grand transporteur');
    assert.equal(gt[1].txt, '676');
    // 676 × 6 000 × 35 %
    assert.match(gt[2].txt, /^1\s419\s600 M · 1\s419\s600 C$/);
    assert.match(gt[2].titre, /Un seul rend 2\s100 métal, 2\s100 cristal, 0 deutérium/);
  });

  t('ENH-358 : combien tiennent dans la place libre, et la ressource qui bloque', () => {
    const f = page().ferraille();
    assert.match(f.place, /métal 1\s002\s162 · cristal 590\s000 · deutérium 1\s000/);
    // 590 000 de cristal libre / 2 100 par Grand transporteur = 280 (le métal en laisserait 477)
    const gt = ligne(f, 'Grand transporteur');
    assert.equal(gt[3].txt, '280 au plus : cristal plein');
    assert.equal(gt[3].cls, 'cp-fer-limite');
    // un Croiseur rend 700 de deutérium : 1 000 de place, un seul passe
    assert.equal(ligne(f, 'Croiseur')[3].txt, '1 au plus : deutérium plein');
    assert.equal(ligne(f, 'Petit transporteur')[3].txt, 'tous');
  });

  t('ENH-358 : la vente conseillée par le panneau', () => {
    const f = page().ferraille();
    assert.equal(ligne(f, 'Croiseur')[4].txt, 'en vendre 5');
    assert.equal(ligne(f, 'Grand transporteur')[4].txt, '—');
  });

  t('ENH-358 : pas d\'unité perdue à l\'arrondi', () => {
    // 2 × 45 000 × 35 % = 31 500, que le calcul en flottant donnait 31 499
    const f = page({ ferrailleur: { ships: { 207: 2 }, caps: [1590000, 1590000, 140000] } }).ferraille();
    assert.match(ligne(f, 'Vaisseau de bataille')[2].txt, /^31\s500 M · 10\s500 C$/);
  });

  t('ENH-358 : le taux suit l\'offre négociée affichée par la page', () => {
    const f = page({ ferrailleur: { ships: { 203: 10 }, caps: [1590000, 1590000, 140000], offre: '49%' } }).ferraille();
    assert.match(f.tete, /taux de 49 %/);
    // 10 × 6 000 × 49 %
    assert.match(ligne(f, 'Grand transporteur')[2].txt, /^29\s400 M · 29\s400 C$/);
  });

  t('ENH-358 : sans infobulle lisible, la capacité vient du panneau', () => {
    const f = page({ ferrailleur: { ships: { 206: 9 } } }).ferraille();
    assert.match(f.place, /métal 2\s332\s162 · cristal 590\s000 · deutérium 726\s000/);
    assert.equal(ligne(f, 'Croiseur')[3].txt, 'tous');
  });

  t('ENH-358 : l\'onglet Installations de défense se chiffre aussi', () => {
    const r = page();
    r.ongletFerraille(true);
    const f = r.ferraille();
    assert.equal(f.n, 1, 'un seul encart après le changement d\'onglet');
    assert.deepEqual(f.lignes.map(l => l[0].txt), ['Lanceur de missiles']);
    assert.match(f.pied, /Tout vendre rendrait 279\s300 métal, 0 cristal, 0 deutérium/);
  });

  t('ENH-358 : rien sans le panneau, rien hors de la page Ferrailleur', () => {
    assert.equal(page({ skin: {} }).ferraille(), null);
    const ailleurs = runPage({ search: '?page=ingame&component=research', skin: SKIN });
    assert.equal(ailleurs.ferraille(), null);
  });

  /* ISS-361 : après une vente, le panneau comptait encore les vaisseaux vendus
     tant que la page Flotte n'était pas rouverte (Surplus de flotte disait
     129 Éclaireurs à vendre sur D 90 13, le Ferrailleur en montrait 1). La
     page Ferrailleur est un relevé comme les autres. */
  t('ISS-361 : la page dit au panneau ce qui est à quai', () => {
    const snap = page().envois().find(m => m.type === 'snapshot').data;
    assert.deepEqual(snap.ships, { 202: 40, 203: 676, 204: 0, 206: 9 });
    assert.equal(snap.def, 399);
    assert.deepEqual(snap.defs, { rl: 399 });
  });

  t('ISS-361 : hors de cette page, rien n\'est lu dans ses listes', () => {
    const snap = runPage({ search: '?page=ingame&component=research', skin: SKIN }).envois().find(m => m.type === 'snapshot').data;
    assert.deepEqual(snap.ships, {});
    assert.equal(snap.def, null);
  });

  /* ENH-604 : le bouton de l'encart remplit les champs du jeu avec la vente
     conseillée. Le jeu (breakerObj, page du 2026-12-16) lit l'attribut
     `data-quantity` du champ, et sa sortie de champ (`focusout`) lui fait
     calculer l'offre et rallumer « Mettre à la ferraille ». Le Copilote ne
     clique jamais ce bouton. */
  const VENTE = Object.assign({}, SKIN.ferraille, { vente: { [ICI]: { 202: 30, 206: 5, 203: 400 } } });
  const pageVente = o => page(Object.assign({ skin: { ferraille: VENTE } }, o));

  t('ENH-604 : un bouton quand le panneau conseille une vente, avec le total', () => {
    // Croiseur : 5 conseillés mais 1 seul tient (deutérium) ; Grand transporteur : 280 au plus
    assert.equal(pageVente().boutonFerraille().txt, 'Remplir le conseil (311)');
    assert.equal(page({ skin: { ferraille: Object.assign({}, SKIN.ferraille, { vente: {} }) } }).boutonFerraille(), null, 'sans conseil, pas de bouton');
  });

  t('ENH-604 : rien n\'est écrit avant le clic du joueur', () => {
    assert.deepEqual(pageVente().champsFerraille(), {});
  });

  t('ENH-604 : le clic pose valeur et data-quantity, bornées par le stock et la place', () => {
    const r = pageVente();
    r.boutonFerraille().clique();
    const c = r.champsFerraille();
    assert.deepEqual(Object.keys(c).sort(), ['202', '203', '206'], 'seuls les types conseillés');
    assert.equal(c[202].valeur, '30'); assert.equal(c[202].quantite, '30');
    assert.equal(c[203].quantite, '280', 'pas plus que la place libre en cristal');
    assert.equal(c[206].quantite, '1', 'pas plus que la place libre en deutérium');
  });

  t('ENH-604 : un seul focusout, sur le dernier champ, pour que le jeu chiffre son offre', () => {
    const r = pageVente();
    r.boutonFerraille().clique();
    const recus = Object.values(r.champsFerraille()).flatMap(x => x.recus);
    assert.deepEqual(recus, ['focusout']);
    assert.deepEqual(r.champsFerraille()[206].recus, ['focusout'], 'le dernier rempli, dans l\'ordre de l\'encart');
  });

  t('ENH-604 : le conseil ne dépasse pas le stock, un champ désactivé est sauté', () => {
    const r = page({ skin: { ferraille: Object.assign({}, SKIN.ferraille, { vente: { [ICI]: { 202: 99 } } }) },
      ferrailleur: { ships: { 202: 40, 204: 0 }, caps: [1590000, 1590000, 140000] } });
    r.boutonFerraille().clique();
    assert.equal(r.champsFerraille()[202].quantite, '40');
  });

  t('ENH-604 : rien sur l\'onglet Défense quand le conseil ne porte que sur des vaisseaux', () => {
    const r = pageVente();
    r.ongletFerraille(true);
    assert.equal(r.boutonFerraille(), null);
  });
};
