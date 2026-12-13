/* ISS-247 : le combat d'une expédition ne dépasse jamais le plafond de points
   (ENH-559 : les transporteurs, eux, le passent jusqu'à 40 M de soute).
   Grands transporteurs avant petits, éclaireurs en plus jusqu'au nombre visé,
   et un classement qui ne récompense plus une flotte trop grosse.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['expoFleet', 'expoScore', 'expoPts', 'expoFret', 'EXPO_XP', 'EXPO_MARGE', 'S', 'fleetTarget'];
  /* Un univers dont le n° 1 dépasse 100 M (plafond 25 000), vitesse économie 8 :
     40 M de fret visés, bien plus que ce que 25 000 points de transporteurs portent. */
  const charge = (ships, rules) => {
    const s = fixtureState();
    s.settings.top1 = 5e9; s.settings.eco = 8; s.settings.cls = 'explorer';
    s.planets[0].ships = ships;
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT, undefined, undefined, undefined, rules);
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.expeditions = Object.assign({}, r.expeditions, over);
    return r;
  };
  const combat = (g, ships) => Object.entries(ships).filter(([k]) => !['lc', 'sc'].includes(k))
    .reduce((a, [k, n]) => a + (g.EXPO_XP[k] || 0) * n, 0);
  const ERABLIS = { pr: 1, pf: 10, rp: 1, lc: 491, sc: 2216 };
  /* Par défaut un seul éclaireur (choix de Wilfried, 2026-11-30) : le scénario
     d'Erablis en vise 10, réglés dans rules.json. */
  const DIX = () => regles({ eclaireursVises: 10 });

  t('ISS-247 : le scénario Erablis tient le plafond au combat, grands transporteurs d\'abord', () => {
    const g = charge(ERABLIS, DIX());
    assert.equal(g.expoPts(), 25000);
    assert.ok(g.expoFret() >= 40e6, 'le fret visé dépasse ce que le plafond permet de porter');
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.ok(combat(g, f.ships) <= 25000 * g.EXPO_MARGE, JSON.stringify(f.ships));
    assert.equal(f.ships.pr, 1);
    assert.equal(f.ships.rp, 1);
    assert.equal(f.ships.pf, 10, 'les éclaireurs en plus, jusqu\'au nombre visé');
    // ENH-559 : les 491 grands partent tous, les petits complètent ensuite
    assert.equal(f.ships.lc, 491);
    assert.ok(f.ships.sc > 0, JSON.stringify(f.ships));
    assert.equal(f.depasse, 0);
  });

  t('ISS-247 : les petits transporteurs complètent une fois les grands épuisés, combat sous le plafond', () => {
    const g = charge({ pr: 1, pf: 1, rp: 1, lc: 50, sc: 5000 }, DIX());
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.ships.lc, 50);
    assert.ok(f.ships.sc > 0);
    assert.ok(combat(g, f.ships) <= 25000 * g.EXPO_MARGE, JSON.stringify(f.ships));
  });

  t('ISS-247 : un seul éclaireur par défaut, le nombre visé se règle', () => {
    const g = charge(ERABLIS);
    assert.equal(g.expoFleet(g.S.planets[0].ships, g.S.planets[0]).ships.pf, 1);
    const h = charge(ERABLIS, regles({ eclaireursVises: 4 }));
    assert.equal(h.expoFleet(h.S.planets[0].ships, h.S.planets[0]).ships.pf, 4);
  });

  t('ISS-247 : une flotte au-dessus du plafond perd son bonus de soute', () => {
    const g = charge(ERABLIS, DIX());
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    const tenue = g.expoScore(f, '1:142:8', MIDI);
    const trop = g.expoScore(Object.assign({}, f, { depasse: 49600 }), '1:142:8', MIDI);
    assert.ok(trop.score < tenue.score, trop.score + ' contre ' + tenue.score);
    assert.ok(trop.pourquoi.some(x => /au-dessus du plafond de 49600 points/.test(x)), trop.pourquoi.join(' · '));
  });

  t('ISS-247 : le mode mineur garde les éclaireurs des kits, plus la marge', () => {
    // choix de Wilfried (2026-11-30) : ceux des kits, plus 1 de marge
    const g = charge(ERABLIS, DIX());
    const m = g.fleetTarget({ planets: [{ id: 'm', ships: { lc: 1000, pr: 3, ds: 1, pf: 200 }, prod: 1, besoin: 0, reserve: 0 }],
      nKits: 3, cls: 'explorer', mineur: { nExpos: 0, margeEclaireurs: 1 } }).par.m;
    assert.deepEqual(m.kits.map(k => k.ships.pf), [10, 10, 10]);
    assert.equal(m.surplus.pf, 200 - 30 - 1);
  });
};
