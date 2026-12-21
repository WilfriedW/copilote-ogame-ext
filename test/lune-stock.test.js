/* Le stock d'une lune rentre sur sa planète (demande de Wilfried, 2026-12-21) :
   20 M de métal dormaient sur une lune, butin d'expéditions revenues sur
   elle, et aucune carte ne le déplaçait. Une lune ne produit rien et ne
   construit presque rien : ce qui s'y pose ne sert qu'une fois redescendu.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 21, 14, 0, 0).getTime(), H = 3600e3;
  const W = ['S', 'missionsLuneStock', 'stockARapatrier', 'dailyMissions', 'fleetUrl', 'missionDone'];
  const charge = (o = {}) => {
    const s = fixtureState();
    s.me = 'moi'; s.host = 's284-fr.ogame.gameforge.com';
    const p = s.planets[0];
    p.ships = Object.assign({ lc: 200 }, o.ships || {}); p.shipsAt = MIDI - H;
    p.lune = { gid: '9001', nom: 'Lune', b: {}, bLu: true,
      ships: o.luneShips || { lc: 1000 }, shipsAt: MIDI - H,
      stock: Object.assign({ m: 20543500, c: 120000, d: 10892, at: MIDI - H }, o.stock || {}) };
    if (o.moves) s.moves = o.moves;
    s.planets.forEach(q => { q.stock.at = MIDI; });
    return loadApp(s, MIDI, W);
  };
  const carte = g => g.missionsLuneStock(MIDI).find(m => /^lune-stock:mere$/.test(m.id));

  t('Lune : son stock rentre sur sa planète, Transporter depuis la lune', () => {
    const g = charge();
    const c = carte(g);
    assert.ok(c, 'carte de rapatriement');
    assert.equal(c.mission, 3, 'Transporter : la flotte revient se poser sur la lune');
    assert.equal(c.gid, '9001', 'part de la lune');
    assert.equal(c.destLune, false, 'vers la planète');
    assert.equal(c.dest, g.S.planets[0].coords);
    assert.equal(c.luneDe, 'mere', 'section Lunes de Maintenant');
    assert.deepEqual(c.res, [20543500, 120000, 0], 'métal et cristal, le deut reste pour les expéditions');
    assert.ok(c.ships.lc > 0 && c.ships.lc <= 1000, JSON.stringify(c.ships));
    const url = g.fleetUrl(c);
    assert.match(url, /[?&]cp=9001(&|$)/);
    assert.match(url, /[?&]type=1(&|$)/);
    assert.match(url, /[?&]mission=3(&|$)/);
    assert.match(url, /[?&]cpcharge=20543500-120000-0(&|$)/);
  });

  t('Lune : juste assez de grands transporteurs pour le stock', () => {
    const g = charge();
    const c = carte(g);
    assert.ok(c.soute >= 20663500, 'la soute lève tout : ' + c.soute);
    const un = c.soute / c.ships.lc;
    assert.ok(c.soute - un < 20663500, 'pas un transporteur de trop');
  });

  t('Lune : soute trop petite, la carte charge ce qui tient et le dit', () => {
    const g = charge({ luneShips: { lc: 10 } });
    const c = carte(g);
    assert.ok(c, 'carte');
    assert.equal(c.ships.lc, 10);
    assert.ok(c.res[0] + c.res[1] <= c.soute, 'pas plus que la soute : ' + JSON.stringify(c.res));
    assert.match(c.how.join(' '), /restent sur/);
  });

  t('Lune : sans transporteur sur la lune, monter ceux de la planète', () => {
    const g = charge({ luneShips: { rp: 5 } });
    const c = carte(g);
    assert.ok(c, 'carte');
    assert.equal(c.mission, 4, 'Stationner vers la lune');
    assert.equal(c.destLune, true);
    assert.ok(!c.gid, 'part de la planète');
    assert.ok(c.ships.lc > 0 && c.ships.lc <= 200);
    assert.ok(!c.res, 'soutes vides');
  });

  t('Lune : un petit stock ne fait pas de carte', () => {
    const g = charge({ stock: { m: 100000, c: 50000 } });
    assert.equal(carte(g), undefined);
  });

  t('Lune : la carte vit dans Maintenant', () => {
    const g = charge();
    assert.ok(g.dailyMissions().some(m => m.id === 'lune-stock:mere'));
  });

  t('Lune : un garage planète → lune n\'éteint pas la carte, un départ de la lune si', () => {
    const coords = (fixtureState()).planets[0].coords;
    const vol = o => Object.assign({ camp: 'own', hostile: false, ret: false, mission: 4, origin: coords, dest: coords, arrival: (MIDI + 600e3) / 1000 }, o);
    const garage = charge({ moves: [vol({ destLune: true })] });
    assert.equal(garage.missionDone(carte(garage)), false, 'le garage n\'est pas le rapatriement');
    const parti = charge({ moves: [vol({ mission: 3, originLune: true })] });
    assert.equal(parti.missionDone(carte(parti)), true, 'le transport depuis la lune éteint la carte');
  });
};
