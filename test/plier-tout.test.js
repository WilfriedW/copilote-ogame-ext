/* Demande de Wilfried (2026-12-01) : une barre « Tout ouvrir / Tout fermer » en
   tête de chaque liste de planètes, et la ligne ouverte à l'arrivée sur une
   planète se referme quand on en part. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'UI', 'VIEWS', 'REFRESH', 'lignePlanete', 'teteDe', 'foldPlanete', 'plierTout', 'plierLesLignes', 'uiNote', 'poseDefChoix'];
  const charge = (modifier, ui) => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = 100 + i; });
    if (modifier) modifier(s);
    if (ui) s.__ui = { etats: ui };
    return loadApp(s, SOIR, W);
  };
  const ouverte = (g, p, n = 0) => /^<details[^>]* open>/.test(g.lignePlanete({ p, cle: 'surplus', resume: '', n }).trim());

  t('ENH-410 : arriver sur une planète ouvre sa ligne et ferme toutes les autres', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.S.cur = colo.gid;
    assert.ok(ouverte(g, colo), 'l\'arrivée ouvre la ligne');
    assert.ok(!ouverte(g, mere, 2), 'les autres se ferment, même avec quelque chose à faire');
    g.S.cur = mere.gid;
    assert.ok(ouverte(g, mere), 'la nouvelle planète s\'ouvre');
    assert.ok(!ouverte(g, colo), 'l\'ancienne se referme');
  });

  t('ENH-410 : une ligne ouverte à la main tient jusqu\'à la prochaine arrivée, puis se ferme', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.uiNote('surplus:' + colo.id, true);
    g.S.cur = mere.gid;
    assert.ok(ouverte(g, mere) && !ouverte(g, colo), 'ouverte avant l\'arrivée : l\'arrivée la ferme');
    g.uiNote('surplus:' + colo.id, true);
    g.uiNote('surplus:' + mere.id, false);
    assert.ok(ouverte(g, colo) && !ouverte(g, mere), 'entre deux arrivées, le clic du joueur tient');
    g.S.cur = colo.gid;
    assert.ok(ouverte(g, colo) && !ouverte(g, mere), 'à l\'arrivée suivante, seule la planète du jeu reste ouverte');
  });

  t('ENH-410 : la marque d\'ENH-302 laissée dans le store s\'efface', () => {
    const g = charge(s => { s.cur = s.planets[0].gid; }, { ['auto>surplus:x']: 'closed', 'surplus:x': 'open' });
    ouverte(g, g.S.planets[0]);
    assert.ok(!Object.keys(g.UI.etats).some(k => k.startsWith('auto>')), 'plus de marque');
  });

  t('ENH-410 : le panneau rouvert ne garde ouverte que la planète du jeu', () => {
    const g0 = charge();
    const colo0 = g0.S.planets[1];
    g0.S.cur = colo0.gid; ouverte(g0, colo0);
    const etats = Object.assign({}, g0.UI.etats);
    const g = charge(s => { s.cur = s.planets[0].gid; }, etats);
    const [mere, colo] = g.S.planets;
    assert.ok(ouverte(g, mere), 'la planète du jeu s\'ouvre');
    assert.ok(!ouverte(g, colo), 'celle d\'avant la fermeture se referme');
  });

  t('ENH-410 : sur une lune, la ligne de sa planète s\'ouvre', () => {
    const g = charge(s => { s.planets[1].lune = { gid: '900' }; });
    const [mere, colo] = g.S.planets;
    g.S.cur = '900';
    assert.ok(ouverte(g, colo) && !ouverte(g, mere, 2));
  });

  t('ENH-410 : `tete` désigne la ligne qui s\'ouvre quand la planète du jeu n\'en a pas', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    g.S.cur = colo.gid;
    assert.equal(g.teteDe([mere]), mere, 'la planète du jeu absente : la première');
    assert.equal(g.teteDe([mere, colo]), colo, 'présente : elle');
    const l = (p, tete) => /^<details[^>]* open>/.test(g.lignePlanete({ p, cle: 'maintenant', resume: '', n: 1, tete }).trim());
    assert.ok(l(mere, true), 'la tête s\'ouvre');
    assert.ok(!l(colo, false), 'même la planète du jeu reste fermée quand ce n\'est pas elle');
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
    assert.ok(!ouverte(g, colo), 'ouverte par Tout ouvrir : elle se ferme à l\'arrivée suivante (ENH-410)');
  });

  t('la barre et l\'ouverture à l\'arrivée, dans chaque liste de planètes', () => {
    const g = charge(s => { s.tech.astro = Math.max(1, s.tech.astro || 0); });
    g.S.cur = g.S.planets[1].gid;
    /* ENH-475 (accord de Wilfried) : la Défense montre une planète à la fois ;
       la barre ne revient qu'avec « Toutes les planètes ». */
    g.poseDefChoix('');
    const h = [g.VIEWS.planets(), g.VIEWS.niveaux(), g.VIEWS.defense()].join('');
    for (const cle of ['pl', 'cib', 'def']) assert.ok(h.includes(`data-plier="${cle}"`), cle + ' : la barre');
    const colo = g.S.planets[1].id;
    for (const cle of ['pl', 'cib', 'def']) assert.equal(g.UI.etats[`${cle}:${colo}`], 'open', cle + ' : la planète du jeu s\'ouvre');
    const src = f => require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', f), 'utf8');
    const auj = src('aujourdhui.js');
    /* ENH-419 : plus de liste Ressources en trop, ses cartes vivent dans Maintenant et Conseils. */
    /* ENH-483 (accord de Wilfried) : Maintenant passe par unePlanete, qui pose
       la barre avec « Toutes les planètes » ; Expéditions n'a plus de lignes. */
    assert.ok(auj.includes("unePlanete('maintenant'"), 'maintenant : la barre');
    for (const cle of ['nuit']) assert.ok(auj.includes(`plierTout('${cle}'`), cle + ' : la barre');
    assert.match(auj, /foldPlanete\('nuit:' \+ x\.p\.id, x\.p,/, 'nuit : la planète du jeu s\'ouvre');
    assert.ok(src('conseils.js').includes("plierTout('conseils'"), 'conseils : la barre');
  });
};
