/* ENH-597 : le Marchand pour toute ressource qui retient les priorités, pas
   seulement le deutérium. Cas de Wilfried (Astrophysique 16) : le cristal et
   le deutérium manquent des jours, le métal sera en trop bien avant.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['S', 'dailyMissions', 'echangeMarchand', 'marchandReglages', 'besoinPriorites'];
  const charge = (opts = {}) => {
    const s = fixtureState();
    s.settings.cls = 'collector'; s.day.focus = 'eco'; s.tech.irn = 5;
    s.prio = opts.prio === undefined ? [{ kind: 't', k: 'irn', lvl: 6 }] : opts.prio;
    // 7,68 M de métal, 12,8 M de cristal, 5,12 M de deutérium demandés
    s.planets.forEach(p => { p.stock = Object.assign({ m: 10e6, c: 2e6, d: 100000 }, opts.stock, { at: MIDI }); });
    const r = opts.regles && JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    if (r) r.marchand = Object.assign({}, r.marchand, opts.regles);
    return loadApp(s, MIDI, WANT, undefined, undefined, undefined, r);
  };
  const carte = g => g.dailyMissions().find(x => /^merchant:/.test(x.id));

  t('ENH-597 : rules.json règle le gain et le minimum de l\'échange', () => {
    assert.deepEqual(charge().marchandReglages(), { gainMinH: 6, minimum: 500000 });
  });

  t('ENH-597 : cristal et deutérium manquent, le métal en trop s\'échange contre les deux', () => {
    const g = charge(), e = g.echangeMarchand([3, 2, 1]);
    assert.ok(e && e.cede[0] > 0 && !e.cede[1] && !e.cede[2], 'on cède du métal seulement : ' + JSON.stringify(e));
    assert.ok(e.recoit[1] > 0 && e.recoit[2] > 0, 'on reçoit cristal et deutérium : ' + JSON.stringify(e));
    assert.ok(e.apres < e.avant, 'les priorités se paient plus tôt');
    const m = carte(g);
    assert.ok(m, g.dailyMissions().map(x => x.id).join(', '));
    assert.equal(m.what, 'Échanger du métal contre du cristal et du deutérium pour tes priorités');
    assert.match(m.why, /^Le cristal et le deutérium retiennent tes priorités : .* au lieu de /, m.why);
    assert.ok(m.how.some(h => /cède .* de métal/.test(h)), m.how.join(' | '));
  });

  t('ENH-597 : le métal que les priorités demandent ne se vend pas', () => {
    const g = charge(), e = g.echangeMarchand([3, 2, 1]);
    // 20 M de métal au stock pour 7,68 M demandés
    assert.ok(e.cede[0] > 0 && e.cede[0] <= 20e6 - g.besoinPriorites()[0], 'cédé ' + e.cede[0]);
    assert.ok(!charge({ stock: { m: 3e6 } }).echangeMarchand([3, 2, 1]), 'stock sous la demande : rien à céder');
  });

  t('ENH-597 : un gain ou un échange sous le seuil ne fait pas de carte', () => {
    // 8 M de métal pour 7,68 M demandés : 320 k à céder, quelques heures de gagnées
    const peu = { stock: { m: 4e6 }, regles: { minimum: 0 } };
    const e = charge(peu).echangeMarchand([3, 2, 1]), gain = e.avant - e.apres;
    assert.ok(gain > 0 && gain < 24 * 30, 'gain ' + gain);
    assert.ok(carte(charge(peu)), 'au-dessus du seuil par défaut, la carte sort');
    assert.ok(!carte(charge({ stock: { m: 4e6 }, regles: { minimum: 0, gainMinH: 24 * 30 } })), 'sous le seuil de gain');
    assert.ok(!carte(charge({ regles: { minimum: 1e12 } })), 'sous le minimum échangé');
  });

  t('ENH-597 : sans priorité, pas de carte', () => {
    assert.ok(!carte(charge({ prio: [] })));
  });
};
