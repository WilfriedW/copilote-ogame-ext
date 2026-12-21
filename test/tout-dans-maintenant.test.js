/* ENH-419 : tout ce qui se fait maintenant se lit dans Maintenant. Les alertes
   à faire et les ressources au plafond qui ont un remède y rejoignent les
   cartes du plan ; Ressources en trop n'a plus d'onglet, Alertes devient
   Conseils. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['S', 'simulateDay', 'aFaire', 'surplusListe', 'conseilAFaire', 'CARTES', 'VIEWS', 'REFRESH', 'RESUMES', 'noListe', 'ignKey', 'constats'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  /* La mère déborde sans hangar et sa prochaine mine dépasse sa capacité : le
     plan lui fait monter une centrale et lance une recherche ; agrandir le
     hangar reste à faire. La colonie ne peut dépenser que sur la file des
     bâtiments, que le plan prend déjà. */
  const HANGAR = s => {
    Object.assign(s.planets[0].b, { metal: 20, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 3e5, d: 1e5, at: SOIR };
  };
  const maintenant = g => { g.VIEWS.today(); g.REFRESH.today(); return lu(g.html().tdNow || ''); };
  const ligne = (l, pid, k) => l.find(x => x.p.id === pid && x.k === k);

  t('ENH-419 : une dépense sur une file que le plan prend déjà n\'est pas proposée', () => {
    const g = charge(HANGAR);
    const plan = g.simulateDay(), brut = g.surplusListe(plan), af = g.aFaire(plan).surplus;
    // la colonie : Mine de métal sur la file des bâtiments, où le plan lance déjà un chantier
    assert.ok(ligne(brut, 'colo', 0).solutions.some(s => s.type === 'depense' && s.kind === 'b'), 'préalable : une dépense en bâtiment');
    assert.ok(plan.sessions[0].acts.some(a => a.kind === 'b' && a.p === 1), 'préalable : le plan lance un bâtiment sur la colonie');
    assert.equal(ligne(af, 'colo', 0).solutions.length, 0);
    assert.equal(ligne(af, 'colo', 0).aFaire, false, 'sans remède, rien à faire');
    // la mère, cristal : une recherche, alors que le plan en lance déjà une
    assert.ok(ligne(brut, 'mere', 1).solutions.some(s => s.kind === 't'), 'préalable : une recherche');
    assert.ok(!ligne(af, 'mere', 1).solutions.some(s => s.kind === 't'), 'une recherche à la fois');
    // la mère, métal : agrandir le hangar ne double rien
    assert.ok(ligne(af, 'mere', 0).solutions.some(s => s.type === 'hangar'), 'le hangar reste');
  });

  t('ENH-419 : un envoi de la même ressource depuis la même planète que le plan n\'est pas reproposé', () => {
    const g = charge(s => { s.settings.convoiMin = 0; s.planets[0].stock = { m: 5e5, c: 0, d: 2e5, at: SOIR }; s.planets[1].stock = { m: 0, c: 3e5, d: 0, at: SOIR }; s.planets[1].ships = { lc: 20 }; });
    const plan = g.simulateDay();
    assert.ok(plan.sessions[0].acts.some(a => a.kind === 'transfer' && a.p === 1 && a.res[1] > 0), 'préalable : le plan rapatrie le cristal de la colonie');
    assert.ok(ligne(g.surplusListe(plan), 'colo', 1).solutions.some(s => s.type === 'transfert'), 'préalable : un transfert proposé');
    assert.ok(!ligne(g.aFaire(plan).surplus, 'colo', 1).solutions.some(s => s.type === 'transfert'));
  });

  t('ENH-419 : un plafond avec remède et les alertes à faire sont à faire, sous leur planète, comptés', () => {
    const g = charge(HANGAR), h = pagePlan(g), alertes = g.aFaire(g.simulateDay()).alertes.filter(l => l.aFaire);
    assert.ok(alertes.length, 'préalable : des alertes à faire');
    const s = h.section('Planète mère', 'afaire');
    for (const l of alertes.filter(l => l.pid === 'mere')) assert.ok(s.includes(`data-ign="${g.ignKey(l)}"`), l.what);
    assert.match(s, /Métal au plafond/);
    assert.match(s, /Agrandir/);
    for (const l of alertes) assert.equal(h.tout.split(`data-ign="${g.ignKey(l)}"`).length, 2, l.what + ' : une seule fois');
  });

  t('ENH-419 : dans Maintenant, une alerte ou un plafond se refuse par « Non », plus par « Ignorer »', () => {
    const h = maintenant(charge(HANGAR));
    assert.ok(!/>Ignorer</.test(h), 'plus d\'Ignorer dans Maintenant');
    assert.match(h, /data-ign="RES_STORAGE_FULL\|[^"]+"[^>]*>Non</);
  });

  t('ENH-419 : la nuit, rien ne se lance : ce qui se ferait descend dans Conseils', () => {
    const g = charge(s => { HANGAR(s); s.day.night = true; }), h = pagePlan(g);
    assert.ok(!/au plafond/.test(h.partout('afaire')), 'rien à faire');
    const faire = g.aFaire(g.simulateDay()).alertes.filter(l => l.aFaire);
    assert.ok(faire.length, 'préalable : des alertes qui se feraient');
    for (const l of faire) assert.ok(!h.partout('afaire').includes(g.ignKey(l)) && h.partout('conseils').includes(g.ignKey(l)), l.what + ' : dans Conseils');
    assert.match(lu(h.section('Planète mère', 'conseils')), /Métal au plafond/);
  });

  t('ENH-419 : une alerte refusée quitte Maintenant, se lit dans De côté et s\'y remet', () => {
    const g = charge(HANGAR);
    const l = g.aFaire(g.simulateDay()).alertes.find(x => x.aFaire && x.regle);
    assert.ok(l, 'préalable : une alerte à faire');
    const cle = g.ignKey(l);
    g.S.daily.ign = { [cle]: SOIR };
    const signe = `data-ign="${cle}"`;
    assert.ok(!maintenant(g).includes(signe), 'plus dans À faire');
    const cote = lu(g.html().tdCote || '');
    assert.match(cote, /Mis de côté <span class="note">1</, 'Mis de côté la compte');
    assert.ok(cote.includes(l.what) && cote.includes(`data-ignone="${cle}"`), 'nommée, avec Remettre : ' + cote);
    g.click('view', { closest: sel => (sel === '[data-ignone]' ? { dataset: { ignone: cle } } : null) });
    assert.ok(!(cle in (g.S.daily.ign || {})), 'Remettre la rend');
    assert.ok(maintenant(g).includes(signe), 'de retour dans À faire');
  });

  t('ENH-419 : « Attendre que la population monte » n\'est pas une action', () => {
    const g = charge();
    const l = { niveau: 'important', pid: 'mere', action: 'Attendre que la population monte', vars: { attendre: true } };
    assert.equal(g.conseilAFaire(l), false);
    assert.equal(g.conseilAFaire(Object.assign({}, l, { action: 'Ferme hydroponique', vars: {} })), true, 'un bâtiment à monter, si');
  });
};
