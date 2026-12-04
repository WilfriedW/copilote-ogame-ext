/* ISS-367 : le jeu refuse de monter l'Usine de robots ou l'Usine de nanites
   tant qu'un bâtiment de forme de vie monte sur la planète. Chez Wilfried,
   HQ 88 4 montait sa Ferme biosphérique pour 17 h et Maintenant proposait
   « Usine de nanites 3 ». Lancé par test/run.js. */
module.exports = ({ t, assert, app, loadApp, fixtureState, JOUR }) => {
  const FIN_LF = JOUR + 5 * 3600e3;
  const W = ['simulateDay', 'S', 'pickBuildings', 'formatTime', 'tourData'];
  const lfTimer = (pid, end) => ({ id: 'lf', game: true, kind: 'x', queue: 'lfbuilding', k: 'other', pid, label: 'Ferme biosphérique', end, done: false });
  /* La colonie vise une usine, la mère riche paie le palier : sans blocage,
     un convoi et une carte sortent dès la première session. */
  const charge = (k, lf) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const A = s.planets[1], M = s.planets[0];
    Object.assign(A.b, { robot: k === 'robot' ? 6 : 10, metal: 10, crystal: 8, deut: 6, solar: 10, smetal: 8, scrystal: 8, sdeut: 8, shipyard: 4 });
    Object.assign(M.b, { smetal: 8, scrystal: 8, sdeut: 8 });
    A.stock = { m: 9000, c: 4000, d: 500, at: JOUR };
    M.stock = { m: 600000, c: 250000, d: 400000, at: JOUR };
    M.ships = { lc: 60, sc: 4 };
    s.tech.computer = 10;
    s.prio = [{ kind: 'b', pid: 'colo', k, lvl: k === 'robot' ? 7 : 1 }];
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (lf) s.timers = (s.timers || []).concat([lfTimer('colo', FIN_LF)]);
    return loadApp(s, JOUR, W);
  };
  const carte = (se, k) => se.acts.some(a => a.kind === 'b' && a.p === 1 && a.k === k);
  const versColonie = se => se.acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6');

  for (const [k, nom] of [['robot', 'Usine de robots'], ['nanite', 'Usine de nanites']]) {
    t(`ISS-367 : ${nom} en priorité, file de forme de vie libre, elle avance (témoin)`, () => {
      const se = charge(k, false).simulateDay().sessions;
      assert.ok(se.some(x => carte(x, k) || versColonie(x).length), 'une carte ou un convoi');
    });
    t(`ISS-367 : ${nom} en priorité, un bâtiment de forme de vie monte : ni carte ni convoi avant la fin`, () => {
      const avant = charge(k, true).simulateDay().sessions.filter(x => x.T < FIN_LF);
      assert.ok(avant.length, 'des sessions avant la fin');
      for (const x of avant) {
        assert.ok(!carte(x, k), 'pas de carte ' + nom + ' à ' + new Date(x.T).toISOString());
        assert.deepEqual(versColonie(x).map(a => a.what), [], 'pas de convoi');
      }
    });
    t(`ISS-367 : ${nom} attend la fin du chantier de forme de vie, et l'attente le dit`, () => {
      const g = charge(k, true), s0 = g.simulateDay().sessions[0];
      const w = s0.waits.find(x => x.p === 1 && x.k === k);
      assert.ok(w, s0.waits.map(x => x.what + ' : ' + x.why).join(' | '));
      assert.ok(w.why.endsWith(`Le jeu ne monte pas ${nom} tant qu'un bâtiment de forme de vie monte : il finit à ${g.formatTime(FIN_LF)}.`), w.why);
      assert.ok(Math.abs(w.eta - (FIN_LF - s0.T) / 1000) < 1, 'l\'attente tombe à la fin : ' + w.eta);
    });
  }

  t('ISS-367 : hors priorité, ni robots ni nanites candidats tant que la file de forme de vie tourne', () => {
    const g = charge('robot', false);
    const p0 = g.S.planets[1];
    const cand = lfq => {
      const p = Object.assign({}, p0, { b: Object.assign({}, p0.b, { robot: 1, shipyard: 0 }), st: [2e6, 1e6, 5e5], bq: JOUR, sq: JOUR, lfq: { lfbuilding: lfq, lfresearch: JOUR } });
      return g.pickBuildings(p, { T: JOUR, iv: 2, wantColony: true, dep: p, goals: [] }).map(c => c.k);
    };
    assert.ok(cand(JOUR).includes('robot'), 'témoin : robots candidats, file libre');
    assert.ok(!cand(FIN_LF).includes('robot'), 'file de forme de vie occupée');
  });

  t('ISS-367 : le bandeau de la page du jeu publie la fin de la file de forme de vie pour les usines', () => {
    const g = app(s => { s.planets[0].gid = '101'; s.timers = (s.timers || []).concat([lfTimer(s.planets[0].id, FIN_LF)]); });
    assert.equal(g.tourData()['101'].lfb, FIN_LF);
    assert.equal(app(s => { s.planets[0].gid = '101'; }).tourData()['101'].lfb, 0, 'témoin : file libre');
  });
};
