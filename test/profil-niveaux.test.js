/* ENH-459, ENH-460, ENH-461 : les cases du profil se règlent d'un niveau
   (Non · Un peu · Oui · À fond), Expéditions et Défense n'en sont plus, et
   deux menus du plan du jour sont partis. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'poidsCat', 'poseNiveau', 'niveauPose', 'niveauDuStyle', 'profilFocusHtml', 'profilLigne', 'PROFILS', 'VIEWS', 'livraisonMode', 'researchMode'];
  const charge = (profil, day) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (profil !== null) s.profil = Object.assign({ style: 'mineur', classe: '', activite: 'actif', focus: [], points: {}, set: true }, profil);
    if (day) Object.assign(s.day, day);
    return loadApp(s, SOIR, W);
  };

  t('ENH-459 : une ligne par case, un curseur à quatre crans, aucune case à cocher', () => {
    const h = charge({ focus: ['recherche'], points: { recherche: 2 } }).profilFocusHtml();
    assert.doesNotMatch(h, /type="checkbox"|●|○/, 'ni case ni rond');
    for (const k of ['mines', 'recherche', 'lf'])
      assert.match(h, new RegExp(`type="range" min="0" max="3" step="1" value="\\d" data-pniv="${k}"`), k);
    assert.match(h, /value="2" data-pniv="recherche"/, 'le niveau posé est sur le curseur');
    assert.match(h, /Recherche \(armes et économie\) <b class="niv-v">Oui<\/b>/, 'et nommé');
    assert.match(h, /value="3" data-pniv="mines"/, 'sans réglage, le curseur est sur le cran du style');
  });

  t('ENH-459 : poser un niveau, revenir au cran du style rend la case au style', () => {
    const g = charge();
    assert.ok(g.poseNiveau('combat', 2));
    assert.equal(g.poidsCat('combat'), 2, 'posé : la flotte de combat d\'un mineur monte à 2');
    assert.equal(g.niveauPose('combat'), 2);
    g.poseNiveau('combat', 0);
    assert.equal(g.niveauPose('combat'), null, 'sur le cran du style : la case suit le style');
    assert.equal(g.poidsCat('combat'), 0, 'et le poids du style revient');
    g.poseNiveau('recherche', 3);
    assert.equal(g.niveauPose('recherche'), 3, 'la recherche se pose toujours, elle décide d\'une place');
  });

  t('ENH-459 : « Non » sur une catégorie que le style pousse la coupe', () => {
    const g = charge();
    g.poseNiveau('stock', 0);
    assert.equal(g.poidsCat('stock'), 0);
    assert.ok(!g.profilLigne().includes('Stockage'), 'la ligne du profil ne l\'annonce pas en plus');
    assert.equal(g.S.profil.points.stock, 0, 'et le zéro se garde');
  });

  t('ENH-460 : plus de case Expéditions ni Défense ; une expédition pèse pareil pour tous les styles', () => {
    assert.ok(!('expo' in charge().PROFILS.focus) && !('def' in charge().PROFILS.focus));
    for (const style of ['mineur', 'turtle', 'raideur', 'fleeter', 'explorateur'])
      assert.equal(charge({ style }).poidsCat('expo'), 3, style);
    assert.equal(charge({ style: 'raideur' }).poidsCat('def'), 0, 'la défense suit le style');
    assert.equal(charge({ style: 'turtle' }).poidsCat('def'), 3);
    const g = charge({ focus: ['expo', 'def', 'recherche'] });
    assert.deepEqual(g.S.profil.focus, ['recherche'], 'une vieille sauvegarde les perd sans bruit');
  });

  t('ENH-461 : ce que le plan vise suit le style, la livraison part toujours niveau par niveau', () => {
    assert.equal(charge({ style: 'mineur' }, { focus: 'eco' }).S.day.focus, 'ecocol', 'mineur : économie + colonie');
    assert.equal(charge({ style: 'raideur' }, { focus: 'eco' }).S.day.focus, 'raid');
    assert.equal(charge(null, { focus: 'eco' }).S.day.focus, 'eco', 'sans profil, rien ne bouge');
    // ENH-461 forçait le palier ; Wilfried a choisi le niveau suivant le 2026-12-11
    const g = charge({}, { livraison: 'palier' });
    assert.equal(g.livraisonMode(g.S.day), 'niveau');
    const h = g.VIEWS.settings();
    assert.ok(!h.includes('data-day="focus"') && !h.includes('data-day="livraison"'), 'les deux menus sont partis');
  });
};
