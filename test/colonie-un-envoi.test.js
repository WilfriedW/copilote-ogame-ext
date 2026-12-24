/* ENH-724 : le kit de démarrage part avec le vaisseau de colonisation, dans
   un seul vol en mission Coloniser. Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu, JOUR, SOIR }) => {
  const RICHE = { m: 9e6, c: 9e6, d: 9e6 };
  const colo = ({ ships, stock, kit = 'std', tr = 'lc' }, now = JOUR) => app(s => {
    s.host = 's1-fr.ogame.gameforge.com';
    s.tech.astro = 8; s.tech.computer = 10;
    s.colo = Object.assign({}, s.colo, { kit, tr, target: '1:142:9', built: true });
    s.planets[0].gid = '33601';
    s.planets[0].ships = Object.assign({ col: 1 }, ships);
    s.planets[0].stock = Object.assign({}, s.planets[0].stock, stock || RICHE, { at: now });
  }, now);
  const carte = g => g.simulateDay().sessions.flatMap(x => x.acts).find(x => x.kind === 'fleet' && x.mission === 7);
  const somme = r => r[0] + r[1] + r[2];
  const soute = (g, a) => Object.entries(a.ships).reduce((x, [k, n]) => x + n * g.shipStats(k).cargoEff, 0);

  t('ENH-724 : la carte envoie le vaisseau, les transporteurs et le kit entier', () => {
    const g = colo({ ships: { lc: 400 } }), a = carte(g), F = g.coloFleet();
    assert.ok(a, 'la carte existe');
    assert.deepEqual(a.res, F.kitCost);
    assert.equal(a.ships.col, 1);
    assert.equal(a.ships.lc, F.n, 'juste ce qu\'il faut, pas toute la flotte');
    const fuel = g.flight(g.S.planets[0].coords, '1:142:9', a.ships, 100).fuel;
    assert.ok(soute(g, a) - fuel >= somme(a.res), 'le plein et le kit tiennent');
    assert.ok(soute(g, a) - g.shipStats('lc').cargoEff - fuel < somme(a.res), 'un de moins ne suffirait pas');
  });

  t('ENH-724 : le lien prépare tout, en mission Coloniser', () => {
    const g = colo({ ships: { lc: 400 } }), a = carte(g), u = g.actGo(a);
    for (const p of ['mission=7', 'am208=1', 'am203=' + a.ships.lc, 'cpcharge=' + a.res.join('-')])
      assert.ok(new RegExp('[?&]' + p + '(&|$)').test(u), p + ' : ' + u);
  });

  t('ENH-724 : le type choisi part d\'abord, l\'autre complète', () => {
    const a = carte(colo({ ships: { lc: 5, sc: 900 }, tr: 'lc' }));
    assert.equal(a.ships.lc, 5);
    assert.ok(a.ships.sc > 0 && a.ships.sc < 900, JSON.stringify(a.ships));
    assert.ok(!carte(colo({ ships: { lc: 400, sc: 900 }, tr: 'sc' })).ships.lc, 'assez de petits : aucun grand');
  });

  t('ENH-724 : soute trop courte, la charge tient dans la flotte et la carte dit le manque', () => {
    const g = colo({ ships: { lc: 5 } }), a = carte(g), kit = g.coloFleet().kitCost;
    const fuel = g.flight(g.S.planets[0].coords, '1:142:9', a.ships, 100).fuel;
    assert.equal(a.ships.lc, 5);
    assert.ok(somme(a.res) > 0 && somme(a.res) <= soute(g, a) - fuel, JSON.stringify(a.res));
    a.res.forEach((x, j) => assert.ok(x > 0 && x < kit[j], 'une part de chaque ressource'));
    assert.ok(/part en partie, faute de transporteurs à quai : il restera .*métal/.test(a.why), a.why);
  });

  t('ENH-724 : stock trop court, le kit ne vide pas la planète et la carte dit le manque', () => {
    const a = carte(colo({ ships: { lc: 400 }, stock: { m: 9e6, c: 9e6, d: 100000 } }));
    assert.deepEqual(a.ships, { col: 1 }, 'le vaisseau peut toujours partir seul');
    assert.ok(!a.res, JSON.stringify(a.res));
    assert.ok(/n'est pas chargé : il manque [^,]*deutérium en stock/.test(a.why), a.why);
  });

  t('ENH-724 : le plein du vol compte avant le deutérium du kit', () => {
    const g = colo({ ships: { lc: 400 } }), kit = g.coloFleet().kitCost, fuel = g.coloFleet().fuel;
    const envoi = d => g.coloEnvoi(g.S.planets[0].coords, '1:142:9', { lc: 400 }, [9e6, 9e6, d]);
    assert.ok(fuel > 1);
    assert.deepEqual(envoi(kit[2] + fuel).res, kit, 'kit et plein payés : il part');
    assert.deepEqual(envoi(kit[2] + fuel - 1).res, [0, 0, 0], 'une unité de moins : il attend');
  });

  t('ENH-724 : sans kit, le vaisseau part seul et sans charge', () => {
    const a = carte(colo({ ships: { lc: 400 }, kit: 'none' }));
    assert.deepEqual(a.ships, { col: 1 });
    assert.ok(!a.res, JSON.stringify(a.res));
  });

  t('ENH-724 : ce qui part ne sert plus aux autres cartes de la session', () => {
    const g = colo({ ships: { lc: 60 } }), s = g.simulateDay().sessions.find(x => x.acts.some(a => a.mission === 7));
    const partis = s.acts.filter(a => a.p === 0 && a.ships && a.mission).reduce((n, a) => n + (a.ships.lc || 0), 0);
    assert.ok(partis <= 60, partis + ' grands transporteurs pour 60 à quai');
  });

  t('ENH-724 : la mise à l\'abri du soir ne reprend pas les transporteurs du kit', () => {
    const g = colo({ ships: { lc: 100 } }, SOIR), plan = g.simulateDay(), a = plan.sessions[0].acts.find(x => x.mission === 7);
    assert.ok(a && a.ships.lc > 0, 'la colonisation est proposée ce soir');
    const nuit = g.dailyMissions(plan).filter(m => m.p === 0 && m.ships && !m.info);
    const pris = nuit.reduce((n, m) => Math.max(n, m.ships.lc || 0), 0);
    assert.ok(pris > 0, 'une mise à l\'abri part aussi : ' + JSON.stringify(nuit.map(m => m.id)));
    assert.ok(pris + a.ships.lc <= 100, `${pris} + ${a.ships.lc} pour 100 à quai`);
  });

  t('ENH-724 : Outils › Colonie annonce un seul vol', () => {
    const g = colo({ ships: { lc: 400 } }); g.REFRESH.colony();
    const h = lu(g.html().coFleet), F = g.coloFleet();
    assert.ok(new RegExp(`Vaisseau de colonisation et ${F.n} grands transporteurs`).test(h), h);
    assert.ok(/un seul envoi en mission Coloniser/.test(h) && !/dès que la colonie existe/.test(h), h);
  });
};
