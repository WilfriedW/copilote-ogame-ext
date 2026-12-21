/* Conseils actionnables : une file vide ou un labo à l'arrêt que rien ne
   remplit dit sur sa ligne, sans ouvrir le ⓘ, ce qu'il attend, la ressource
   qui manque et l'heure. Demande de Wilfried (2026-12-17) : « ce soit lié
   avec le fait qu'on attende telle ou telle ressource pour telle recherche ».
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['VIEWS', 'REFRESH', 'S', 'simulateDay', 'conseilLignes', 'attenteDe'];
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

  t('ENH-606 : l\'attente le dit en clair sous sa planète, hors du ⓘ', () => {
    const g = empire();
    const l = fileVide(g, g.simulateDay()), h = lu(pagePlan(g).section('Colonie', 'attente'));
    const visible = h.replace(/<div class="why[\s\S]*?<\/div>/g, ''), nom = l.chantier.what.replace(/\s*\(prix.*$/, '');
    assert.ok(visible.includes(`<b>${nom}</b>`), visible.slice(0, 1500));
    assert.match(visible, /manque (Métal|Cristal|Deutérium) /);
    assert.match(visible, /class="c-ech">[^<]*\d\d:\d\d/, 'et l\'heure');
  });

  t('ENH-678 : un chantier attendu ne se lit qu\'une fois, En attente', () => {
    const g = empire(), h = pagePlan(g), pl = h.planete('Colonie');
    const noms = [...h.section('Colonie', 'attente').matchAll(/<li class="wait">.*?<b>([^<]+)<\/b>/g)].map(m => m[1]);
    assert.ok(noms.length >= 1, 'préalable : une attente');
    assert.equal(new Set(noms).size, noms.length, noms.join(' | '));
    assert.ok(!/File de construction vide/.test(pl), 'la file vide ne se redit pas dans Conseils');
  });

  t('ENH-606 : une ligne sans chantier attendu ne dit rien de plus', () => {
    const g = empire();
    assert.equal(g.attenteDe({ what: 'x', vars: {} }), null);
    assert.equal(g.attenteDe(null), null);
  });
};
