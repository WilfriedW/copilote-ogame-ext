/* ENH-436 : le groupe de ressource d'une planète suit sa position, et le
   joueur peut le fixer lui-même. Cas réel : D 92 11 (position 11, 31 °C)
   passait sous Métal dès qu'une colonie plus froide arrivait, alors que
   Wilfried tient ses planètes de 11 à 15 pour des planètes à deutérium.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const PL = [
    ['mere', 'HQ 88 4', '1:88:4', 71, '101'],
    ['m79', 'M 79 8', '1:79:8', 60, '102'],
    ['d92', 'D 92 11', '1:92:11', 31, '103'],
    ['d90', 'D 90 13', '1:90:13', -27, '104'],
    ['d86', 'D 86 15', '1:86:15', -120, '105'],
    ['c88', 'C 88 1', '1:88:1', 254, '106'],
    ['c85', 'C 85 3', '1:85:3', 139, '107']
  ];
  const charge = mod => {
    const s = fixtureState();
    const modele = s.planets[0];
    s.planets = PL.map(([id, name, coords, tmax, gid]) => Object.assign(JSON.parse(JSON.stringify(modele)),
      { id, name, coords, tmax, gid, stock: { m: 0, c: 0, d: 0, at: SOIR } }));
    s.settings.ordrePl = 'ressource';
    if (mod) mod(s);
    return loadApp(s, SOIR, ['S', 'groupesPlanetes', 'planetesEnOrdre', 'ordreListeJeu', 'VIEWS']);
  };
  const ids = l => l.map(p => p.id);

  t('ENH-436 : Auto range par position, une colonie froide ne sort pas D 92 11 du deutérium', () => {
    const g = charge();
    assert.deepEqual(g.groupesPlanetes(),
      { mere: 'metal', m79: 'metal', d92: 'deut', d90: 'deut', d86: 'deut', c88: 'crystal', c85: 'crystal' });
    assert.equal(g.ordreListeJeu().grp[103], 'deut');
  });

  t('ENH-436 : un groupe choisi l\'emporte sur la position, partout', () => {
    const g = charge(s => { s.settings.grpPl = { d92: 'metal' }; s.settings.carrePl = true; });
    assert.equal(g.groupesPlanetes().d92, 'metal');
    const o = g.ordreListeJeu();
    assert.equal(o.grp[103], 'metal', 'cadre de la page du jeu');
    assert.equal(o.res[103], 'metal', 'carré de la page du jeu');
    assert.deepEqual(ids(g.planetesEnOrdre()).slice(0, 3).sort(), ['d92', 'm79', 'mere'], 'rang dans le groupe Métal');
  });

  t('ENH-436 : une valeur inconnue revient à Auto', () => {
    const g = charge(s => { s.settings.grpPl = { d92: 'plasma', m79: 'crystal' }; });
    assert.equal(g.groupesPlanetes().d92, 'deut');
    assert.equal(g.groupesPlanetes().m79, 'crystal');
  });

  t('ENH-436 : Réglages propose Auto (avec son résultat) et les trois ressources par planète', () => {
    const h = lu(charge(s => { s.settings.grpPl = { d92: 'metal' }; }).VIEWS.settings());
    const i = h.indexOf('data-grp-pl="d92"'), ligne = h.slice(i, h.indexOf('</select>', i));
    assert.match(ligne, /<option value="">Auto \(Deutérium\)<\/option>/);
    assert.match(ligne, /<option value="metal" selected>Métal<\/option>/);
    assert.ok(h.includes('data-grp-pl="c85"'), 'une ligne par planète');
  });
};
