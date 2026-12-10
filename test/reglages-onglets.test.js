/* ENH-462 et ISS-463 : Réglages en quatre onglets à cartes repliables, le
   profil séparé de la journée, la défense réglée dans son onglet, plus de
   bascule de mode nuit en double. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'CARTES', 'renvoiCible'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.profil = { style: 'mineur', classe: '', activite: 'actif', focus: [], points: {}, set: true };
    return loadApp(s, SOIR, W);
  };
  const groupe = (h, id) => h.split(`data-carte="${id}">`)[1].split('<div class="carte"')[0];
  const carte = (h, cle) => { const i = h.indexOf(`data-fold="reg:${cle}"`); assert.ok(i > 0, cle); return h.slice(i, h.indexOf('</details>', i)); };

  t('ENH-462 : Réglages = Mon jeu, Affichage, Moteur, Données', () => {
    const g = charge();
    assert.deepEqual(g.CARTES.settings.map(c => c.cardId), ['jeu', 'affichage', 'moteur', 'donnees']);
  });

  t('ENH-462 : chaque carte des Réglages se plie', () => {
    const h = charge().VIEWS.settings();
    assert.ok(!/<div class="card"><h2>/.test(h), 'plus de carte à titre fixe');
    for (const cle of ['profil', 'journee', 'fdv', 'bonus', 'energie', 'allure', 'affichage', 'page', 'releve', 'sauvegarde', 'version'])
      assert.match(h, new RegExp(`<details class="card pliable"[^>]*><summary data-fold="reg:${cle}"`), cle);
    assert.deepEqual([...groupe(h, 'jeu').matchAll(/data-fold="reg:([a-z]+)"/g)].map(m => m[1]), ['profil', 'journee', 'fdv', 'bonus', 'energie']);
  });

  t('ENH-462 : le profil d\'un côté, la journée de l\'autre', () => {
    const h = charge().VIEWS.settings();
    const pr = carte(h, 'profil'), j = carte(h, 'journee');
    assert.match(pr, /data-pniv=/); assert.doesNotMatch(pr, /data-day=/, 'aucune heure dans le profil');
    for (const x of ['data-day="interval"', 'data-day="nightStart"', 'data-day="nuitAuto"'])
      assert.ok(j.includes(x), x);
    assert.ok(!h.includes('data-secu-vault') && !h.includes('data-abri-heures'), 'la mise à l\'abri a quitté les Réglages');
  });

  t('ISS-463 : plus de bascule « Mise à l\'abri (nuit, absence) », le bouton 🌙 suffit', () => {
    const h = charge().VIEWS.settings();
    assert.ok(!h.includes('data-day="night"') && !h.includes('Mise à l\'abri (nuit, absence)'));
  });

  t('ENH-462 : le modèle de défense se règle dans l\'onglet Défense', () => {
    const g = charge(), d = g.VIEWS.defense(), h = g.VIEWS.settings();
    const tete = d.slice(0, d.indexOf('data-plier'));
    assert.match(tete, /data-defpick="[a-z]+"(?! data-dp)/, 'le sélecteur de l\'empire');
    assert.match(tete, /id="sDefP" data-def="palier"/, 'le palier');
    assert.match(tete, /id="sDefD" data-def="duree"/, 'la durée max');
    assert.ok(!d.includes('data-goto="settings:defense"'), 'plus de renvoi vers les Réglages');
    assert.ok(!h.includes('id="sDefP"'), 'et les Réglages ne le portent plus');
    const abri = d.slice(d.indexOf('data-fold="def:abri"'), d.indexOf('data-plier'));
    for (const x of ['data-secu-vault', 'data-secu-jour', 'data-abri-heures']) assert.ok(abri.includes(x), 'Défense porte la mise à l\'abri : ' + x);
    assert.equal(g.renvoiCible('Réglages', 'Défense'), 'defense');
    assert.equal(g.renvoiCible('Réglages', 'Sécurité'), 'defense');
    assert.equal(g.renvoiCible('Réglages', 'Ma journée'), 'settings:jeu');
  });
};
