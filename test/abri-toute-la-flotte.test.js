/* ENH-617 : la mise à l'abri de nuit emporte toute la flotte de la planète,
   et un vaisseau lent (recycleur) étire l'aller jusqu'au réveil. Le vécu :
   un raid a détruit les vaisseaux restés au sol, et la cargaison se posait
   vers 2 h faute de vol assez long entre des planètes voisines. Lancé par
   test/run.js. */
module.exports = ({ t, assert, app, SOIR, REVEIL }) => {
  /* Vitesse de flotte 4 et une colonie à 18 systèmes : en grands
     transporteurs, l'aller à 10 % dure moins de 4 h ; avec un recycleur,
     plus de 9 h, donc après le réveil de 7 h. */
  const decor = (ships, autres) => s => {
    s.settings.fleet = 4;
    s.planets[1].coords = '1:160:6';
    s.planets[0].ships = ships;
    s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
    if (autres) s.planets.push(Object.assign({}, s.planets[1], { id: 'trois', name: 'Troisième', coords: '1:150:6', ships: autres, stock: { m: 0, c: 0, d: 0, at: SOIR } }));
  };

  t('ENH-617 : toute la flotte qui vole décolle, pas seulement la soute utile', () => {
    const g = app(decor({ lc: 300, sc: 60, bc: 5, rec: 1, pr: 20 }));
    const fs = g.fleetsavePlan(SOIR);
    assert.ok(fs, 'un plan est proposé');
    for (const [k, n] of Object.entries({ lc: 300, sc: 60, bc: 5, rec: 1 }))
      assert.equal(fs.ships[k], n, k + ' reste au sol : ' + JSON.stringify(fs.ships));
  });

  t('ENH-617 : avec un recycleur, la cargaison reste en l\'air jusqu\'au réveil', () => {
    const sans = app(decor({ lc: 300 })).fleetsavePlan(SOIR);
    assert.ok(sans.court && sans.arrive < REVEIL, 'le décor : sans recycleur, tout se pose avant le réveil');
    const avec = app(decor({ lc: 300, rec: 1 })).fleetsavePlan(SOIR);
    assert.ok(!avec.court && avec.arrive > REVEIL, 'arrivée ' + new Date(avec.arrive) + ' avant le réveil');
  });

  t('ENH-617 : un recycleur en trop ailleurs, la carte « Ramène 1 Recycleur » sort', () => {
    const g = app(decor({ lc: 300 }, { rec: 3 }));
    const m = g.dailyMissions().find(x => x.id === 'ralentisseur:mere');
    assert.ok(m, 'pas de carte : ' + g.dailyMissions().map(x => x.id).join(', '));
    assert.deepEqual(m.ships, { rec: 1 });
    assert.equal(m.mission, 4, 'Stationner : il doit rester là-bas');
    assert.equal(m.dest, '1:142:8');
    assert.match(m.what, /1 recycleur/);
  });

  t('ENH-617 : un seul recycleur ne se prête pas, il garde la nuit de sa planète', () => {
    const g = app(decor({ lc: 300 }, { rec: 1, lc: 50 }));
    assert.ok(!g.dailyMissions().some(x => x.id === 'ralentisseur:mere'), 'le seul recycleur de la Troisième part');
  });

  t('ENH-617 : sans ralentisseur nulle part, la carte de nuit dit d\'en construire un', () => {
    const g = app(decor({ lc: 300 }));
    const n = g.dailyMissions().find(x => x.id === 'night');
    assert.match(n.how.join(' '), /Construis 1 Recycleur/, n.how.join(' '));
  });
};
