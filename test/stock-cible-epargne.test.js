/* ISS-577 : une planète qui épargne pour sa cible ne reçoit plus de carte
   Stock à faire. Sur C 90 1 (Nanites 4 posée), deux cartes Critique
   renvoyaient 4,2 M de cristal et 378 k de deut vers HQ 88 4 : la cible y
   perdait ce qu'on venait de lui livrer. Choix de Wilfried (2026-12-13) : le
   plafond n'est plus qu'en Conseils tant que la cible épargne. Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'simulateDay', 'aFaire', 'surplusListe', 'VIEWS', 'REFRESH'];
  /** La colonie déborde de cristal et la mère en attend : un transfert se propose. */
  const charge = cible => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.convoiMin = 0;
    s.planets[0].stock = { m: 5e5, c: 0, d: 2e5, at: SOIR };
    s.planets[1].stock = { m: 0, c: 3e5, d: 0, at: SOIR };
    s.planets[1].ships = { lc: 20 };
    if (cible) s.prio = [{ kind: 'b', pid: s.planets[1].id, k: 'nanite', lvl: 1 }];
    const g = loadApp(s, SOIR, W);
    return { g, plan: g.simulateDay() };
  };
  const ligne = (l, pid, k) => l.find(x => x.p.id === pid && x.k === k);

  t('ISS-577 : sans cible, le cristal en trop de la colonie a un remède', () => {
    const { g, plan } = charge(false);
    const x = ligne(g.surplusListe(plan), 'colo', 1);
    assert.ok(x && x.solutions.some(s => s.type === 'transfert'), 'préalable : un transfert proposé');
    assert.ok(!x.epargne);
  });

  t('ISS-577 : une planète qui épargne pour sa cible n\'a pas de carte Stock à faire', () => {
    const { g, plan } = charge(true);
    assert.ok(plan.sessions[0].goals.some(x => x.p === 1 && /^prio:/.test(x.key)), 'préalable : la colonie épargne pour sa cible');
    const brut = ligne(g.surplusListe(plan), 'colo', 1);
    assert.ok(brut, 'le plafond reste constaté');
    assert.equal(brut.solutions.length, 0, 'aucun remède : ' + brut.solutions.map(s => s.what).join(' ; '));
    assert.ok(brut.epargne, 'la ligne dit pour quoi la planète épargne');
    assert.equal(ligne(g.aFaire(plan).surplus, 'colo', 1).aFaire, false, 'rien à faire, la ligne va en Conseils');
  });

  t('ISS-577 : la carte de Conseils dit pour quelle cible le stock est gardé', () => {
    const { g } = charge(true);
    g.VIEWS.today(); g.REFRESH.today();
    const c = lu(g.html().tdAlerts || ''), n = lu(g.html().tdNow || '');
    assert.match(c, /Cristal au plafond sur Colonie/);
    assert.match(c, /Gardé pour Robots 3 : la production reprend au lancement de la cible/, 'le pas du palier que la colonie épargne');
    assert.doesNotMatch(n, /Cristal au plafond sur Colonie/, 'pas dans Maintenant');
  });
};
