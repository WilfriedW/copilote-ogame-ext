/* ISS-443 : une priorité dont le niveau visé est déjà en construction ne
   s'épargne plus et ne se fait plus livrer : le chantier est payé. Sur la save
   du 08/12, Nanites 2 montait sur D 90 13 pendant que le plan y rapatriait
   1,17 M de métal « pour Nanites 2 ». Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  /** La colonie monte Robots `enCours` ; le joueur vise Robots `vise`. Elle
      n'a presque rien, la mère a de quoi livrer. */
  const scene = (vise, enCours) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    m.stock = { m: 5e6, c: 5e6, d: 2e6, at: JOUR };
    m.ships = Object.assign({}, m.ships, { lc: 400 });
    c.stock = { m: 1000, c: 1000, d: 0, at: JOUR };
    Object.assign(c.b, { robot: enCours - 1, smetal: 9, scrystal: 9, sdeut: 7 });
    s.prio = [{ kind: 'b', pid: c.id, k: 'robot', lvl: vise }];
    s.timers = (s.timers || []).concat([{ kind: 'b', k: 'robot', lvl: enCours, pid: c.id, queue: 'building', end: JOUR + 3 * 3600e3, start: JOUR - 3600e3 }]);
    s.settings.convoiMin = 10000;
    const g = loadApp(s, JOUR, ['simulateDay', 'S']);
    return { g, plan: g.simulateDay(), ci: 1, cid: c.id };
  };

  t('ISS-443 : le niveau visé en construction ne s\'épargne ni ne se livre', () => {
    const { g, plan, ci, cid } = scene(8, 8);
    const s0 = plan.sessions[0];
    assert.ok(!s0.goals.some(x => /^prio:/.test(x.key) && x.p === ci), 'aucun objectif de priorité sur la colonie : ' + JSON.stringify(s0.goals));
    const dest = g.S.planets[ci].coords;
    assert.ok(!s0.acts.some(a => a.kind === 'transfer' && a.dest === dest), 'aucun convoi vers la colonie : ' + s0.acts.map(a => a.what).join(' ; '));
    const e = s0.prio.find(x => x.id === `b:${cid}:robot`);
    assert.ok(e, 'la priorité a un état');
    assert.match(e.etat, /en construction/, e.etat);
    assert.doesNotMatch(e.etat, /épargne/, e.etat);
  });

  t('ISS-443 : un palier dont un niveau monte épargne pour le niveau d\'après', () => {
    const { plan, ci } = scene(9, 8);
    const g = plan.sessions[0].goals.find(x => /^prio:/.test(x.key) && x.p === ci);
    assert.ok(g, 'la priorité épargne toujours pour la suite du palier');
    assert.equal(g.label, 'Robots 9', 'le pas suit le niveau en chantier');
    const e = plan.sessions[0].prio[0];
    assert.doesNotMatch(e.etat || '', /Robots 8\b/, 'pas d\'épargne pour le niveau déjà payé : ' + e.etat);
  });
};
