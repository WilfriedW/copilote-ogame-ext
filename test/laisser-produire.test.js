/* « Sans priorité, laisser produire » (Réglages › Ma journée). Wilfried avait
   retiré toutes ses priorités pour laisser le copilote gérer : le plan
   rapatriait encore 12 M vers la planète du labo pour Astrophysique 16, le
   plafond des planètes qu'il s'était donné lui-même, et posait des files vides
   en critique avec « Choisis toi-même un chantier ». Bascule allumée et aucune
   priorité posée : ni épargne ni convoi pour les choix du copilote, et la file
   vide se lit dans Conseils, sans action.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'nextResearch', 'maxPlanets', 'laisseProduire'];
  /** La colonie riche et pourvue de transporteurs ; la mère, au labo, au
      plafond des planètes : Astrophysique passe en tête, critique. */
  const empire = (modifier) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    s.tech.astro = 1; s.prio = [];
    s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR };
    s.planets[1].stock = { m: 4e6, c: 4e6, d: 2e6, at: SOIR };
    Object.assign(s.planets[1].b, { smetal: 12, scrystal: 12, sdeut: 12 });
    s.planets[1].ships = Object.assign({}, s.planets[1].ships, { lc: 400 });
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const versMere = plan => plan.sessions[0].acts.filter(a => a.kind === 'transfer' && a.p === 1);

  t('laisser produire : le décor rapatrie bien pour la recherche du copilote, bascule éteinte', () => {
    const g = empire();
    assert.equal(g.maxPlanets(), g.S.planets.length, 'plafond des planètes armé');
    assert.equal(g.nextResearch().list[0].k, 'astro');
    assert.equal(g.laisseProduire(), false);
    const a = versMere(g.simulateDay());
    assert.ok(a.length >= 1 && /Astrophysique/.test(a[0].why), a.map(x => x.what + ' ' + x.why).join(' | '));
  });

  t('laisser produire : sans priorité, aucun convoi pour la recherche que le copilote choisit', () => {
    const g = empire(s => { s.day.laisserProduire = true; });
    assert.equal(g.laisseProduire(), true);
    const plan = g.simulateDay(), a = versMere(plan).filter(x => /Astrophysique/.test(x.why || ''));
    assert.equal(a.length, 0, a.map(x => x.what + ' ' + x.why).join(' | '));
    const w = plan.sessions[0].waits.find(x => x.kind === 't');
    assert.ok(!w || !w.held, 'la recherche attend la production du labo sans rien geler');
  });

  t('laisser produire : une priorité posée rend la main au plan', () => {
    const g = empire(s => { s.day.laisserProduire = true; s.prio = [{ kind: 't', k: 'astro', lvl: 2 }]; });
    assert.equal(g.laisseProduire(), false);
    assert.ok(versMere(g.simulateDay()).length >= 1);
  });

  /** Le décor d'ISS-166 : la colonie, file vide, vise un chantier cher. */
  const fileVide = (modifier) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[0].stock = { m: 300000, c: 200000, d: 50000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 50 });
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const remplir = plan => plan.sessions[0].acts.filter(a => a.titre === 'Remplir la file · Transporter');
  const constat = plan => plan.constats.find(c => c.regle === 'INST_QUEUE_EMPTY' && c.pid === 'colo');

  t('laisser produire : une file vide attend sa production, dans Conseils et sans action', () => {
    assert.equal(remplir(fileVide().simulateDay()).length, 1, 'éteinte, le convoi part (ISS-166)');
    const plan = fileVide(s => { s.day.laisserProduire = true; }).simulateDay(), c = constat(plan);
    assert.equal(remplir(plan).length, 0, 'allumée, aucun convoi');
    assert.ok(c && !c.servi);
    assert.equal(c.niveau, 'important');
    assert.equal(c.action, '', 'plus de « Choisis toi-même un chantier »');
    assert.match(c.why, /Aucune priorité posée : le copilote laisse produire/);
  });
};
