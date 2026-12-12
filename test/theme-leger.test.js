/* ENH-534 : un thème sans effets, point de comparaison pour savoir si le CSS
   des autres thèmes ralentit le panneau. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const fs = require('fs'), path = require('path');
  const css = fs.readFileSync(path.join(__dirname, '..', 'panel.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const regles = [...css.matchAll(/([^{}]*data-skin=leger[^{}]*)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), decl: m[2] }));

  t('Léger : proposé dans le menu Thème des Réglages', () => {
    const g = loadApp(fixtureState(), SOIR, ['HABILLAGES']);
    assert.ok(g.HABILLAGES.leger, 'leger dans HABILLAGES');
    assert.match(g.HABILLAGES.leger, /Léger/);
  });

  t('Léger : une règle sur tout élément coupe ombre, flou, filtre, transition et animation', () => {
    const tout = regles.find(r => /:root\[data-skin=leger\] \*/.test(r.sel) && /::before/.test(r.sel) && /::after/.test(r.sel));
    assert.ok(tout, 'règle universelle');
    for (const p of ['box-shadow', 'text-shadow', 'filter', 'backdrop-filter', 'transition', 'animation'])
      assert.match(tout.decl, new RegExp(`(^|;|\\s)${p}:none!important`), p);
  });

  t('Léger : aucune de ses règles ne pose un dégradé, une ombre ou un mouvement', () => {
    assert.ok(regles.length >= 3, 'préalable : des règles Léger');
    for (const r of regles)
      assert.ok(!/gradient|blur\(|transform|clip-path|(shadow|filter|transition|animation)\s*:\s*(?!none)/.test(r.decl), r.sel);
  });

  t('Léger : couleurs des planètes et des ressources celles de Relief (aucune redéfinie)', () => {
    for (const r of regles) assert.ok(!/--(p\d|metal|crystal|deut|energy|bg|fg|surface[\w-]*)\s*:/.test(r.decl), r.sel);
  });
};
