/* ISS-752 : pendant une recherche de forme de vie, le jeu refuse la case
   Technologies de la planète (Centre de recherche chez les Humains) : « Une
   recherche est en cours ! ». Les autres cases ont leur propre file. Lancé par
   test/run.js. */
module.exports = ({ t, assert, app, appSurplus, loadApp, fixtureState, SOIR }) => {
  const FIN = SOIR + 3 * 3600e3;
  const RECHERCHE = { id: 'r752', game: true, kind: 'x', k: 'other', queue: 'lfresearch', pid: 'mere', end: FIN, done: false };
  const cas = (lvl, cost, plus) => Object.assign({ lvl, state: 'ok', next: lvl + 1, cost, secs: 600 }, plus);
  /** Des Humains sur la mère, le Centre de recherche posé en priorité pour qu'il soit proposé. */
  const humains = (avecRecherche, k) => s => {
    s.planets[0].lf = {
      11101: cas(25, [1000, 400, 0], { nom: 'Secteur résidentiel' }),
      11102: cas(25, [900, 300, 0], { nom: 'Ferme biosphérique' }),
      11103: cas(2, [50, 50, 0], { nom: 'Centre de recherche' })
    };
    s.prio = [{ kind: 'lf', pid: 'mere', k: k || 11103, lvl: k === 11101 ? 30 : 5 }];
    if (avecRecherche) s.timers = [RECHERCHE];
  };
  const lancees = (plan, avant) => plan.sessions.filter(x => x.T < avant).flatMap(x => x.acts).filter(a => a.kind === 'lf' && a.p === 0).map(a => a.id);

  t('ISS-752 : sans recherche, le Centre de recherche se lance (témoin)', () => {
    const plan = app(humains(false), SOIR).simulateDay();
    assert.ok(lancees(plan, FIN).includes(11103), JSON.stringify(lancees(plan, FIN)));
  });

  t('ISS-752 : recherche de forme de vie en cours, pas de Centre de recherche avant sa fin', () => {
    const g = app(humains(true), SOIR), plan = g.simulateDay();
    assert.ok(!lancees(plan, FIN).includes(11103), JSON.stringify(lancees(plan, FIN)));
    assert.ok(plan.sessions.filter(x => x.T >= FIN).flatMap(x => x.acts).some(a => a.kind === 'lf' && a.id === 11103),
      'il revient après la fin de la recherche');
  });

  t('ISS-752 : la priorité dit qu\'elle attend la fin de la recherche, avec l\'heure', () => {
    const g = app(humains(true), SOIR), plan = g.simulateDay();
    const e = (plan.sessions[0].prio || []).find(x => x.id === 'lf:mere:11103');
    assert.ok(e && e.etat.includes('fin de la recherche de forme de vie') && e.etat.includes(g.formatTime(FIN)), JSON.stringify(plan.sessions[0].prio));
  });

  t('ISS-752 : le rang 1 (Secteur résidentiel) reste proposable pendant la recherche', () => {
    const plan = app(humains(true, 11101), SOIR).simulateDay();
    assert.ok(lancees(plan, FIN).includes(11101), JSON.stringify(lancees(plan, FIN)));
  });

  t('ISS-752 : le rang 3 se lit pour les quatre espèces, pas par le nom humain', () => {
    const g = loadApp(fixtureState(), SOIR, ['lfTechno']);
    for (const id of [11103, 12103, 13103, 14103]) assert.ok(g.lfTechno(id), id + ' est la case Technologies');
    for (const id of [11101, 12102, 13104, 11203]) assert.ok(!g.lfTechno(id), id + ' ne l\'est pas');
  });

  t('ISS-752 : Ressources en trop ne propose pas le Centre de recherche pendant la recherche', () => {
    const plan = { sessions: [{ T: SOIR, acts: [], goals: [], waits: [{ kind: 'lf', id: 11103, lvl: 3, p: 0, what: 'Centre de recherche 3', cost: [1.01e5, 1.26e5, 5e4] }] }], constats: [] };
    const avant = s => { s.planets[0].stock.m = 5e6; s.planets[0].stock.c = 5e6; s.planets[0].stock.d = 5e6; };
    const g0 = appSurplus(avant);
    const d0 = g0.depenseSurPlace(g0.S.planets[0], 0, plan);
    assert.ok(d0 && d0.kind === 'lf' && d0.id === 11103, 'témoin : ' + JSON.stringify(d0));
    const g = appSurplus(s => { avant(s); s.timers = [RECHERCHE]; });
    for (const k of [0, 1, 2]) {
      const d = g.depenseSurPlace(g.S.planets[0], k, plan);
      assert.ok(!d || d.kind !== 'lf', k + ' : ' + JSON.stringify(d));
    }
  });

  t('ISS-752 : un conseil qui vise la case Technologies attend la fin de la recherche', () => {
    const charge = modif => { const s = fixtureState(); s.planets.forEach(p => { p.stock.at = SOIR; }); if (modif) modif(s);
      return loadApp(s, SOIR, ['S', 'conseilFileOccupee']); };
    const ligne = ids => ({ pid: 'mere', regle: 'FDV_X', niveau: 'conseil', cost: [10, 5, 0], repond: { kinds: ['lf'], lfq: 'lfbuilding', ids }, vars: {}, action: 'x', what: 'x' });
    const g = charge(s => { s.timers = [RECHERCHE]; });
    assert.equal(g.conseilFileOccupee(ligne([11103])), FIN, 'Centre de recherche');
    assert.equal(g.conseilFileOccupee(ligne([11101])), 0, 'Secteur résidentiel');
    assert.equal(charge().conseilFileOccupee(ligne([11103])), 0, 'témoin sans recherche');
  });
};
