/* ENH-454 : les cases du profil portent des points, et remplacent les menus
   « Place de la recherche » et « Place des formes de vie ». Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'poidsCat', 'pointsDe', 'placeProfil', 'lfMode', 'researchMode', 'profilFocusHtml', 'PROFILS', 'simulateDay'];
  const charge = (profil, day) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (profil) s.profil = Object.assign({ style: 'mineur', classe: '', activite: 'actif', focus: [], set: true }, profil);
    if (day) Object.assign(s.day, day);
    return loadApp(s, SOIR, W);
  };

  t('ENH-454 : les points d\'une case cochée remplacent le +2', () => {
    const g = charge({ focus: ['recherche'], points: { recherche: 1 } });
    assert.equal(g.poidsCat('techeco'), 1, 'un point');
    assert.equal(g.poidsCat('techdef'), 1, 'les deux catégories de la case');
    const d = charge({ focus: ['expo'], points: {} });
    assert.equal(d.poidsCat('expo'), 3, 'sans points réglés : le poids du style + 2, comme avant');
  });

  t('ENH-454 : la case Formes de vie décide de leur place dans le plan', () => {
    assert.equal(charge({ focus: [], points: {} }).lfMode(), 'off', 'décochée : le plan n\'y touche pas');
    assert.equal(charge({ focus: ['lf'], points: { lf: 1 } }).lfMode(), 'after', 'sous les mines : après les bâtiments');
    assert.equal(charge({ focus: ['lf'], points: { lf: 3 } }).lfMode(), 'first', 'au poids des mines : avant');
    assert.equal(charge(null, { lf: 'first' }).lfMode(), 'first', 'sans profil, l\'ancien réglage reste lu');
  });

  t('ENH-454 : la case Recherche décide de la place de la recherche', () => {
    assert.equal(charge({ focus: ['recherche'], points: { recherche: 2 } }).researchMode(), 'normal');
    assert.equal(charge({ focus: ['recherche'], points: { recherche: 3 } }).researchMode(), 'first');
    assert.equal(charge({ focus: [], points: {} }).researchMode(), 'normal', 'décochée : à son tour');
    assert.equal(charge(null, { research: 'first' }).researchMode(), 'first', 'sans profil, l\'ancien réglage');
  });

  t('ENH-454 : les anciens menus se traduisent une fois en points', () => {
    const a = charge({ focus: ['recherche', 'infra', 'expo'] }, { lf: 'off', research: 'normal' });
    assert.ok(!a.S.profil.focus.includes('lf'), 'formes de vie « ne pas s\'en occuper » : case décochée');
    assert.equal(a.S.profil.points.recherche, 2, 'recherche « à son tour » : juste sous les mines');
    assert.equal(a.researchMode(), 'normal', 'rien ne bouge');
    assert.equal(a.lfMode(), 'off');
    const b = charge({ focus: [] }, { lf: 'after' });
    assert.equal(b.S.profil.points.lf, 1, '« après » : 1 point');
    assert.equal(b.lfMode(), 'after');
    const c = charge({ focus: ['recherche'] }, { lf: 'first', research: 'first' });
    assert.equal(c.lfMode(), 'first');
    assert.equal(c.researchMode(), 'first');
  });

  t('ENH-454 : une case cochée montre ses trois points', () => {
    const h = charge({ focus: ['recherche'], points: { recherche: 2 } }).profilFocusHtml();
    assert.equal((h.match(/data-ppoints="recherche\|\d"/g) || []).length, 3, h);
    assert.match(h, /aria-label="Recherche \(armes et économie\) : 2 points sur 3"/);
    assert.doesNotMatch(h, /data-ppoints="expo/, 'une case décochée n\'en a pas');
    assert.match(h, /data-pfocus="lf"/, 'la case Formes de vie existe');
  });

  t('ENH-454 : des points abîmés retombent sur le défaut', () => {
    const g = charge({ focus: ['expo'], points: { expo: 9, pirate: 2, __proto__x: 1 } });
    assert.deepEqual(g.S.profil.points, {});
    assert.equal(g.pointsDe('expo'), 3);
  });
};
