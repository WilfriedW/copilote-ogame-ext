/* ENH-636, lot 0 : la lune a les coordonnées de sa planète. Un retour ou un
   Stationner vers la lune s'y pose : il ne compte pas au sol de la planète,
   et la flotte de la lune le compte. Le lien Flotte sait viser la lune.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 20, 14, 0, 0).getTime(), H = 3600e3;
  const WANT = ['S', 'flotteAuSol', 'flotteLune', 'posesDepuisReleve', 'fleetUrl', 'luneFond'];
  const vol = o => Object.assign({ camp: 'own', hostile: false, ret: false }, o, { arrival: o.at / 1000 });
  const charge = modifier => {
    const s = fixtureState();
    const p = s.planets[0];
    p.ships = { lc: 10 }; p.shipsAt = MIDI - 2 * H;
    p.lune = { gid: '9001', nom: 'Lune', b: {}, ships: { sc: 5 }, shipsAt: MIDI - 2 * H };
    s.host = 's284-fr.ogame.gameforge.com';
    if (modifier) modifier(s, p);
    s.planets.forEach(q => { q.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };

  t('ENH-636 lot 0 : un retour vers la lune compte sur la lune, pas sur la planète', () => {
    const g = charge((s, p) => {
      s.moves = [
        vol({ mission: 15, ret: true, origin: p.coords, originLune: true, dest: '1:1:16', ships: { lc: 400 }, at: MIDI - H }),
        vol({ mission: 15, ret: true, origin: p.coords, dest: '1:1:16', ships: { lc: 7 }, at: MIDI - H + 60e3 })
      ];
    });
    const p = g.S.planets[0];
    assert.equal(g.flotteAuSol(p, MIDI).lc, 17, 'relevé + retour sur la planète seulement');
    assert.deepEqual(g.flotteLune(p, MIDI), { sc: 5, lc: 400 });
  });

  t('ENH-636 lot 0 : un Stationner vers la lune se pose sur la lune', () => {
    const g = charge((s, p) => {
      s.moves = [vol({ mission: 4, origin: p.coords, dest: p.coords, destLune: true, ships: { bs: 30 }, at: MIDI - H })];
    });
    const p = g.S.planets[0];
    assert.ok(!g.flotteAuSol(p, MIDI).bs, JSON.stringify(g.flotteAuSol(p, MIDI)));
    assert.equal(g.flotteLune(p, MIDI).bs, 30);
  });

  t('ENH-636 lot 0 : la lune relue après la pose porte tout dans son relevé', () => {
    const g = charge((s, p) => {
      p.lune.shipsAt = MIDI - 60e3;
      s.moves = [vol({ mission: 4, origin: p.coords, dest: p.coords, destLune: true, ships: { bs: 30 }, at: MIDI - H })];
    });
    assert.deepEqual(g.flotteLune(g.S.planets[0], MIDI), { sc: 5 });
    assert.deepEqual(g.flotteLune(g.S.planets[1], MIDI), {}, 'sans lune, rien');
  });

  t('ENH-636 lot 0 : le lien Flotte vise la lune avec type=3', () => {
    const g = charge();
    const vers = g.fleetUrl({ dest: g.S.planets[0].coords, destLune: true, mission: 4, ships: { lc: 3 }, p: 0 });
    assert.match(vers, /[?&]type=3(&|$)/);
    const planete = g.fleetUrl({ dest: g.S.planets[0].coords, mission: 4, ships: { lc: 3 }, p: 0 });
    assert.match(planete, /[?&]type=1(&|$)/);
  });

  t('ENH-636 lot 0 : le relevé de la lune garde l\'heure de lecture de sa flotte', () => {
    const g = charge();
    const l = g.luneFond({ id: '9001', name: 'Lune' }, { b: {}, ships: { lc: 2 }, shipsAt: MIDI - H });
    assert.equal(l.shipsAt, MIDI - H);
  });
};
