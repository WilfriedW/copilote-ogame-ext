/* ENH-485 : Empire › Planètes et Recherche / Cibles › Cibles par planète
   montrent une planète à la fois, celle choisie pour tout le panneau.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'poseChoixPlanete'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const lignes = (h, cle) => [...h.matchAll(new RegExp(`<details class="card ligne[^"]*"([^>]*)>\\s*<summary data-fold="${cle}:([^"]+)"`, 'g'))]
    .map(m => ({ id: m[2], cache: /\shidden\b/.test(m[1]), ouvert: /\sopen\b/.test(m[1]) }));

  for (const [vue, cle] of [['planets', 'pl'], ['niveaux', 'cib']])
    t(`ENH-485 : ${vue}, une planète à la fois, la même partout`, () => {
      const g = charge(), id = g.S.planets[1].id;
      g.poseChoixPlanete(id);
      const ids = new Set(g.S.planets.map(p => p.id));
      const h = g.VIEWS[vue](), ls = lignes(h, cle).filter(l => ids.has(l.id)); // Empire garde sa ligne « total »
      assert.match(h, /<div class="defnav">/, 'la ligne ‹ planète ▾ ›');
      assert.deepEqual(ls.filter(l => !l.cache).map(l => l.id), [id], 'seule la planète choisie se voit');
      assert.ok(ls.find(l => l.id === id).ouvert, 'ouverte');
      assert.equal(ls.length, g.S.planets.length, 'les autres restent écrites (REFRESH les remplit)');
      assert.ok(!h.includes(`data-plier="${cle}"`), 'pas de Tout ouvrir pour une planète');
      g.poseChoixPlanete('');
      const t2 = g.VIEWS[vue]();
      assert.ok(lignes(t2, cle).filter(l => ids.has(l.id)).every(l => !l.cache) && t2.includes(`data-plier="${cle}"`), '« Toutes les planètes »');
    });
};
