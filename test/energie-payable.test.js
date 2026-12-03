/* ISS-350 : alerte « Rétablir l'énergie » : la solution nommée se paie sur le stock.
   Sur HQ 88 4, la carte disait « Centrale de fusion 16 · Ouvrir » et comptait
   une chose à faire, alors que le jeu répondait « Pas assez de ressources » :
   le deutérium manquait. La moins chère par point d'énergie n'était pas
   payable, la solaire non plus. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'planetAlerts', 'energyOptions', 'conseilAFaire', 'conseilUrl', 'stockNow'];
  /** La mère de la fixture tourne à 82 % ; on règle son stock. */
  const charge = (stock, mod) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.host = 's1-fr.ogame.gameforge.com'; s.planets[0].gid = '101';
    Object.assign(s.planets[0].stock, stock);
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const energie = g => {
    const a = g.planetAlerts(g.S.planets[0]).find(x => /^Rétablir l'énergie/.test(x.what));
    assert.ok(a, 'préalable : la mère manque d\'énergie');
    return a.c;
  };

  t('énergie : la moins chère impayable cède la place à une option payable', () => {
    /* Assez de cristal pour la fusion 1 (360), pas pour la solaire 15 (8 759). */
    const g = charge({ m: 120000, c: 5000, d: 18000 });
    const c = energie(g);
    assert.match(c.action, /^Centrale de fusion 1$/, c.action);
    assert.deepEqual(c.cost, [900, 360, 180], 'le prix du niveau que le bouton ouvre');
    assert.ok(g.conseilAFaire(c), 'payable : la ligne compte');
    assert.match(c.why, /Payable maintenant : Centrale de fusion/, c.why);
    assert.match(c.why, /pas encore payable : Centrale solaire 16/, c.why);
    assert.match(g.conseilUrl(c) || '', /openTech=12\b/, 'Ouvrir mène à la case de la fusion : ' + g.conseilUrl(c));
  });

  t('énergie : rien de payable, la ligne dit ce qui manque et ne compte pas', () => {
    const g = charge({ m: 120000, c: 100, d: 0 });
    const c = energie(g);
    assert.equal(c.niveau, 'critique', 'l\'état reste critique : les mines tournent au ralenti');
    assert.match(c.action, /^Centrale solaire 15$/, c.action);
    assert.ok(c.cost && c.cost[1] > 100, 'le prix est connu : ' + JSON.stringify(c.cost));
    assert.ok(!g.conseilAFaire(c), 'rien à lancer maintenant : hors compte');
    assert.match(c.why, /Rien n'est payable ici : Centrale solaire 15 demande encore [\d\s\u202f]+ de cristal, soit .+ de production ici\./, c.why);
  });

  t('énergie : la plus avantageuse et payable garde son texte', () => {
    const g = charge({ m: 120000, c: 60000, d: 18000 });
    const c = energie(g);
    assert.match(c.action, /^Centrale solaire 15$/, c.action);
    assert.ok(g.conseilAFaire(c), 'payable : la ligne compte');
    assert.match(c.why, /Le moins cher par point d'énergie : Centrale solaire 16/, c.why);
  });

  t('énergie : la fusion dit ce qu\'elle brûle, jamais un nombre négatif', () => {
    /* Un gros synthétiseur bridé : remis à plein, il rend plus que la fusion
       ne brûle, et l'écart de production passait sous zéro. */
    const g = charge({ m: 1e7, c: 1e7, d: 1e7 }, s => Object.assign(s.planets[0].b, { deut: 22 }));
    const fus = g.energyOptions(g.S.planets[0]).find(o => o.kind === 'fusion');
    assert.ok(fus, 'préalable : la fusion est proposée');
    assert.match(fus.note, /brûle [\d\s\u202f]+ de deutérium/, fus.note);
  });
};
