/* Demande de Wilfried (2026-12-01) : une barre « Tout ouvrir / Tout fermer » en
   tête de chaque liste de planètes, et la ligne ouverte à l'arrivée sur une
   planète se referme quand on en part. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'UI', 'VIEWS', 'REFRESH', 'lignePlanete', 'foldPlanete', 'plierTout', 'plierLesLignes', 'uiNote'];
  const charge = (modifier, ui) => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = 100 + i; });
    if (modifier) modifier(s);
    if (ui) s.__ui = { etats: ui };
    return loadApp(s, SOIR, W);
  };
  const ouverte = (g, p, n = 0) => /^<details[^>]* open>/.test(g.lignePlanete({ p, cle: 'surplus', resume: '', n }).trim());

  t('partir d\'une planète referme la ligne que l\'arrivée avait ouverte', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.S.cur = colo.gid;
    assert.ok(ouverte(g, colo), 'préalable : l\'arrivée ouvre la ligne');
    assert.ok(!ouverte(g, mere));
    g.S.cur = mere.gid;
    assert.ok(ouverte(g, mere), 'la nouvelle planète s\'ouvre');
    assert.ok(!ouverte(g, colo), 'l\'ancienne se referme');
  });

  t('une ligne ouverte à la main reste ouverte quand on change de planète', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.uiNote('surplus:' + colo.id, true);
    g.S.cur = colo.gid;
    assert.ok(ouverte(g, colo));
    g.S.cur = mere.gid; ouverte(g, mere);
    assert.ok(ouverte(g, colo), 'ouverte avant l\'arrivée : le choix du joueur tient');
    // sur la mère, ouverte à l'arrivée : le joueur la ferme puis la rouvre
    g.uiNote('surplus:' + mere.id, false);
    g.uiNote('surplus:' + mere.id, true);
    g.S.cur = colo.gid; ouverte(g, colo);
    assert.ok(ouverte(g, mere), 'rouverte à la main pendant le passage : elle tient aussi');
  });

  t('en partant, la ligne reprend l\'état d\'avant : fermée par le joueur, ou son défaut', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.uiNote('surplus:' + colo.id, false);
    g.S.cur = colo.gid;
    assert.ok(ouverte(g, colo, 0) && ouverte(g, mere, 2) && ouverte(g, colo, 2), 'préalable');
    g.S.cur = mere.gid; ouverte(g, mere);
    assert.equal(g.UI.etats['surplus:' + colo.id], 'closed', 'fermée avant : fermée après');
    g.S.cur = colo.gid; ouverte(g, colo);
    assert.equal(g.UI.etats['surplus:' + mere.id], undefined, 'jamais touchée : plus aucun choix enregistré');
    assert.ok(ouverte(g, mere, 2), 'et une planète qui a quelque chose à faire reste ouverte, comme avant');
  });

  t('le panneau rouvert referme encore la ligne ouverte avant sa fermeture', () => {
    /* Le panneau fermé sur la colonie, rouvert sur la mère : la marque vit dans
       le store, la ligne de la colonie se referme. */
    const g0 = charge();
    const colo0 = g0.S.planets[1];
    g0.S.cur = colo0.gid; ouverte(g0, colo0);
    const etats = Object.assign({}, g0.UI.etats);
    assert.ok(Object.keys(etats).some(k => k !== 'surplus:' + colo0.id), 'une marque à côté de l\'état');
    const g = charge(s => { s.cur = s.planets[0].gid; }, etats);
    const [mere, colo] = g.S.planets;
    assert.ok(ouverte(g, mere), 'la planète du jeu s\'ouvre');
    assert.ok(!ouverte(g, colo), 'celle d\'avant la fermeture se referme');
  });

  t('Tout ouvrir / Tout fermer : la barre, sous deux lignes rien', () => {
    const g = charge();
    assert.equal(g.plierTout('surplus', 1), '');
    const h = g.plierTout('surplus', 2);
    assert.match(h, /data-plier="surplus" data-sens="open">Tout ouvrir</);
    assert.match(h, /data-plier="surplus" data-sens="closed">Tout fermer</);
  });

  t('Tout fermer replie chaque ligne de la liste, et seulement elle, en notant le choix', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.S.cur = colo.gid; ouverte(g, colo);
    const ligne = (fold, hidden) => ({ dataset: { fold }, parentElement: { open: true, hidden: !!hidden } });
    const ls = [ligne('surplus:' + mere.id), ligne('surplus:' + colo.id), ligne('surplus'), ligne('pl:' + mere.id), ligne('surplus:' + mere.id, true)];
    const n = g.plierLesLignes({ querySelectorAll: () => ls }, 'surplus', false);
    assert.equal(n, 2);
    assert.deepEqual(ls.map(x => x.parentElement.open), [false, false, true, true, true], 'la carte, les autres listes et une ligne masquée par la météo ne bougent pas');
    assert.equal(g.UI.etats['surplus:' + mere.id], 'closed');
    assert.equal(g.UI.etats['surplus:' + colo.id], 'closed');
    assert.ok(!ouverte(g, colo), 'la planète du jeu reste fermée au dessin suivant');
    g.plierLesLignes({ querySelectorAll: () => ls }, 'surplus', true);
    assert.equal(g.UI.etats['surplus:' + mere.id], 'open');
    g.S.cur = mere.gid; ouverte(g, mere);
    assert.ok(ouverte(g, colo), 'ouverte par Tout ouvrir : elle ne se referme pas en partant');
  });

  t('la barre et l\'ouverture à l\'arrivée, dans chaque liste de planètes', () => {
    const g = charge(s => { s.tech.astro = Math.max(1, s.tech.astro || 0); });
    g.S.cur = g.S.planets[1].gid;
    const h = [g.VIEWS.planets(), g.VIEWS.niveaux(), g.VIEWS.defense()].join('');
    for (const cle of ['pl', 'cib', 'def']) assert.ok(h.includes(`data-plier="${cle}"`), cle + ' : la barre');
    const colo = g.S.planets[1].id;
    for (const cle of ['pl', 'cib', 'def']) assert.equal(g.UI.etats[`${cle}:${colo}`], 'open', cle + ' : la planète du jeu s\'ouvre');
    const src = f => require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', f), 'utf8');
    const auj = src('aujourdhui.js');
    for (const cle of ['maintenant', 'surplus', 'expo', 'nuit']) assert.ok(auj.includes(`plierTout('${cle}'`), cle + ' : la barre');
    assert.match(auj, /foldPlanete\('nuit:' \+ x\.p\.id, x\.p,/, 'nuit : la planète du jeu s\'ouvre');
    assert.ok(src('conseils.js').includes("plierTout('conseils'"), 'conseils : la barre');
  });
};
