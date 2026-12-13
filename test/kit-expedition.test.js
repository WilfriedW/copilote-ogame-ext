/* ENH-562 : le kit d'expédition n'est gardé que là où une expédition part.
   Wilfried, le 2026-12-13 : Nanites 4 visée sur trois colonies, HQ 88 4 à
   10,6 M de métal et 424 GT, et aucun convoi. Avec le boosteur, le kit prenait
   tous les transporteurs de CHAQUE planète, pour trois expéditions possibles.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  /** Une seule expédition possible (Astrophysique 3). La troisième planète a
      la plus grosse flotte : c'est elle qui part. La mère a les ressources et
      ses grands transporteurs ; la colonie vise Robots 9. */
  const scene = (troiShips) => {
    const s = fixtureState();
    s.planets.push({ id: 'troi', name: 'Troisième', coords: '1:142:10', tmax: 30,
      b: Object.assign({}, s.planets[1].b, { smetal: 5, scrystal: 5, sdeut: 5 }),
      sats: 0, ships: troiShips, shipsAt: 0, stock: { m: 1000, c: 1000, d: 2e6, at: JOUR } });
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    m.stock = { m: 5e6, c: 5e6, d: 2e6, at: JOUR };
    m.ships = { lc: 400, sc: 0, pr: 1, pf: 1 };
    Object.assign(c.b, { robot: 8, smetal: 9, scrystal: 9, sdeut: 7 });
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }];
    Object.assign(s.settings, { convoiMin: 10000, expoRes: 0, expoFret: 1e5, top1: 5e8, expoBoostOn: true, expoBoost: 40, expoBoostFin: '2026-12-31' });
    s.day.nightStart = 4; s.day.nightEnd = 5;
    const g = loadApp(s, JOUR, ['simulateDay', 'S', 'flotteLibre', 'kitsReserves', 'transporteursHtml', 'expoEtat', 'expoReglagesHtml']);
    return { g, s0: g.simulateDay().sessions[0] };
  };
  const convois = se => se.acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6' && a.livrePrio);

  t('Kit d\'expédition : la planète qui ne part pas en expédition livre la cible', () => {
    const { s0 } = scene({ lc: 2000, pr: 1, pf: 1 });
    const c = convois(s0);
    assert.ok(c.some(a => a.p === 0), 'la mère livre la colonie : ' + s0.acts.map(a => a.q + ' ' + a.what).join(' ; '));
    assert.ok(s0.acts.some(a => a.kind === 'expo' && a.p === 2), 'la troisième part en expédition : ' + s0.acts.map(a => a.what).join(' ; '));
  });

  t('Kit d\'expédition : la planète qui part en expédition garde son kit', () => {
    // Sans autre flotte, la mère est le seul départ : son kit n'est pas prêté.
    const { g, s0 } = scene({});
    const kit = g.kitsReserves(JOUR).get('mere');
    assert.ok(kit && kit.lc === 400, 'la mère est le prochain départ, tous ses GT au kit : ' + JSON.stringify(kit));
    assert.equal(g.flotteLibre(g.S.planets[0], kit).lc, 0);
    assert.equal(convois(s0).filter(a => a.p === 0).length, 0, 'aucun convoi de palier ne prend le kit : ' + s0.acts.map(a => a.what).join(' ; '));
  });

  t('Kit d\'expédition : Ressources en trop ne garde le kit que sur le prochain départ', () => {
    const { g } = scene({ lc: 2000, pr: 1, pf: 1 });
    const kits = g.kitsReserves(JOUR);
    assert.ok(kits.get('troi') && !kits.get('mere'), JSON.stringify([...kits.keys()]));
    assert.equal(g.flotteLibre(g.S.planets[0], kits.get('mere') || null).lc, 400);
  });

  t('Kit d\'expédition : le bloc Expéditions dit le prochain départ, le kit et ce qui reste aux convois', () => {
    const { g } = scene({ lc: 2000, pr: 1, pf: 1 });
    assert.match(g.expoReglagesHtml(), /Transporteurs : expéditions et convois.*id="expoTransp"/s, 'le volet sous les réglages d\'expédition');
    const volet = g.transporteursHtml(JOUR, g.expoEtat(JOUR));
    assert.match(volet, /Prochain départ : <span[^>]*>Troisième/);
    const ligne = nom => (volet.split('<tr>').slice(1).find(r => r.includes(nom)) || '');
    assert.match(ligne('Troisième'), /1er départ/, ligne('Troisième'));
    assert.match(ligne('Troisième'), /éclaireur à bord/, 'pourquoi elle part');
    assert.match(ligne('Planète mère'), /derrière : /, ligne('Planète mère'));
    assert.match(ligne('Planète mère'), /400 GT, 0 PT<\/b>/, 'ses GT servent les convois : ' + ligne('Planète mère'));
  });
};
