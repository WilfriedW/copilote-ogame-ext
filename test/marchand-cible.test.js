/* ISS-624 : le Marchand pour la cible, sur sa planète. Cas de Wilfried le
   19/12 : Astrophysique 16 (17,7 M / 35,4 M / 17,7 M) sur une planète à
   32 M de métal, 32,4 M de cristal et 16 M de deutérium. Il manquait
   3 M de cristal et 1,7 M de deutérium, et aucune carte Marchand ne sortait.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['S', 'dailyMissions', 'echangePourCible', 'labPlanet', 'levelCost', 'T'];
  const charge = (opts = {}) => {
    const s = fixtureState();
    s.settings.cls = 'collector'; s.day.focus = 'eco'; s.tech.astro = 15;
    s.prio = [{ kind: 't', k: 'astro', lvl: 16 }];
    s.planets.forEach(p => { p.stock = { m: 1e6, c: 1e6, d: 1e6, at: MIDI }; });
    const g0 = loadApp(s, MIDI, ['labPlanet']);
    const lab = g0.labPlanet().id;
    s.planets.find(p => p.id === lab).stock = Object.assign({ m: 32.085e6, c: 32.397e6, d: 15.968e6 }, opts.stock, { at: MIDI });
    return loadApp(s, MIDI, WANT);
  };
  const carte = g => g.dailyMissions().find(x => /^merchant-cible:/.test(x.id));

  t('ISS-624 : le surplus de la planète couvre le manque, on cède du métal contre cristal et deutérium', () => {
    const g = charge(), c = g.levelCost(g.T.astro, 16);
    const e = g.echangePourCible(c, [32.085e6, 32.397e6, 15.968e6], [3, 2, 1]);
    assert.ok(e, 'échange possible');
    assert.ok(e.cede[0] > 0 && !e.cede[1] && !e.cede[2], JSON.stringify(e));
    assert.equal(e.recoit[0], 0);
    assert.ok(Math.abs(e.recoit[1] - (c[1] - 32.397e6)) <= 1 && Math.abs(e.recoit[2] - (c[2] - 15.968e6)) <= 1, JSON.stringify(e));
    // 3:2:1 : 1,5 métal par cristal, 3 par deutérium
    assert.ok(Math.abs(e.cede[0] - (e.recoit[1] * 1.5 + e.recoit[2] * 3)) <= 3, JSON.stringify(e));
    assert.ok(e.cede[0] <= 32.085e6 - c[0], 'le métal de la cible reste');
  });

  t('ISS-624 : un surplus trop court ou rien qui manque : pas d\'échange', () => {
    const g = charge(), c = g.levelCost(g.T.astro, 16);
    assert.equal(g.echangePourCible(c, [20e6, 32.397e6, 15.968e6], [3, 2, 1]), null, 'surplus trop court');
    assert.equal(g.echangePourCible(c, [40e6, 40e6, 40e6], [3, 2, 1]), null, 'rien ne manque');
  });

  t('ISS-624 : la carte nomme la planète, la cible et le geste', () => {
    const g = charge(), m = carte(g);
    assert.ok(m, g.dailyMissions().map(x => x.id).join(', '));
    assert.match(m.what, /^Échanger .* de métal contre .* de cristal et .* de deutérium sur .* pour lancer Astrophysique 16$/, m.what);
    assert.ok(m.p >= 0, 'la carte porte sa planète');
    assert.ok(m.how.some(h => /cède .* de métal, reçois/.test(h)), m.how.join(' | '));
  });

  t('ISS-624 : sans assez de métal en trop, pas de carte', () => {
    assert.ok(!carte(charge({ stock: { m: 20e6 } })));
  });
};
