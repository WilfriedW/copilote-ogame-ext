/* ENH-611 : les bonus de forme de vie des vaisseaux et des expéditions, lus
   sur la page « Tous les bonus forme de vie » (relevée sur s284-fr le
   2026-12-17), entrent dans la soute, la vitesse, le carburant et le fret
   visé d'expédition. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');
const { runPage } = require('./page');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 17, 12, 0, 0).getTime();
  const W = ['S', 'shipStats', 'flight', 'expoFret', 'expoFind', 'fondReleve', 'bonusVaisseau', 'bonusExpedition'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = MIDI; });
    s.tech.hyper = 6; s.tech.combustion = 10; s.tech.impulse = 6; s.settings.cls = 'explorer';
    if (mod) mod(s);
    return loadApp(s, MIDI, W);
  };
  // Les valeurs du compte de Wilfried le 2026-12-17.
  const LU = { vx: { 202: { v: 4.39, f: 4.08, c: -0.28 }, 203: { v: 4.39, f: 4.08, c: -0.28 }, 204: { v: 2.14, f: 0.3, c: -0.28 } }, expo: 0.61, at: MIDI - 3600e3 };

  t('ENH-611 : la page des bonus relève vitesse, fret et carburant par vaisseau, et le bonus d\'expédition', () => {
    const r = runPage({ search: '?page=ingame&component=lfbonuses', bonusFdv: {
      vx: { 203: ['-', '-', '-', '4,39%', '4,08%', '-0,28% -30 % max.'], 204: ['0,3%', '0,3%', '0,3%', '2,14%', '0,3%', '-0,28%'], 401: ['-', '-', '-'] },
      expo: '0,61%' } });
    const snap = r.envois().find(m => m.type === 'snapshot').data;
    assert.deepEqual(snap.bonusFdv.vx['203'], { v: 4.39, f: 4.08, c: -0.28 }, JSON.stringify(snap.bonusFdv));
    assert.deepEqual(snap.bonusFdv.vx['204'], { v: 2.14, f: 0.3, c: -0.28 });
    assert.ok(!('401' in snap.bonusFdv.vx), 'une défense n\'est pas un vaisseau');
    assert.equal(snap.bonusFdv.expo, 0.61);
    const autre = runPage({ search: '?page=ingame&component=lfresearch' }).envois().find(m => m.type === 'snapshot').data;
    assert.equal(autre.bonusFdv, null, 'ailleurs, rien');
  });

  t('ENH-611 : sans relevé, soute, vitesse et carburant restent ceux d\'avant', () => {
    const g = charge();
    const lc = g.shipStats('lc');
    assert.equal(lc.cargoEff, Math.floor(25000 * (1 + 0.05 * 6)));
    assert.equal(lc.speedEff, 7500 * (1 + 10 * 0.1));
    assert.equal(lc.fuel, 50);
    assert.deepEqual(g.bonusVaisseau(203), { v: 0, f: 0, c: 0 });
    assert.equal(g.bonusExpedition(), 0);
  });

  t('ENH-611 : avec le relevé, le bonus s\'ajoute aux pourcentages du jeu', () => {
    const g = charge(s => { s.bonusFdv = LU; });
    const lc = g.shipStats('lc');
    assert.equal(lc.cargoEff, Math.floor(25000 * (1 + 0.05 * 6 + 0.0408)));
    assert.equal(lc.speedEff, 7500 * (1 + 10 * 0.1 + 0.0439));
    assert.ok(Math.abs(lc.fuel - 50 * (1 - 0.0028)) < 1e-9, 'carburant ' + lc.fuel);
    const sans = charge();
    const v1 = g.flight('1:142:8', '1:150:8', { lc: 100 }, 100), v0 = sans.flight('1:142:8', '1:150:8', { lc: 100 }, 100);
    assert.ok(v1.secs < v0.secs, 'vol plus court : ' + v1.secs + ' / ' + v0.secs);
    assert.ok(v1.cargo > v0.cargo, 'soute plus grande');
  });

  t('ENH-611 : le bonus d\'expédition grossit le fret visé et la trouvaille maximale', () => {
    const g = charge(s => { s.bonusFdv = LU; }), sans = charge();
    assert.ok(Math.abs(g.expoFret() / sans.expoFret() - 1.0061) < 1e-9);
    assert.ok(Math.abs(g.expoFind(false) / sans.expoFind(false) - 1.0061) < 1e-9);
  });

  t('ENH-611 : un relevé plus ancien ne remplace pas le plus récent ; un relevé faux est borné', () => {
    const g = charge(s => { s.bonusFdv = LU; });
    g.fondReleve({ bonusFdv: { vx: { 203: { v: 0, f: 0, c: 0 } }, expo: 0, at: LU.at - 1 } });
    assert.equal(g.S.bonusFdv.vx[203].f, 4.08, 'l\'ancien est ignoré');
    g.fondReleve({ bonusFdv: { vx: { 203: { v: 5, f: 1e6, c: -500 } }, expo: 1, at: MIDI } });
    assert.deepEqual(g.bonusVaisseau(203), { v: 0.05, f: 10, c: -0.9 });
  });
};
