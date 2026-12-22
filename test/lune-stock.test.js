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
    s.settings.regles = { LUNE_QUAI: { on: true } }; // ENH-680 : en option, ces vérifications la gardent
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

/* La lune livre les cibles (demande de Wilfried, 2026-12-21) : « 40 M sur ma
   lune ; sur HQ je dois en déposer 6, sur M 79 8, 15 ». Redescendre le
   stock sur la planète de la lune, dont la flotte est garée sur la lune,
   l'éloignait des cibles. La lune devient une source des convois de palier. */
module.exports.convois = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  /** La colonie vise Robots 9 ; la mère n'a rien à donner, sa lune a tout. */
  const scene = (o = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    m.stock = { m: 1000, c: 1000, d: 1000, at: JOUR };
    m.ships = { lc: 0 };
    m.lune = { gid: '9001', nom: 'Lune', b: {}, bLu: true, ships: o.luneShips || { lc: 2000 }, shipsAt: JOUR,
      stock: { m: 40e6, c: 2e6, d: o.deut != null ? o.deut : 50000, at: JOUR } };
    c.stock = { m: 1000, c: 1000, d: 0, at: JOUR };
    Object.assign(c.b, { robot: 8, smetal: 9, scrystal: 9, sdeut: 7 });
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }];
    s.host = 's284-fr.ogame.gameforge.com';
    s.settings.convoiMin = 10000;
    s.settings.regles = { LUNE_QUAI: { on: true } }; // ENH-680 : en option, ces vérifications la gardent
    s.day.nightStart = 4; s.day.nightEnd = 5;
    const g = loadApp(s, JOUR, ['simulateDay', 'S', 'fleetUrl', 'missionsLuneStock', 'actKey']);
    return { g, plan: g.simulateDay() };
  };
  const depuisLune = plan => plan.sessions[0].acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6' && a.livrePrio && a.depuisLune);

  t('Lune : la lune livre la cible d\'une autre planète', () => {
    const { g, plan } = scene();
    const a = depuisLune(plan)[0];
    assert.ok(a, 'un convoi part de la lune : ' + plan.sessions[0].acts.map(x => x.what).join(' ; '));
    assert.equal(a.gid, '9001');
    assert.equal(a.mission, 3);
    assert.ok(a.res[0] > 0, 'du métal : ' + JSON.stringify(a.res));
    assert.equal(a.res[2], 0, 'le deut de la lune reste pour ses expéditions');
    assert.match(g.fleetUrl(a), /[?&]cp=9001&/);
    assert.match(a.titre, /depuis la lune/);
    assert.notEqual(g.actKey(a), g.actKey(Object.assign({}, a, { actId: undefined })), '« Non » sur la lune ne refuse pas la planète');
  });

  t('Lune : quand elle livre des cibles, pas de carte pour redescendre son stock', () => {
    const { g, plan } = scene();
    assert.ok(depuisLune(plan).length, 'convoi depuis la lune');
    assert.equal(g.missionsLuneStock(JOUR, plan).filter(m => m.id === 'lune-stock:mere').length, 0);
    assert.equal(g.missionsLuneStock(JOUR).filter(m => m.id === 'lune-stock:mere').length, 1, 'sans plan, la carte reste');
  });

  t('Lune : sans transporteur ni deut pour le vol, la lune ne livre pas', () => {
    assert.equal(depuisLune(scene({ luneShips: { rp: 3 } }).plan).length, 0);
    assert.equal(depuisLune(scene({ deut: 0 }).plan).length, 0);
  });
};
