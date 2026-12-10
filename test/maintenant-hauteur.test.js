/* Demande de Wilfried (2026-12-02) : Tes priorités se replie comme les autres
   volets, et le menu « Afficher » de Maintenant rejoint la barre « Tout
   ouvrir / Tout fermer » pour gagner une ligne. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const fs = require('fs'), path = require('path');
  const charge = modifier => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, ['S', 'VIEWS', 'REFRESH', 'plierTout', 'poseChoixPlanete']);
  };

  /* En onglets, le premier volet d'un bloc a un titre inerte (ISS-266) : Tes
     priorités, premier volet de #tdPrios, perdait ainsi son − / +. */
  t('Tes priorités : le titre reste cliquable et porte − / + en mode onglets', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'panel.css'), 'utf8');
    assert.match(css, /\.en-onglets>\.carte>div>details\.card\.pliable>summary/, 'le titre du volet pliable d\'un bloc');
    assert.match(css, /\.en-onglets>\.carte>div>details\.card\.pliable>summary\{pointer-events:auto/, 'cliquable');
    assert.match(css, /\.en-onglets>\.carte>div>details\.card\.pliable>summary::after\{content:"\+"\}/, 'le +');
    assert.match(css, /\.en-onglets>\.carte>div>details\.card\.pliable\[open\]>summary::after\{content:"–"\}/, 'le −');
    const g = charge(s => { s.prio = [{ pid: s.planets[0].id, kind: 'b', k: 'metal', lvl: (s.planets[0].b.metal || 0) + 2 }]; });
    g.VIEWS.today(); g.REFRESH.today();
    assert.match(g.html().tdPrios || '', /<details class="card pliable"[^>]*><summary data-fold="prios">/, 'le volet est pliable et retient son état');
  });

  /* ENH-399 (accord de Wilfried) : le menu « Afficher » est retiré avec la
     limite ; reste la barre Tout ouvrir / Tout fermer, sans ligne à part. */
  t('Maintenant : plus de menu « Afficher », Tout ouvrir / Tout fermer reste', () => {
    const g = charge();
    const v = g.VIEWS.today();
    assert.ok(!/data-cartes=/.test(v), 'plus de ligne à part au-dessus de la liste');
    g.poseChoixPlanete(''); // ENH-483 (accord de Wilfried) : la barre vient avec « Toutes les planètes »
    g.REFRESH.today();
    const h = lu(g.html().tdNow || '');
    const barre = (h.match(/<div class="row plier-tout">[\s\S]*?<\/div>/) || [''])[0];
    assert.ok(!/data-cartes=/.test(h), 'plus de menu « Afficher »');
    assert.match(barre, /data-plier="maintenant" data-sens="open">Tout ouvrir/);
  });

  t('plierTout : sous deux lignes, le menu reste seul sur sa ligne', () => {
    const g = charge();
    assert.equal(g.plierTout('surplus', 1), '', 'sans menu, rien');
    const h = g.plierTout('maintenant', 1, '<label class="cartes-menu">M</label>');
    assert.match(h, /plier-tout[\s\S]*cartes-menu/);
    assert.ok(!/data-plier/.test(h), 'pas de boutons pour une ligne');
  });
};
