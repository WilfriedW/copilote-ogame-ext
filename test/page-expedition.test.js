/* ENH-676 : Expédition est une page de la barre du haut, avec son compteur.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, lu, JOUR, flotteDExpedition }) => {
  const charge = (mod, age = 0) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.gid = String(101 + i); p.def = 0; p.stock.at = JOUR - age; });
    flotteDExpedition(s); s.tech.astro = 7;
    if (mod) mod(s);
    return loadApp(s, JOUR, ['S', 'VIEWS', 'REFRESH', 'header', 'barreHtml', 'donneesPerimees'], null, true);
  };

  t('ENH-676 : le compteur de la barre suit les envois proposés, page ouverte ou non', () => {
    const g = charge();
    g.REFRESH.today(); g.header();
    const n = +g.el('expoN').textContent;
    assert.equal(g.el('expoN').hidden, false);
    g.REFRESH.expedition(); g.header();
    const cartes = (g.html().expoBloc.match(/data-ck="expo:/g) || []).length;
    assert.ok(cartes > 0, 'préalable : une expédition à lancer');
    assert.equal(n, cartes, 'calculé depuis Plan');
    assert.equal(+g.el('expoN').textContent, cartes, 'et depuis Expédition');
  });

  t('ENH-676 : rien ne peut partir, pas de compteur', () => {
    const g = charge(s => { s.planets.forEach(p => { p.ships = {}; }); });
    g.REFRESH.today(); g.header();
    assert.equal(g.el('expoN').hidden, true);
  });

  t('ENH-676 : un relevé périmé retire les envois et le compteur, pas les réglages', () => {
    const g = charge(null, 5 * 3600e3);
    assert.ok(g.donneesPerimees().perime, 'préalable : relevé périmé');
    g.REFRESH.expedition(); g.header();
    assert.ok(!/data-prep=/.test(g.html().expoBloc), 'aucun envoi proposé');
    assert.match(lu(g.html().expoBloc), /Actualiser/);
    assert.equal(g.el('expoN').hidden, true);
    assert.match(g.VIEWS.expedition(), /data-fold="fl:expo"/);
    g.REFRESH.today(); g.header();
    assert.equal(g.el('expoN').hidden, true, 'ni depuis Plan');
  });

  t('ENH-676 : « Expédition » s\'écrit en entier dans la barre', () => {
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    assert.match(css, /nav\.tabs>button,nav\.tabs>\.plus\{flex-basis:auto\}/, 'la largeur suit le mot');
    assert.match(charge().barreHtml(), /<span class="lib">Expédition<\/span>/);
  });
};
