/* Revue croisée des règles du moteur (2026-12-12) : deux règles qui se
   contredisaient sur la save de Wilfried. Un bloc par issue. Lancé par
   test/run.js. */
module.exports = ({ t, assert, app, SOIR, CASE_OK, vieSur, avant143 }) => {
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
};
