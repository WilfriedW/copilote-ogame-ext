/* ISS-132 : une pastille de la météo mène à ce qu'il faut faire pour cette
   planète, et le filtre qu'elle pose ne suit pas le joueur sur les autres pages.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'cardTabs', 'VIEWS', 'meteoFiltre', 'meteoVoit', 'meteoDestination', 'meteoHtml', 'meteoElements',
    'allerOnglet', 'renderMeteo'];
  /* Le relevé de la fixture : la mère a sa file vide (constat servi par
     Maintenant) et du métal au plafond ; la colonie, du métal au plafond
     bientôt (Ressources en trop) ; aucune flotte hostile, Sécurité au vert. */
  const charge = onglet => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (onglet) s.__tab = onglet;
    return loadApp(s, SOIR, W);
  };
  /** Le clic sur la pastille `dom` de la planète `pid`, tel que l'écoute le voit. */
  const pastille = (pid, dom) => ({ closest: sel => sel === '[data-meteo-p]' ? { dataset: { meteoP: pid } }
    : sel === '[data-meteo-dom]' ? { dataset: { meteoDom: dom } } : null });
  const ligne = pid => ({ closest: sel => sel === '[data-meteo-p]' ? { dataset: { meteoP: pid } } : null });

  t('ISS-132 : chaque pastille est cliquable et porte son domaine', () => {
    const g = charge();
    const h = g.meteoHtml(g.meteoElements());
    for (const d of ['sec', 'act', 'eco', 'def']) assert.ok(h.includes(`data-meteo-dom="${d}"`), d);
    assert.ok(!/data-launch|data-go=|href=/.test(h), 'lecture seule : rien ne mène au jeu');
  });

  t('ISS-132 : une pastille orange ou rouge ouvre la carte qui répond, filtrée sur la planète', () => {
    const g = charge('empire');
    g.click('meteo', pastille('mere', 'act'));
    assert.equal(g.racine().dataset.page, 'today', 'Aujourd\'hui');
    assert.equal(g.cardTabs.today, 'maintenant', 'la file vide est servie par Maintenant');
    assert.equal(g.meteoFiltre() && g.meteoFiltre().id, 'mere', 'filtrée sur la planète');
    assert.equal(g.el('meteoFiltre').hidden, false, 'la puce le dit');
    g.click('meteo', pastille('colo', 'eco'));
    /* ENH-419 : plus d'onglet Ressources en trop. Le chantier que le plan lance
       sur la colonie sert son plafond (la dépense est la réponse) : Maintenant. */
    assert.equal(g.cardTabs.today, 'maintenant', 'un stockage bientôt plein que le plan sert : Maintenant');
    assert.equal(g.meteoFiltre().id, 'colo');
  });

  t('ISS-132 : la carte suit la cause la plus grave du domaine', () => {
    const g = charge();
    const plan = { constats: [{ pid: 'p', regle: 'SERVIE', servi: true }, { pid: 'p', regle: 'LIBRE' }] };
    const d = (elems, dom) => g.meteoDestination(elems, 'p', dom, plan);
    const e = (dom, niveau, regle) => ({ pid: 'p', dom, niveau, regle, txt: '' });
    assert.deepEqual(d([e('act', 'important', 'SERVIE'), e('act', 'critique', 'LIBRE')], 'act'), { vue: 'today', carte: 'alertes' }, 'le critique d\'abord');
    assert.deepEqual(d([e('act', 'critique', 'SERVIE')], 'act'), { vue: 'today', carte: 'maintenant' });
    // ENH-419 : plus d'onglet Ressources en trop ; un plafond sans geste connu se lit dans Conseils
    assert.deepEqual(d([e('eco', 'important', 'RES_STORAGE_FULL')], 'eco'), { vue: 'today', carte: 'alertes' });
    assert.deepEqual(d([e('eco', 'important')], 'eco'), { vue: 'today', carte: 'alertes' }, 'une alerte hors règle');
    assert.deepEqual(d([e('sec', 'critique')], 'sec'), { vue: 'today', carte: 'attaque' });
    assert.deepEqual(d([e('def', 'important')], 'def'), { vue: 'defense' });
    assert.equal(d([e('eco', 'conseil', 'LIBRE')], 'eco'), null, 'un simple conseil ne colore pas : nulle part où aller');
    assert.equal(d([e('act', 'critique', 'LIBRE')], 'eco'), null, 'un autre domaine ne compte pas');
  });

  t('ISS-132 : une pastille verte dit « rien à faire ici » et ne bouge rien', () => {
    const g = charge('empire');
    g.click('meteo', pastille('colo', 'sec'));
    assert.match(g.el('toast').textContent, /Colonie.*Sécurité : rien à faire ici/);
    assert.equal(g.racine().dataset.page, 'empire', 'on reste où l\'on est');
    assert.equal(g.meteoFiltre(), null, 'aucun filtre');
  });

  t('ISS-132 : le filtre disparaît quand on quitte sa page, Réglages compris', () => {
    const g = charge('empire');
    g.click('meteo', pastille('mere', 'act'));
    assert.ok(g.meteoFiltre());
    g.allerOnglet('settings');
    assert.equal(g.meteoFiltre(), null);
    assert.equal(g.el('meteoFiltre').hidden, true, 'la puce s\'en va');
    assert.ok(g.meteoVoit({ p: 0 }) && g.meteoVoit({ p: 1 }), 'toutes les cartes');
    g.allerOnglet('today');
    assert.equal(g.meteoFiltre(), null, 'revenir sur la page ne le ranime pas');
    // le clic sur le nom filtre la page où l'on est, et seulement elle
    g.click('meteo', ligne('colo'));
    assert.equal(g.meteoFiltre().id, 'colo');
    g.allerOnglet('empire');
    assert.equal(g.meteoFiltre(), null);
  });

  t('ISS-132 : la page Défense ne montre que la planète filtrée', () => {
    const g = charge('defense');
    const avant = lu(g.VIEWS.defense());
    assert.ok(/Planète mère/.test(avant) && /Colonie/.test(avant), 'sans filtre, les deux');
    g.click('meteo', ligne('colo'));
    const h = lu(g.VIEWS.defense());
    assert.ok(/Colonie/.test(h) && !/Planète mère/.test(h), h.slice(0, 300));
  });
};
