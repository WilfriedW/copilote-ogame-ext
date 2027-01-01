/* La page Ferrailleur refuse un lot trop gros pour les hangars sans dire de
   combien (demande de Wilfried, 2026-12-03). Le panneau publie de quoi le
   chiffrer avant le clic. ENH-358. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const charge = (modifier) => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = MIDI; p.gid = String(101 + i); });
    if (modifier) modifier(s);
    return loadApp(s, MIDI, ['ferrailleData', 'S', 'production']);
  };

  t('ENH-358 (panneau) : prix des coques par identifiant du jeu, taux de base', () => {
    const d = charge().ferrailleData([], MIDI);
    assert.equal(d.taux, 0.35);
    assert.deepEqual(d.couts['206'], [20000, 7000, 2000]);
    assert.deepEqual(d.couts['212'], [0, 2000, 500]);
    assert.deepEqual(d.couts['219'], [8000, 15000, 8000]);
  });

  t('ENH-358 (panneau) : capacité des hangars de chaque planète', () => {
    const g = charge(), d = g.ferrailleData([], MIDI);
    assert.deepEqual(d.caps['101'], g.production(g.S.planets[0]).cap);
    assert.equal(Object.keys(d.caps).length, g.S.planets.length);
  });

  t('ENH-358 (panneau) : la vente conseillée du mode mineur, par planète', () => {
    const g = charge(s => {
      s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6; s.settings.top1 = 5e9; s.settings.cls = 'explorer';
      s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3, cr: 20000 }; s.planets[1].ships = {};
      // ISS-759 : la vente doit tenir dans les entrepôts ; la planète mère en reçoit de grands et vides.
      const m = s.planets[0]; m.b.smetal = 20; m.b.scrystal = 20; m.b.sdeut = 20; Object.assign(m.stock, { m: 0, c: 0, d: 0 });
      s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    });
    const d = g.ferrailleData([], MIDI);
    assert.ok(d.vente['101'] && d.vente['101']['206'] > 0, JSON.stringify(d.vente));
    // hors mode mineur, rien n'est conseillé
    const off = charge(s => { s.planets[0].ships = { cr: 20000 }; }).ferrailleData([], MIDI);
    assert.deepEqual(off.vente, {});
  });

  t('ENH-358 (panneau) : la vente de satellites conseillée par le plan', () => {
    const g = charge(), id = g.S.planets[1].id;
    const d = g.ferrailleData([{ id: 'sats-ferraille:' + id, vend: { sat: 130 } }], MIDI);
    assert.deepEqual(d.vente['102'], { '212': 130 });
  });

  t('ENH-358 (panneau) : la carte « Vendre N satellites » porte sa vente', () => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = MIDI; p.gid = String(101 + i); });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = 130;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 15, robot: 10, nanite: 1, shipyard: 6, terra: 5 });
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.satellites = Object.assign({}, r.satellites, { gainMinH: 0.01 });
    const g = loadApp(s, MIDI, ['S', 'satsMargeCartes', 'production', 'ferrailleData'], undefined, undefined, undefined, r);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = Math.ceil(sans().eCons * 1.1) - sans().eProd;
    const c = g.satsMargeCartes({ sessions: [{ waits: [{ p: 1, what: 'Astrophysique 15', miss: [0, 5e6, 0] }] }] })[0];
    assert.equal(c.id, 'sats-ferraille:colo');
    assert.deepEqual(c.vend, { sat: 130 });
    assert.deepEqual(g.ferrailleData([c], MIDI).vente['102'], { '212': 130 });
  });
};
