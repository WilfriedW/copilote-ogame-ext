/* Revue croisée des règles du moteur (2026-12-12) : deux règles qui se
   contredisaient sur la save de Wilfried. Un bloc par issue. Lancé par
   test/run.js. */
module.exports = ({ t, assert, app, SOIR, CASE_OK, vieSur, avant143, loadApp, fixtureState }) => {
  /* ISS-554 : sans plan, le constat Stockage plein lit depensesPayables, dont
     les cases de forme de vie n'avaient pas d'id : le filtre d'ISS-532 ne les
     reconnaissait pas, et le remède nommait une case que le jeu refuse. */
  const FIN = SOIR + 2 * 3600e3;
  const plein = s => { s.planets[0].stock.m = 1e9; };
  const nanites = s => {
    const p = s.planets[0];
    s.timers = (s.timers || []).concat([{ id: 'nan', game: true, kind: 'b', k: 'nanite', queue: 'building', pid: p.id, lvl: (p.b.nanite || 0) + 1, end: FIN, done: false }]);
  };
  const remedes = g => g.constats().filter(c => c.regle === 'RES_STORAGE_FULL' && c.valeur === 0).map(c => c.vars.quoi);

  t('ISS-554 : une case de forme de vie payable porte son id', avant143(() => {
    const g = vieSur({ 11101: CASE_OK }, plein);
    const lf = g.depensesPayables(g.S.planets[0], 0, [1e9, 1e9, 1e9]).filter(d => d.kind === 'lf');
    assert.ok(lf.length, 'préalable : une case payable');
    assert.ok(lf.every(d => d.id === 11101), JSON.stringify(lf));
  }));

  t('ISS-554 : nanites en chantier, le constat Stockage plein ne nomme plus de case de forme de vie', avant143(() => {
    const temoin = remedes(vieSur({ 11101: CASE_OK }, plein));
    assert.ok(temoin.some(q => /Secteur résidentiel/.test(q)), 'témoin : ' + JSON.stringify(temoin));
    const q = remedes(vieSur({ 11101: CASE_OK }, s => { plein(s); nanites(s); }));
    assert.ok(!q.some(x => /Secteur résidentiel/.test(x)), JSON.stringify(q));
  }));

  /* ISS-553 : sans Commandant, un seul bâtiment monte à la fois. Conseils
     disait « payable maintenant » pour une centrale pendant que les nanites
     montaient (D 86 15, save du 11/12). */
  const charge = (modif, noms) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (modif) modif(s);
    return loadApp(s, SOIR, ['S', 'conseilPayable', 'conseilFileOccupee', 'conseilHtml'].concat(noms || []));
  };
  const CENTRALE = { pid: 'mere', regle: 'RES_ENERGY_NEXT_MINE', niveau: 'conseil', cost: [10, 5, 0], repond: { kinds: ['b', 'sats'], ks: ['solar'] }, vars: {}, action: 'Centrale électrique solaire 15', what: 'La centrale avant Deut. 12' };
  const CASE = { pid: 'mere', regle: 'FDV_BASE_FIRST', niveau: 'conseil', cost: [10, 5, 0], repond: { kinds: ['lf'], lfq: 'lfbuilding' }, vars: {}, action: 'Monter Ferme', what: 'La base d\'abord' };
  const monte = (k, q) => s => { s.timers = [{ id: 'x', game: true, kind: q ? 'x' : 'b', k, queue: q || 'building', pid: 'mere', end: SOIR + 3600e3, done: false }]; };

  t('ISS-553 : file de bâtiments libre, la centrale payable se dit payable (témoin)', () => {
    const g = charge();
    assert.equal(g.conseilPayable(CENTRALE), true);
    assert.match(g.conseilHtml(CENTRALE, false), /payable maintenant/);
  });
  t('ISS-553 : un bâtiment monte, la centrale n\'est pas payable maintenant et la ligne dit jusqu\'à quand', () => {
    const g = charge(monte('nanite'));
    assert.equal(g.conseilPayable(CENTRALE), false);
    assert.equal(g.conseilFileOccupee(CENTRALE), SOIR + 3600e3);
    const h = g.conseilHtml(CENTRALE, false);
    assert.ok(!/payable maintenant/.test(h) && /file occupée jusqu'à/.test(h), h);
  });
  t('ISS-553 : une case de forme de vie attend la case qui monte ou les nanites, pas un autre bâtiment', () => {
    assert.equal(charge(monte('other', 'lfbuilding')).conseilPayable(CASE), false, 'case en cours');
    assert.equal(charge(monte('nanite')).conseilPayable(CASE), false, 'nanites en cours');
    assert.equal(charge(monte('metal')).conseilPayable(CASE), true, 'une mine ne bloque pas les cases');
  });
};
