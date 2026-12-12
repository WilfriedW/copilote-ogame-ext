/* ISS-538 : un bâtiment de forme de vie n'augmente la production que de sa
   planète ; une recherche de forme de vie, celle de tout le compte. La carte
   disait « toutes les planètes » pour les deux. Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR, avant143 }) => {
  const PROD = { lvl: 10, state: 'ok', next: 11, cost: [3.1e6, 2.5e6, 311e3], secs: 548, eff: 0 };
  const cases = s => { s.planets[0].lf = { 12106: PROD, 12201: Object.assign({}, PROD, { eff: 2 }) }; };

  t('ISS-538 : un bâtiment de forme de vie produit sur sa planète, une recherche sur toutes', avant143(() => {
    const g = app(cases, SOIR), p = g.S.planets[0];
    const bat = g.lfCandidates(p, 'lfbuilding')[0], rech = g.lfCandidates(p, 'lfresearch')[0];
    assert.ok(/production de métal sur cette planète/.test(bat.why), bat.why);
    assert.ok(!/toutes les planètes/.test(bat.why), bat.why);
    assert.ok(/production de deutérium sur toutes les planètes/.test(rech.why), rech.why);
  }));

  t('ISS-538 : même portée pour une case mise en priorité', avant143(() => {
    const g = app(s => { cases(s); s.prio = [{ kind: 'lf', pid: s.planets[0].id, k: 12106, lvl: 12 }]; }, SOIR);
    const bat = g.lfCandidates(g.S.planets[0], 'lfbuilding')[0];
    assert.ok(/priorité/.test(bat.why) && /sur cette planète/.test(bat.why), bat.why);
  }));
};
