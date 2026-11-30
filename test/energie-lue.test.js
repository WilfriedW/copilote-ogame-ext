/* ISS-144 : l'énergie que le jeu affiche décide du plan, pas seulement de la
   carte d'alerte. La journée simulée copiait les planètes sans leur écart
   d'énergie (`eAdj`) : la consommation des formes de vie disparaissait, le
   bilan calculé redevenait positif et le plan proposait une mine sur une
   planète que le jeu montre à -119. */
module.exports = ({ t, assert, app, SOIR }) => {
  /* Assez de centrales pour que la formule seule voie un bilan positif : seul
     le relevé du jeu dit que l'énergie est négative. */
  const ERABLIS = s => {
    s.host = 's1-fr.ogame.gameforge.com';
    const p = s.planets[0]; p.gid = '101';
    Object.assign(p.b, { metal: 29, crystal: 25, deut: 23, solar: 28, fusion: 0,
      smetal: 12, scrystal: 11, sdeut: 10, robot: 10, nanite: 3, shipyard: 8, lab: 10 });
    p.sats = 300; p.stock = { m: 9e6, c: 3e6, d: 1e6, at: SOIR };
  };
  const relu = g => {
    const p = g.S.planets[0];
    g.applyGame({ meta: { host: 's1-fr.ogame.gameforge.com' }, timers: [], moves: [],
      planets: { '101': { name: p.name, coords: p.coords, b: { deut: 24 }, energy: -119 } } });
    return g;
  };
  const batis = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'b' && a.p === 0);

  t('énergie lue négative : le plan propose la centrale, pas une mine', () => {
    const g = relu(app(ERABLIS));
    assert.ok(g.production(g.S.planets[0]).eBal < 0, 'le bilan lu est négatif');
    const b = batis(g);
    assert.ok(b.length, 'un bâtiment est proposé sur la planète');
    assert.match(b[0].what, /^Centrale électrique solaire /, 'la centrale vient en tête');
    assert.ok(!b.some(a => /^(Mine de métal|Mine de cristal|Synthétiseur de deutérium) /.test(a.what)),
      'aucune mine tant que l\'énergie est négative : ' + b.map(a => a.what).join(', '));
  });

  t('énergie lue positive : la mine revient', () => {
    /* ENH-245 : des satellites refusés ne justifient plus une mine. Ce test
       porte sur l'énergie lue, pas sur eux : ils sont autorisés (décor adapté
       avec l'accord de Wilfried, 2026-11-30). */
    const g = app(s => { ERABLIS(s); s.settings.sats = true; });
    const p = g.S.planets[0];
    g.applyGame({ meta: { host: 's1-fr.ogame.gameforge.com' }, timers: [], moves: [],
      planets: { '101': { name: p.name, coords: p.coords, b: { deut: 24 }, energy: 2500 } } });
    assert.ok(batis(g).some(a => /^(Mine de métal|Mine de cristal|Synthétiseur de deutérium) /.test(a.what)));
  });
};
