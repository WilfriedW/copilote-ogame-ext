/* Conseils actionnables : une file vide ou un labo à l'arrêt que rien ne
   remplit dit sur sa ligne, sans ouvrir le ⓘ, ce qu'il attend, la ressource
   qui manque et l'heure. Demande de Wilfried (2026-12-17) : « ce soit lié
   avec le fait qu'on attende telle ou telle ressource pour telle recherche ».
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'simulateDay', 'conseilsHtml', 'conseilLignes', 'attenteDe', 'fileEnAttente'];
  /** La colonie, file vide, vise un chantier qu'elle ne paie pas ; aucun
      transporteur dans l'empire : rien ne la remplit. */
  const empire = modifier => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; p.ships = {}; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[0].stock = { m: 300000, c: 200000, d: 50000, at: SOIR };
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const fileVide = (g, plan) => g.conseilLignes(plan).find(c => c.regle === 'INST_QUEUE_EMPTY' && c.pid === 'colo');

  t('ENH-606 : la file vide nomme le chantier attendu, ce qui manque et l\'heure', () => {
    const g = empire();
    const plan = g.simulateDay(), l = fileVide(g, plan);
    assert.ok(l && l.chantier, 'le constat garde le chantier attendu');
    const a = g.attenteDe(l);
    assert.ok(a, 'une attente');
    assert.equal(a.quoi, l.chantier.what);
    assert.ok(a.manque.some(x => x > 0), 'au moins une ressource manque : ' + a.manque);
    a.manque.forEach((x, j) => assert.ok(x >= 0 && x <= l.chantier.cost[j], 'jamais plus que le prix'));
    assert.ok(a.quand, 'l\'heure où il sera payable');
  });

  t('ENH-606 : la ligne le dit en clair, hors du ⓘ', () => {
    const g = empire();
    const plan = g.simulateDay(), l = fileVide(g, plan);
    const h = lu(g.conseilsHtml(plan));
    const visible = h.replace(/<div class="why[\s\S]*?<\/div>/g, '');
    assert.ok(visible.includes(`attend ${l.chantier.what}`), visible.slice(0, 1500));
    assert.match(visible, /manque (Métal|Cristal|Deutérium) /);
    assert.ok(visible.includes(`vers ${l.vars.attente}`));
  });

  t('ENH-606 : un seul bloc par planète pour ses files à l\'arrêt', () => {
    const g = empire();
    const plan = g.simulateDay();
    const files = g.conseilLignes(plan).filter(x => x.pid === 'colo' && g.fileEnAttente(x));
    assert.ok(files.length >= 1, 'préalable : une file à l\'arrêt');
    const h = lu(g.conseilsHtml(plan));
    const lignes = h.split('<div class="files-arret">').slice(1).map(x => x.split('</ul></div>')[0]);
    assert.equal(lignes.length, 1, 'un seul bloc pour la colonie');
    assert.equal((lignes[0].match(/<li/g) || []).length, files.length, 'une ligne par file');
    assert.equal(h.split('<div class="files-arret">').length - 1, 1, 'pas d\'autre bloc');
  });

  t('ENH-606 : « Voir la carte » mène au convoi de Maintenant qui va vers la planète', () => {
    const g = empire();
    const plan = g.simulateDay();
    const colo = g.S.planets[1];
    const acts = [{kind:'transfer', p:0, dest:colo.coords, res:[1, 0, 0], what:'Transporter'}];
    const sans = lu(g.conseilsHtml(plan));
    assert.ok(!/data-voir=/.test(sans), 'rien à voir sans carte');
    const avec = lu(g.conseilsHtml(plan, {maint:{acts, missions:[]}}));
    assert.match(avec, /data-voir="transfer:mere:1:142:6"/);
  });

  t('ENH-606 : « Voir la carte » choisit la planète de la carte et ouvre Maintenant', () => {
    const g = loadApp(fixtureState(), SOIR, ['montreCarte', 'choixPlaneteBrut', 'cardTabs']);
    g.cardTabs.today = 'conseils';
    g.montreCarte('transfer:mere:1:142:6', 'mere');
    assert.equal(g.choixPlaneteBrut(), 'mere');
    assert.equal(g.cardTabs.today, 'maintenant');
  });

  t('ENH-606 : une ligne sans chantier attendu ne dit rien de plus', () => {
    const g = empire();
    assert.equal(g.attenteDe({ what: 'x', vars: {} }), null);
    assert.equal(g.attenteDe(null), null);
  });
};
