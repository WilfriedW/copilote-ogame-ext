/* ISS-500 : la carte « Dépenser » se pose maintenant. Pendant la montée de
   l'Usine de nanites ou du Chantier spatial, le jeu refuse défense et
   vaisseaux ; quand la file des bâtiments est prise, il refuse un second
   bâtiment. Constaté par Wilfried sur C 90 3 : « Construire 24 lanceurs de
   missiles » et « Remplacer les 48 satellites solaires » pendant Nanites 3.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, app, relie, SOIR }) => {
  const FIN = SOIR + 5 * 3600e3;
  /** La mère sous son palier de défense, métal au plafond, et une amélioration en cours. */
  const plein = k => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    relie(s); s.colo.built = true;
    const p0 = s.planets[0];
    p0.defs = { rl: 10 }; p0.def = 10;
    p0.ships = { lc: 50, sc: 20, pr: 10 };
    if (k) s.timers = (s.timers || []).concat([{ id: 'up', kind: 'b', k, pid: p0.id, lvl: (p0.b[k] || 0) + 1, end: FIN, done: false }]);
    const g = loadApp(s, SOIR, ['S', 'production', 'simulateDay', 'solutionsSurplus']);
    const p = g.S.planets[0], cap = g.production(p).cap;
    p.stock = { m: cap[0], c: cap[1] * 0.5, d: cap[2] * 0.5, at: SOIR };
    return { g, p };
  };
  const depenses = ({ g, p }) => g.solutionsSurplus(p, 0, g.simulateDay()).filter(s => s.type === 'depense');
  const duChantier = d => d.filter(s => ['def', 'shipbuild', 'ship', 'sats'].includes(s.kind));

  t('ISS-500 : métal au plafond sous le palier, la défense dépense le métal (témoin)', () => {
    const d = depenses(plein(null));
    assert.ok(duChantier(d).length, 'une défense : ' + d.map(s => s.what).join(' | '));
  });
  for (const [k, nom] of [['nanite', 'Usine de nanites'], ['shipyard', 'Chantier spatial']]) {
    t(`ISS-500 : ${nom} en chantier, aucune dépense au chantier spatial`, () => {
      const d = depenses(plein(k));
      assert.deepEqual(duChantier(d).map(s => s.what), []);
    });
  }

  /* Le décor d'ENH-352 : le soir, la carte Conseil propose la centrale. */
  const SOIR352 = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const sats = file => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR352; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = 88;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6,
      terra: 5, lab: 1, smetal: 14, scrystal: 14, sdeut: 14 });
    p.cases = { pris: 150, max: 220 }; p.stock = { m: 5e6, c: 5e6, d: 2e6, at: SOIR352 };
    if (file) s.timers = (s.timers || []).concat([{ id: 'up', kind: 'b', k: 'nanite', pid: p.id, lvl: 2, end: SOIR352 + 3600e3, done: false }]);
    const g = loadApp(s, SOIR352, ['S', 'production', 'satsRemplaceCartes']);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = sans().eCons - 1200 - sans().eProd;
    return g.satsRemplaceCartes(SOIR352);
  };
  t('ISS-500 : file des bâtiments libre, « Remplacer les satellites » sort (témoin)', () => {
    assert.equal(sats(false).length, 1);
  });
  t('ISS-500 : file des bâtiments prise, pas de « Remplacer les satellites »', () => {
    assert.deepEqual(sats(true).map(c => c.what), []);
  });
};
