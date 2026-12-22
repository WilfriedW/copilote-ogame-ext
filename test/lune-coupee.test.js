/* ENH-680 : la lune de D 92 11 pillée quatre fois le 2026-12-21, flotte et
   butin d'expédition dessus, sans une défense. Par défaut le copilote ne fait
   plus rien passer par une lune, et une carte la vide vers sa planète. La
   règle LUNE_QUAI rend l'ancien comportement à qui l'allume. Lancé par
   test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 21, 14, 0, 0).getTime(), H = 3600e3;
  const SOIR = new Date(2026, 11, 21, 21, 30, 0).getTime();
  const W = ['S', 'dailyMissions', 'missionsQuai', 'missionsViderLune', 'missionsLuneStock', 'luneAbrite', 'quaiAGarer', 'expoPropose',
    'fleetsavePlan', 'simulateDay', 'fleetUrl', 'missionDone', 'regleSaine', 'shipStats'];
  const charge = (o = {}) => {
    const now = o.now || MIDI, s = fixtureState();
    s.me = 'moi'; s.host = 's284-fr.ogame.gameforge.com'; s.settings.fleet = 4;
    Object.assign(s.tech, { astro: 9, hyperdrive: 6, impulse: 6, combustion: 6 });
    if (o.allume) s.settings.regles = { LUNE_QUAI: { on: true } };
    const p = s.planets[0];
    p.ships = o.ships || { bs: 50, lc: 600, pr: 2, pf: 1 }; p.shipsAt = now - H;
    p.lune = Object.assign({ gid: '9001', nom: 'Lune', b: {}, bLu: true, ships: { lc: 2851, sc: 4153, pr: 3 }, shipsAt: now - H,
      stock: { m: 38e6, c: 40000, d: 11e6, at: now - H } }, o.lune || {});
    if (o.moves) s.moves = o.moves;
    if (o.prio) s.prio = o.prio;
    if (o.nuit) s.day.night = true;
    s.planets.forEach(q => { q.stock.at = now; q.stock.d = 5e6; });
    return loadApp(s, now, W, { at: { universe: now, players: now }, scores: {}, server: { systems: 499, donutSystem: 1 },
      players: { moi: ['Moi', '', ''], 500: ['Valerio', '', ''] }, planets: [['1:139:7', '500', '1', 'Base', 'Lune', 8000]] });
  };
  const vider = g => g.dailyMissions().find(m => m.id === 'vider-lune:mere');

  t('ENH-680 : par défaut, ni garage, ni expédition, ni nuit, ni convoi par la lune', () => {
    const g = charge();
    assert.equal(g.luneAbrite(), false);
    assert.equal(g.missionsQuai(undefined, MIDI).length, 0);
    assert.equal(g.quaiAGarer(g.S.planets[0], MIDI), null);
    const x = g.expoPropose(MIDI, 1)[0];
    assert.ok(x, 'une expédition');
    assert.equal(x.lune, false);
    assert.equal(x.vue, null, 'pas de « gare d\'abord sur la lune »');
    const n = charge({ now: SOIR }), fs = n.fleetsavePlan(SOIR);
    assert.ok(fs, 'mise à l\'abri');
    assert.equal(fs.lune, undefined);
    assert.match(n.dailyMissions().find(m => m.id === 'night').how[0], /Vide d'abord/);
    const ids = n.dailyMissions().map(m => m.id);
    assert.ok(!ids.some(i => /^(quai|nuit-lune|lune-stock):/.test(i)), ids.join(', '));
  });

  t('ENH-680 : une cible que seule la lune paierait n\'en reçoit pas de convoi', () => {
    const plan = allume => {
      const s = fixtureState(), [m, c] = s.planets;
      s.planets.forEach(p => { p.stock = { m: 1000, c: 1000, d: 1000, at: MIDI }; });
      m.ships = { lc: 0 };
      m.lune = { gid: '9001', nom: 'Lune', b: {}, bLu: true, ships: { lc: 2000 }, shipsAt: MIDI, stock: { m: 40e6, c: 2e6, d: 50000, at: MIDI } };
      Object.assign(c.b, { robot: 8, smetal: 9, scrystal: 9, sdeut: 7 });
      s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }];
      s.host = 's284-fr.ogame.gameforge.com'; s.settings.convoiMin = 10000;
      if (allume) s.settings.regles = { LUNE_QUAI: { on: true } };
      return loadApp(s, MIDI, ['simulateDay']).simulateDay().sessions.some(x => x.acts.some(a => a.depuisLune));
    };
    assert.equal(plan(true), true, 'préalable : règle allumée, la lune livre');
    assert.equal(plan(false), false);
  });

  t('ENH-680 : la lune se vide, toute la flotte et tout le stock, deutérium compris', () => {
    const g = charge(), c = vider(g);
    assert.ok(c, 'carte');
    assert.equal(c.mission, 4, 'Stationner : la flotte reste sur la planète');
    assert.deepEqual(c.ships, { lc: 2851, sc: 4153, pr: 3 });
    assert.equal(c.res[0], 38e6 - 20000, 'le métal, sauf le prochain chantier de la lune');
    assert.ok(c.res[2] > 10.9e6 && c.res[2] < 11e6, 'le deut, moins le vol : ' + c.res[2]);
    const url = g.fleetUrl(c);
    assert.match(url, /[?&]cp=9001(&|$)/);
    assert.match(url, /[?&]type=1(&|$)/);
    assert.match(url, /[?&]mission=4(&|$)/);
  });

  t('ENH-680 : la carte reste visible en mode nuit', () => {
    assert.ok(vider(charge({ now: SOIR, nuit: true })));
  });

  t('ENH-680 : une flotte sans stock redescend aussi, une lune presque vide se tait', () => {
    const vide = { m: 0, c: 0, d: 5000, at: MIDI };
    const c = vider(charge({ lune: { stock: vide } }));
    assert.ok(c && c.ships.lc === 2851, 'la flotte seule');
    assert.equal(vider(charge({ lune: { stock: vide, ships: { pr: 5 } } })), undefined);
  });

  t('ENH-680 : soute trop petite, la carte charge ce qui tient et le dit', () => {
    const g = charge({ lune: { ships: { lc: 10 } } }), c = vider(g);
    assert.ok(c.res[0] + c.res[1] + c.res[2] <= 10 * g.shipStats('lc').cargoEff);
    assert.ok(c.res[2] > 0, 'le deutérium d\'abord');
    assert.match(c.how.join(' '), /restent sur/);
  });

  t('ENH-680 : sans transporteur sur la lune, ceux de la planète montent la vider', () => {
    const g = charge({ lune: { ships: {} } });
    const c = g.dailyMissions().find(m => m.id === 'vider-lune-monter:mere');
    assert.ok(c, 'carte');
    assert.equal(c.destLune, true);
    assert.ok(!c.gid && !c.res && c.ships.lc > 0);
    assert.match(g.fleetUrl(c), /[?&]type=3(&|$)/);
  });

  t('ENH-680 : ce qui attend une priorité de la lune y reste', () => {
    const prio = [{ kind: 'lune', pid: 'mere', k: 'lunarBase', lvl: 1 }];
    assert.equal(vider(charge({ prio, lune: { ships: {}, stock: { m: 20000, c: 40000, d: 20000, at: MIDI } } })), undefined);
    // base 6 : 640 k, 1,28 M, 640 k ; le cristal n'est pas encore arrivé
    const b = { lunarBase: 5 }, demi = { m: 640000, c: 0, d: 640000, at: MIDI };
    const m = charge({ prio: [{ kind: 'lune', pid: 'mere', k: 'lunarBase', lvl: 6 }], lune: { b, cases: { pris: 5, max: 16 }, ships: { pr: 1 }, stock: demi } }).missionsViderLune(MIDI);
    assert.equal(m.length, 0, 'livraison en cours de route : ' + m.map(x => x.what));
    const c = vider(charge({ prio }));
    assert.equal(c.res[1], 0, 'les 40 000 cristaux de la base lunaire restent');
  });

  t('ENH-680 : le départ de la lune éteint la carte', () => {
    const co = fixtureState().planets[0].coords;
    const g = charge({ moves: [{ camp: 'own', hostile: false, ret: false, mission: 4, origin: co, dest: co, originLune: true, arrival: (MIDI + 600e3) / 1000 }] });
    assert.equal(g.missionDone(g.missionsViderLune(MIDI).find(m => m.id === 'vider-lune:mere')), true);
  });

  t('ENH-680 : règle allumée, la lune sert comme avant et rien ne la vide', () => {
    const g = charge({ allume: true });
    assert.equal(g.luneAbrite(), true);
    assert.ok(g.missionsQuai(undefined, MIDI).some(m => m.id === 'quai:mere'));
    assert.equal(g.expoPropose(MIDI, 1)[0].lune, true);
    assert.equal(vider(g), undefined);
    assert.ok(charge({ allume: true, now: SOIR }).fleetsavePlan(SOIR).lune);
    g.regleSaine();
    assert.deepEqual(g.S.settings.regles, { LUNE_QUAI: { on: true } }, 'le choix survit à la remise d\'aplomb');
  });
};
