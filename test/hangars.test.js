/* ISS-135 : la carte et le plan visent le même délai avant le plafond, et
   « Stockage plein » ne dit « arrêtée » qu'à 100 %. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'constats', 'pickBuildings', 'production', 'storageCap', 'stockNow', 'cibleMines', 'mineEnRetard',
    'solutionsSurplus', 'besoinPalier', 'placePalier', 'buildTime'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].b.solar = 30;
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  /** Trois débordements de métal fermés sur la mère dans les sept derniers jours. */
  const RECURRENT = Array.from({ length: 3 }, (_, i) => ({ pid: 'mere', k: 0, d: SOIR - (i + 1) * 864e5, f: SOIR - (i + 1) * 864e5 + 36e5 }));
  const soon = (g, pid, k) => g.constats().find(x => x.regle === 'RES_STORAGE_SOON' && x.pid === pid && x.valeur === k);
  const full = (g, pid, k) => g.constats().find(x => x.regle === 'RES_STORAGE_FULL' && x.pid === pid && x.valeur === k);

  t('ISS-135 : changer « heures » déplace à la fois la carte et le chantier de hangar du plan', () => {
    const g0 = charge(s => { s.planets[0].b.smetal = 2; });
    const p0 = g0.S.planets[0], pr = g0.production(p0), cap = pr.cap[0];
    assert.ok(g0.buildTime('smetal', 3, p0) < 6 * 3600, 'préalable : le hangar sort en moins de six heures');
    const stock = cap - pr.m * 10;   // plein dans dix heures
    const avec = heures => charge(s => {
      s.planets[0].b.smetal = 2;
      Object.assign(s.planets[0].stock, { m: stock, c: 0, d: 0 });
      s.__win = { __surplusLog: RECURRENT };
      if (heures) s.settings.regles = { RES_STORAGE_SOON: { p: { heures } } };
    });
    const plan = g => { const p = g.S.planets[0]; return g.pickBuildings(Object.assign({}, p, { st: g.stockNow(p) }), { T: SOIR, iv: 1.5, goals: [] }).some(x => x.k === 'smetal'); };
    const g8 = avec(null), g12 = avec(12);
    assert.ok(!soon(g8, 'mere', 0), 'à 8 h, pas de carte pour un plafond dans dix heures');
    assert.ok(!plan(g8), 'ni de hangar dans le plan');
    assert.ok(soon(g12, 'mere', 0), 'à 12 h, la carte sort');
    assert.ok(plan(g12), 'et le plan pousse le hangar');
  });

  t('ISS-135 : à 99 % la carte ne dit pas que la production est arrêtée ; à 100 %, elle le dit', () => {
    const cap = charge().production(charge().S.planets[0]).cap[0];
    const a99 = charge(s => { Object.assign(s.planets[0].stock, { m: cap * 0.99 }); });
    const a100 = charge(s => { Object.assign(s.planets[0].stock, { m: cap }); });
    const x99 = full(a99, 'mere', 0), x100 = full(a100, 'mere', 0);
    assert.ok(x99 && x100, 'la règle critique sort dès 98 %');
    assert.doesNotMatch(x99.why, /arrêtée/, x99.why);
    assert.match(x99.why, /plafond/, x99.why);
    assert.match(x100.why, /est arrêtée/, x100.why);
  });

  t('ISS-135 : la tolérance métal-cristal joue des deux côtés', () => {
    const g = charge(s => { s.profil = { style: 'mineur', classe: '', activite: 'regulier', focus: [], set: true }; }), p = g.S.planets[0], r = g.cibleMines(p);
    assert.ok(r, 'préalable : une cible existe');
    const ecart = d => { p.b.metal = p.b.crystal + r.cible + d; return (g.mineEnRetard(p) || {}).k || null; };
    assert.equal(ecart(-1), null, 'un niveau sous la cible ne pousse pas le métal');
    assert.equal(ecart(-2), 'metal');
    assert.equal(ecart(1), null);
    assert.equal(ecart(2), 'crystal');
  });

  t('ISS-135 : « bientôt plein » répond au chantier de dépense, comme « plein »', () => {
    const g0 = charge(); const p0 = g0.S.planets[0], pr = g0.production(p0);
    const g = charge(s => { Object.assign(s.planets[0].stock, { m: pr.cap[0] - pr.m * 4, c: 400000, d: 200000 }); });
    const p = g.S.planets[0], sol = g.solutionsSurplus(p, 0, null)[0];
    assert.ok(sol && sol.type === 'depense', 'préalable : la solution est une dépense, ' + JSON.stringify(sol && sol.type));
    const x = soon(g, 'mere', 0);
    assert.ok(x, 'la carte sort');
    assert.deepEqual(x.repond, { kinds: ['b'] });
  });

  t('ISS-135 : un convoi de palier ne déclenche pas « bientôt plein » sur sa propre livraison', () => {
    const g0 = charge(); const colo = g0.S.planets[1], pr = g0.production(colo), cap = pr.cap;
    const libre = [cap[0] * 0.5, 0, 0], heures = 1;
    const { besoin } = g0.besoinPalier([cap[0] * 3, 0, 0], libre, [0, 0, 0], [pr.m, pr.c, pr.d], heures, g0.placePalier(cap));
    assert.ok(besoin[0] > 0, 'préalable : le palier est raboté au hangar');
    const g = charge(s => {
      Object.assign(s.planets[1].stock, { m: libre[0], c: 0, d: 0 });
      s.moves = [{ mission: 3, origin: s.planets[0].coords, dest: s.planets[1].coords, arrival: SOIR / 1000 + heures * 3600, cargo: besoin, ships: { lc: 10 } }];
    });
    const x = soon(g, 'colo', 0);
    assert.ok(!x || !/Convoi/.test(x.vars.cause), 'le convoi conseillé ne sonne pas : ' + (x && x.why));
  });
};
