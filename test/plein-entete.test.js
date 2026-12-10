/* Ressource presque pleine montrée dans l'en-tête d'une ligne de planète,
   aux seuils d'Empire (RES_STORAGE_FULL avertir / seuil). Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'pleinResume', 'lignePlanete', 'production', 'regleParam'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    return loadApp(s, SOIR, W);
  };
  // Pose le deut de la planète à `taux` de sa capacité, métal et cristal vides.
  const remplit = (g, p, taux) => {
    const cap = g.production(p).cap;
    p.stock.m = 0; p.stock.c = 0; p.stock.d = Math.floor(cap[2] * taux);
  };

  t('Plein dans l\'en-tête : deut au-dessus du seuil d\'avertissement = « D xx % » orange', () => {
    const g = charge(), p = g.S.planets[0];
    const av = g.regleParam('RES_STORAGE_FULL', 'avertir', 0.9), pl = g.regleParam('RES_STORAGE_FULL', 'seuil', 0.98);
    remplit(g, p, (av + pl) / 2);
    const h = g.pleinResume(p);
    assert.match(h, /class="pl-plein st-warn"[^>]*>D \d+ %<\/span>/);
    assert.doesNotMatch(h, />[MC] \d+ %/, 'métal et cristal vides ne montent pas');
  });

  t('Plein dans l\'en-tête : au seuil de plein = rouge', () => {
    const g = charge(), p = g.S.planets[0];
    remplit(g, p, 0.995);
    assert.match(g.pleinResume(p), /class="pl-plein st-bad"[^>]*>D 99 %/);
  });

  t('Plein dans l\'en-tête : sous le seuil, rien ; et la ligne de planète le porte', () => {
    const g = charge(), p = g.S.planets[0];
    remplit(g, p, 0.5);
    assert.equal(g.pleinResume(p), '');
    remplit(g, p, 0.995);
    const h = g.lignePlanete({ p, cle: 'x', corps: '<p>c</p>', resume: 'r' });
    assert.match(h, /<summary[^>]*>[\s\S]*class="pl-pleins"[\s\S]*<\/summary>/);
  });
};
