/* ISS-140 : le chantier spatial ne produit rien pendant l'amélioration de
   l'Usine de nanites ou du Chantier spatial. Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, SOIR }) => {
  const FIN = SOIR + 2 * 3600e3;
  /** La mère riche, sans défense lue à zéro (le plan veut la défendre), et une amélioration en cours. */
  const bloquee = (k, mod) => app(s => {
    relie(s);
    s.colo.built = true;
    const p = s.planets[0];
    p.def = 0;
    p.stock = { m: 5e6, c: 2e6, d: 1e6, at: SOIR };
    p.ships = { lc: 50, sc: 20, pr: 10 };
    if (k) s.timers = (s.timers || []).concat([{ id: 'up', kind: 'b', k, pid: p.id, lvl: (p.b[k] || 0) + 1, end: FIN, done: false }]);
    if (mod) mod(s);
  });
  const CHANTIER = ['def', 'shipbuild', 'ship', 'sats'];
  const duChantier = (plan, pi, avant) => plan.sessions.filter(x => avant == null || x.T < avant)
    .flatMap(x => x.acts).filter(a => a.p === pi && (CHANTIER.includes(a.kind) || /satellite/i.test(a.what || '')));

  t('ISS-140 : sans amélioration, la défense sort (témoin)', () => {
    assert.ok(duChantier(bloquee(null).simulateDay(), 0, FIN).length > 0);
  });

  for (const [k, nom] of [['nanite', 'Usine de nanites'], ['shipyard', 'Chantier spatial']]) {
    t(`ISS-140 : ${nom} en cours, aucune carte du chantier spatial avant la fin`, () => {
      const plan = bloquee(k).simulateDay();
      assert.deepEqual(duChantier(plan, 0, FIN).map(a => a.what), []);
    });
    t(`ISS-140 : ${nom} en cours, la carte peut revenir après la fin, et l'attente le dit`, () => {
      const plan = bloquee(k).simulateDay();
      assert.ok(plan.sessions.some(x => x.T >= FIN && x.acts.some(a => a.p === 0 && CHANTIER.includes(a.kind))), 'après la fin');
      const w = plan.sessions[0].waits.find(x => x.p === 0 && /Chantier bloqué/.test(x.why || ''));
      assert.ok(w, 'une attente dit pourquoi');
      assert.match(w.why, new RegExp(`Chantier bloqué par (l'|le )?${nom}`));
    });
  }

  t('ISS-140 : le vaisseau de colonisation attend aussi les nanites', () => {
    const g = app(s => {
      s.centre = 'colo';
      Object.assign(s.planets[1].b, { robot: 2, shipyard: 4 });
      s.planets[1].stock = { m: 80000, c: 80000, d: 20000, at: SOIR };
      s.timers = (s.timers || []).concat([{ id: 'up', kind: 'b', k: 'nanite', pid: 'colo', lvl: 1, end: FIN, done: false }]);
    });
    const a = g.simulateDay().sessions.filter(x => x.T < FIN).flatMap(x => x.acts).find(x => x.kind === 'ship' && /colonisation/i.test(x.what));
    assert.equal(a, undefined);
  });
  /* ISS-191 : l'autre sens. Le jeu refuse de monter le Chantier spatial ou
     l'Usine de nanites tant que le chantier spatial produit. La colonie veut
     son Chantier spatial 4 pour le vaisseau de colonisation. */
  const candidats = sq => {
    const g = app(s => { Object.assign(s.planets[1].b, { robot: 2, shipyard: 2 }); });
    const p = Object.assign({}, g.S.planets[1], { st: [2e6, 1e6, 5e5], b: Object.assign({}, g.S.planets[1].b), bq: SOIR, sq });
    return g.pickBuildings(p, { T: SOIR, iv: 2, wantColony: true, dep: p, goals: [] }).map(c => c.k);
  };
  t('ISS-191 : chantier spatial libre, il est candidat pour le vaisseau de colonisation (témoin)', () => {
    assert.ok(candidats(SOIR).includes('shipyard'));
  });
  t('ISS-191 : chantier spatial en production, il n\'est pas candidat', () => {
    assert.ok(!candidats(FIN).includes('shipyard'));
  });
};
