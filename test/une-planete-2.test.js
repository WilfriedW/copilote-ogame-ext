/* ENH-484 : Conseils, Prévu et le plan de la nuit montrent une planète à la
   fois, celle choisie pour tout le panneau. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'poseChoixPlanete', 'prevuHtml'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const html = g => { g.VIEWS.today(); g.REFRESH.today(); return g.html(); };
  const lignes = (h, cle) => [...h.matchAll(new RegExp(`<details class="card ligne[^"]*"([^>]*)>\\s*<summary data-fold="${cle}:([^"]+)"`, 'g'))]
    .map(m => ({ id: m[2], cache: /\shidden\b/.test(m[1]), ouvert: /\sopen\b/.test(m[1]) }));
  const visibles = (h, cle) => lignes(h, cle).filter(l => !l.cache).map(l => l.id);

  for (const [bloc, cle] of [['tdAlerts', 'conseils'], ['tdSecu', 'nuit']])
    t(`ENH-484 : ${cle}, une planète à la fois, la même partout`, () => {
      const g = charge(), id = g.S.planets[1].id;
      g.poseChoixPlanete(id);
      const h = html(g)[bloc];
      assert.match(h, /<div class="defnav">/, 'la ligne ‹ planète ▾ ›');
      assert.deepEqual(visibles(h, cle), [id], 'seule la planète choisie se voit');
      assert.ok(lignes(h, cle).find(l => l.id === id).ouvert, 'ouverte');
      assert.equal(lignes(h, cle).length, g.S.planets.length, 'les autres restent écrites');
      g.poseChoixPlanete('');
      assert.deepEqual(visibles(html(g)[bloc], cle), g.S.planets.map(p => p.id), '« Toutes les planètes »');
    });

  t('ENH-484 : le plan de la nuit cercle une planète qui a à se mettre à l\'abri', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', 'aujourdhui.js'), 'utf8');
    assert.match(src, /return \{ok:!x\.transport, txt:x\.transport \? `à mettre à l'abri`/);
  });

  t('ENH-484 : Prévu ne montre que les cibles de la planète choisie', () => {
    const g = charge(s => { s.prio = [{ pid: s.planets[0].id, kind: 'b', k: 'metal', lvl: (s.planets[0].b.metal || 0) + 1 },
      { pid: s.planets[1].id, kind: 'b', k: 'metal', lvl: (s.planets[1].b.metal || 0) + 1 }]; });
    const id = g.S.planets[1].id;
    g.poseChoixPlanete(id);
    const h = g.prevuHtml();
    const vis = [...h.matchAll(/<details class="card ligne[^"]*"([^>]*)>\s*<summary data-fold="prevu-b-metal:([^"]+)"/g)].filter(m => !/\shidden\b/.test(m[1])).map(m => m[2]);
    assert.match(h, /<div class="defnav">/, 'la ligne ‹ planète ▾ ›');
    assert.deepEqual(vis, [id], 'seule la cible de la planète choisie se voit : ' + h.slice(0, 300));
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', 'prevu.js'), 'utf8');
    assert.match(src, /ensuiteHtml\(ensuite, choisie\)/, '« Ensuite » suit la planète');
  });
};
