/* ENH-575 : l'écran du relevé en grille. Une ligne par planète, une colonne
   par page, une case de même taille par cellule : la rangée de pastilles de
   largeur inégale débordait du panneau (Wilfried, 2026-12-13). Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const charge = () => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); });
    return loadApp(s, SOIR, ['S', 'releveGrille'], null, true);
  };
  const ETAPES = [
    { gid: '101', page: 'empire', global: true },
    { gid: '101', page: 'movement', global: true },
    { gid: '101', page: 'overview' }, { gid: '102', page: 'overview' },
    { gid: '101', page: 'lfbuildings' },
    { gid: '101', page: 'lfbuildings', tuile: '11101' },
    { gid: '102', page: 'resourcesettings' }
  ];

  t('relevé en grille : une colonne par page de planète, dans l’ordre du relevé', () => {
    const g = charge();
    const r = g.releveGrille(ETAPES, [], 0);
    assert.deepEqual(r.colonnes, ['overview', 'lfbuildings', 'resourcesettings']);
    assert.deepEqual(r.globales.map(c => c.page), ['empire', 'movement']);
  });

  t('relevé en grille : chaque planète a une case par colonne, « sans objet » où elle n’a rien à lire', () => {
    const g = charge();
    const r = g.releveGrille(ETAPES, [], 0);
    assert.equal(r.lignes.length, 2);
    r.lignes.forEach(l => assert.equal(l.cases.length, r.colonnes.length, 'une case par colonne'));
    assert.deepEqual(r.lignes[1].cases.map(c => c.etat), ['attente', 'so', 'attente']);
    assert.deepEqual(r.lignes[0].cases.map(c => c.etat), ['attente', 'attente', 'so']);
  });

  t('relevé en grille : deux arrêts d’une même page font une seule case, la moins avancée l’emporte', () => {
    const g = charge();
    // le premier arrêt de formes de vie est lu, le second est en cours
    const r = g.releveGrille(ETAPES, [{}, {}, {}, {}, { ms: 300 }], 5);
    const lf = r.lignes[0].cases[1];
    assert.equal(lf.etat, 'encours');
    assert.equal(g.releveGrille(ETAPES, [{}, {}, {}, {}, { ms: 300 }, { muet: true, ms: 9000 }], 6).lignes[0].cases[1].etat, 'muet',
      'une page muette se voit même si l’autre arrêt a été lu');
    assert.equal(g.releveGrille(ETAPES, [], 7).lignes[0].cases[1].etat, 'lu');
  });
};
