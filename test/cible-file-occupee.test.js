/* ISS-497 : une cible dont le niveau précédent monte : Wilfried, le 2026-12-10, avait
   Nanites 4 en cible sur C 90 3 et venait de lancer Nanites 3 (3 h 34). Le
   plan y envoyait trois convois, 7,5 M de métal à quai pour un chantier
   impossible à lancer avant des heures, pendant que d'autres planètes
   attendaient leur Nanites 3. Le convoi part pour arriver vers la fin du
   chantier ; d'ici là, les ressources servent les autres cibles.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  /** La colonie monte Robots 8 pour `heures` et vise Robots 9 ; une troisième
      planète, pauvre, vise Robots 3 derrière elle. La mère a de quoi livrer. */
  const scene = (heures) => {
    const s = fixtureState();
    s.planets.push({ id: 'troi', name: 'Troisième', coords: '1:142:10', tmax: 30,
      b: Object.assign({}, s.planets[1].b, { robot: 2, smetal: 9, scrystal: 9, sdeut: 7 }),
      sats: 0, ships: {}, shipsAt: 0, stock: { m: 1000, c: 1000, d: 0, at: JOUR } });
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    m.stock = { m: 5e6, c: 5e6, d: 2e6, at: JOUR };
    m.ships = Object.assign({}, m.ships, { lc: 400 });
    c.stock = { m: 1000, c: 1000, d: 0, at: JOUR };
    Object.assign(c.b, { robot: 7, smetal: 9, scrystal: 9, sdeut: 7 });
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }, { kind: 'b', pid: 'troi', k: 'robot', lvl: 3 }];
    s.timers = [{ kind: 'b', k: 'robot', lvl: 8, pid: 'colo', queue: 'building', end: JOUR + heures * 3600e3, start: JOUR - 3600e3 }];
    s.settings.convoiMin = 10000;
    s.day.nightStart = 4; s.day.nightEnd = 5;
    const g = loadApp(s, JOUR, ['simulateDay', 'S']);
    return { g, plan: g.simulateDay(), fin: JOUR + heures * 3600e3 };
  };
  const vers = (se, coords) => se.acts.filter(a => a.kind === 'transfer' && a.dest === coords);

  t('Cible derrière un chantier en cours : pas de convoi tout de suite, la cible suivante est servie', () => {
    const { plan } = scene(6);
    const s0 = plan.sessions[0];
    assert.equal(vers(s0, '1:142:6').length, 0, 'aucun convoi vers la colonie : ' + s0.acts.map(a => a.what).join(' ; '));
    assert.ok(vers(s0, '1:142:10').length > 0, 'la troisième planète reçoit : ' + s0.acts.map(a => a.what).join(' ; '));
    const e = s0.prio.find(x => x.id === 'b:colo:robot');
    assert.match(e.convoi || '', /Pas de convoi tout de suite.*Usine de robots 8/, JSON.stringify(e));
  });

  t('Cible derrière un chantier en cours : le convoi part pour arriver vers la fin du chantier', () => {
    const { plan, fin } = scene(6), iv = 1.5 * 3600e3;
    const se = plan.sessions.find(x => vers(x, '1:142:6').some(a => a.livrePrio));
    assert.ok(se, 'un convoi de palier finit par partir vers la colonie');
    const a = vers(se, '1:142:6').find(x => x.livrePrio);
    assert.ok(a.end >= fin - iv - 60e3, `il arrive vers la fin du chantier (${new Date(a.end).toISOString()} pour ${new Date(fin).toISOString()})`);
  });

  t('Cible derrière un chantier qui finit avant l\'arrivée : le convoi part tout de suite', () => {
    const { plan } = scene(0.5);
    assert.ok(vers(plan.sessions[0], '1:142:6').some(a => a.livrePrio), plan.sessions[0].acts.map(a => a.what).join(' ; '));
  });
};
