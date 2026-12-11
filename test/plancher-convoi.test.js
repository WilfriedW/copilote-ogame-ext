/* ENH-341 : un seul plancher pour tous les transports entre planètes, celui
   du rapatriement (minimum de convoi, part de carburant). Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, SOIR }) => {
  const W = ['simulateDay', 'S', 'convoiVaut', 'prioHtml', 'transfertVersBesoin'];
  /* Le décor du palier ENH-70 : la colonie vise Robots 10, la mère a tout,
     soit environ 1,1 M éq. métal à livrer. */
  const palier = (reglages, robot) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const A = s.planets[1], Bm = s.planets[0];
    Object.assign(A.b, { robot: 6, metal: 10, crystal: 8, deut: 6, solar: 10, smetal: 8, scrystal: 8, sdeut: 8, shipyard: 0 });
    Object.assign(Bm.b, { smetal: 8, scrystal: 8, sdeut: 8 });
    A.stock = { m: 9000, c: 4000, d: 500, at: JOUR };
    Bm.stock = { m: 600000, c: 250000, d: 400000, at: JOUR };
    Bm.ships = { lc: 60, sc: 4 };
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
    if (robot) A.b.robot = robot;
    Object.assign(s.settings, reglages || {});
    return loadApp(s, JOUR, W);
  };
  const versColonie = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6');

  t('ENH-341 : un convoi vaut le vol au minimum de convoi et sous la part de carburant', () => {
    const g = palier({ convoiMin: 1e6, convoiCarburant: .05 });
    assert.ok(g.convoiVaut([1e6, 0, 0], 100), 'au minimum, carburant faible');
    assert.ok(!g.convoiVaut([999999, 0, 0], 0), 'sous le minimum');
    assert.ok(g.convoiVaut([0, 7e5, 0], 0), '700 k cristal valent 1,05 M au ratio 3:2:1');
    assert.ok(!g.convoiVaut([2e6, 0, 0], 100001), 'carburant au-dessus de 5 %');
  });

  t('ENH-341 : un convoi de palier sous le minimum ne part pas, la priorité dit pourquoi', () => {
    // livré niveau par niveau (2026-12-11) : Robots 9 → 10 vaut un convoi, Robots 7 non
    const dix = r => palier(r, 9);
    assert.equal(versColonie(dix()).length, 1, 'au minimum par défaut (500 k), le palier part');
    const g = dix({ convoiMin: 2e6 });
    assert.equal(versColonie(g).length, 0, 'sous 2 M, plus de convoi');
    assert.match(g.prioHtml(), /minimum de convoi/, 'la ligne de la priorité le dit');
  });

  /** La mère déborde de cristal ; la colonie attend une mine qui en manque. */
  const surplus = reglages => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].stock.c = 2e6; s.planets[0].ships = { lc: 200, sc: 0, pr: 4 };
    Object.assign(s.planets[1].b, { scrystal: 5 });
    Object.assign(s.settings, reglages || {});
    return loadApp(s, SOIR, W);
  };
  const attente = besoin => ({ sessions: [{ T: SOIR, acts: [], waits: [{ kind: 'b', what: 'Mine de cristal 4', cost: [0, besoin, 0], p: 1, miss: [0, besoin, 0] }], goals: [] }], constats: [] });

  t('ENH-341 : Ressources en trop ne propose plus un transfert sous le minimum de convoi', () => {
    const tr = (r, b) => { const g = surplus(r); return g.transfertVersBesoin(g.S.planets[0], 1, attente(b)); };
    assert.equal(tr({}, 1e5), null, '100 k cristal = 150 k éq. métal, sous 500 k');
    assert.ok(tr({ convoiMin: 1e5 }, 1e5), 'le même transfert passe quand le joueur baisse son minimum');
  });

  /** Le décor ISS-166 : la colonie, file vide, attend un chantier que la mère peut payer. */
  const fileVide = reglages => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[0].stock = { m: 300000, c: 200000, d: 50000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 50 });
    Object.assign(s.settings, reglages || {});
    return loadApp(s, SOIR, W);
  };
  const remplir = g => g.simulateDay().sessions[0].acts.filter(a => a.titre === 'Remplir la file · Transporter');

  t('ENH-341 : remplir une file vide suit aussi le minimum de convoi', () => {
    assert.equal(remplir(fileVide({ convoiMin: 0, convoiCarburant: 1 })).length, 1, 'sans plancher, le convoi part');
    assert.equal(remplir(fileVide()).length, 0, 'sous le minimum par défaut (500 k), plus de convoi');
  });
};
