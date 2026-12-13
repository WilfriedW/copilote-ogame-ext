/* ENH-559 : hors boosteur, la soute d'une expédition va jusqu'à 40 M
   (rules.json expeditions.souteMax). Le plafond de points ne borne plus que
   le combat : il limite au mieux la trouvaille, jamais ce que la soute
   ramène, et ce qui dépasse la soute est perdu (choix de Wilfried,
   2026-12-13). La flotte cible garde ses kits sous le plafond.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 13, 14, 0, 0).getTime();
  const WANT = ['expoFleet', 'expoFind', 'expoFret', 'expoScore', 'EXPO_MARGE', 'EXPO_XP', 'S'];
  // Le compte de Wilfried : n° 1 ≥ 100 M, éco x8, collecteur, facteur de fret 500.
  const charge = (ships, rules, reglages) => {
    const s = fixtureState();
    s.settings.top1 = 5e9; s.settings.eco = 8; s.settings.cls = 'collector'; s.settings.expoFret = 500;
    Object.assign(s.settings, reglages || {});
    s.planets[0].ships = ships;
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT, undefined, undefined, undefined, rules);
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.expeditions = Object.assign({}, r.expeditions, over);
    return r;
  };
  const BEAUCOUP = { pr: 1, pf: 1, rp: 1, lc: 5000, bc: 300 };
  const combat = (g, ships) => Object.entries(ships).filter(([k]) => !['lc', 'sc'].includes(k))
    .reduce((a, [k, n]) => a + (g.EXPO_XP[k] || 0) * n, 0);

  t('ENH-559 : hors boosteur, la soute va jusqu\'à 40 M au-delà du plafond de points', () => {
    const g = charge(BEAUCOUP);
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.fret, Math.min(g.expoFret(), g.expoFind(true), 40e6));
    assert.ok(f.cargo >= f.fret, f.cargo + ' de soute pour ' + f.fret);
    assert.ok(f.cargo < f.fret + 100000, 'pas un transporteur de trop : ' + f.cargo);
    assert.ok(f.pts > 25000 * g.EXPO_MARGE, f.pts + ' points : les transporteurs passent le plafond');
  });

  t('ENH-559 : le combat reste sous le plafond, sans pénalité de classement', () => {
    const g = charge(BEAUCOUP);
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.ok(combat(g, f.ships) <= 25000 * g.EXPO_MARGE, JSON.stringify(f.ships));
    assert.ok(!f.ships.bc, 'aucun croiseur de bataille ajouté au-dessus du plafond : ' + JSON.stringify(f.ships));
    assert.equal(f.depasse, 0);
    const s = g.expoScore(f, '1:142:8', MIDI);
    assert.ok(!s.pourquoi.some(x => /au-dessus du plafond/.test(x)), s.pourquoi.join(' · '));
  });

  t('ENH-559 : la borne de soute se règle dans rules.json', () => {
    const g = charge(BEAUCOUP, regles({ souteMax: 25e6 }));
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.fret, 25e6);
  });

  t('ENH-559 : la réserve de grands transporteurs reste au sol', () => {
    const g = charge({ pr: 1, pf: 1, rp: 1, lc: 900 }, undefined, { expoRes: 400 });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.ok(f.ships.lc <= 500, f.ships.lc + ' grands transporteurs');
  });

  t('ENH-559 : le boosteur garde sa soute sans borne de 40 M', () => {
    const g = charge(BEAUCOUP, undefined, { expoBoostOn: true, expoBoost: 40, expoBoostFin: '2026-12-14' });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.ok(f.cargo > 40e6, f.cargo + ' de soute');
  });

  t('ENH-559 : la flotte cible garde ses kits sous le plafond de points', () => {
    const g = charge(BEAUCOUP);
    const f = g.expoFleet(g.S.planets[0].ships, { expoRes: 0, sansPaquet: true });
    assert.ok(f.pts <= 25000 * g.EXPO_MARGE, f.pts + ' points');
  });
};
