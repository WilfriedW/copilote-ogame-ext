/* ENH-353 : la liste des planètes du jeu rangée par éloignement, ou par
   ressource puis éloignement, avec un carré de spécialité. Option coupée par
   défaut. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  /* Cinq planètes de l'empire de Wilfried : la mère au centre (88), une
     planète à métal en position 8, une chaude en position 1, une froide en 13,
     une tiède en 3. L'ordre du jeu est celui d'apparition, pas celui-là. */
  const PL = [
    ['mere', 'HQ 88 4', '1:88:4', 71, '101'],
    ['m79', 'M 79 8', '1:79:8', 60, '102'],
    ['c90', 'C 90 1', '1:90:1', 260, '103'],
    ['d90', 'D 90 13', '1:90:13', -27, '104'],
    ['c85', 'C 85 3', '1:85:3', 139, '105']
  ];
  const charge = mod => {
    const s = fixtureState();
    const modele = s.planets[0];
    s.planets = PL.map(([id, name, coords, tmax, gid]) => Object.assign(JSON.parse(JSON.stringify(modele)),
      { id, name, coords, tmax, gid, stock: { m: 0, c: 0, d: 0, at: SOIR } }));
    if (mod) mod(s);
    return loadApp(s, SOIR, ['S', 'specialites', 'planetesEnOrdre', 'ordreListeJeu', 'VIEWS']);
  };
  const ids = l => l.map(p => p.id);

  t('ENH-353 : la spécialité suit le sol, comme les lettres que Wilfried donne à ses planètes', () => {
    const g = charge();
    assert.deepEqual(g.specialites(), { mere: 'metal', m79: 'metal', c90: 'crystal', d90: 'deut', c85: 'crystal' });
  });

  t('ENH-353 : option coupée, l\'ordre du jeu tient', () => {
    const g = charge();
    assert.deepEqual(ids(g.planetesEnOrdre()), ['mere', 'm79', 'c90', 'd90', 'c85']);
    assert.equal(g.ordreListeJeu(), null, 'rien à poser dans la page du jeu');
  });

  t('ENH-353 : éloignement, la mère en tête puis la distance de vol, les coordonnées à égalité', () => {
    const g = charge(s => { s.settings.ordrePl = 'eloignement'; });
    assert.deepEqual(ids(g.planetesEnOrdre()), ['mere', 'c90', 'd90', 'c85', 'm79']);
    assert.deepEqual(ids(g.S.planets), ['mere', 'm79', 'c90', 'd90', 'c85'], 'le plan garde l\'ordre du jeu');
  });

  t('ENH-353 : la mère se reconnaît à ce que dit le jeu, pas à sa place dans la liste', () => {
    const g = charge(s => { s.settings.ordrePl = 'eloignement'; s.planets.push(s.planets.shift()); s.mereGid = '101'; });
    assert.equal(g.planetesEnOrdre()[0].id, 'mere');
  });

  t('ENH-353 : ressource puis éloignement, métal, cristal, deutérium', () => {
    const g = charge(s => { s.settings.ordrePl = 'ressource'; });
    assert.deepEqual(ids(g.planetesEnOrdre()), ['mere', 'm79', 'c90', 'c85', 'd90']);
  });

  t('ENH-353 : la page du jeu reçoit le rang et la ressource par identifiant du jeu', () => {
    const g = charge(s => { s.settings.ordrePl = 'eloignement'; s.settings.carrePl = true; });
    assert.deepEqual(g.ordreListeJeu(), {
      rang: { 101: 0, 103: 1, 104: 2, 105: 3, 102: 4 },
      res: { 101: 'metal', 102: 'metal', 103: 'crystal', 104: 'deut', 105: 'crystal' }
    });
    const carre = charge(s => { s.settings.carrePl = true; }).ordreListeJeu();
    assert.equal(carre.rang, null, 'le carré seul ne déplace rien');
    assert.equal(carre.res[103], 'crystal');
  });

  t('ENH-353 : Empire suit l\'ordre choisi et garde le rang de chaque planète', () => {
    const noms = h => [...h.matchAll(/data-pi="(\d+)"[^>]*>\s*<summary data-fold="pl:(\w+)"/g)].map(m => m[2] + ':' + m[1]);
    assert.deepEqual(noms(charge().VIEWS.planets()), ['mere:0', 'm79:1', 'c90:2', 'd90:3', 'c85:4']);
    assert.deepEqual(noms(charge(s => { s.settings.ordrePl = 'eloignement'; }).VIEWS.planets()),
      ['mere:0', 'c90:2', 'd90:3', 'c85:4', 'm79:1']);
  });

  /* ---------- la page du jeu ---------- */
  const TUILES = PL.map(([, nom, coords, , gid]) => ({ id: gid, nom, coords, tip: nom + ' [' + coords + ']' }));

  t('ENH-353 : la page lit la planète mère dans la liste du jeu', () => {
    const r = runPage({ planetes: TUILES.map((x, i) => i === 0 ? { ...x, ipi: 'ipiPlanetHomeplanet' } : x) });
    const ps = r.envois().find(m => m.type === 'snapshot').data.planets;
    assert.equal(ps[0].mere, true);
    assert.equal(ps[1].mere, undefined, 'les autres ne disent rien');
  });

  t('ENH-353 : option coupée, la liste du jeu reste intacte', () => {
    const r = runPage({ planetes: TUILES, skin: {} });
    assert.deepEqual(r.planetesJeu(), TUILES.map(x => ({ id: x.id, ordre: null, carre: null })));
    assert.equal(r.listeClasse(), '');
  });

  t('ENH-353 : la liste du jeu prend l\'ordre et le carré, sans bouger dans la page', () => {
    const skin = { ordrePl: { rang: { 101: 0, 103: 1, 104: 2, 105: 3, 102: 4 }, res: { 101: 'metal', 103: 'crystal' } } };
    const r = runPage({ planetes: TUILES, skin });
    assert.deepEqual(r.planetesJeu(), [
      { id: '101', ordre: '0', carre: 'metal' }, { id: '102', ordre: '4', carre: null },
      { id: '103', ordre: '1', carre: 'crystal' }, { id: '104', ordre: '2', carre: null }, { id: '105', ordre: '3', carre: null }]);
    assert.ok(r.listeClasse().includes('copilote-ordre'));
    // le panneau coupe l'option : tout revient
    r.majSkin({});
    assert.deepEqual(r.planetesJeu(), TUILES.map(x => ({ id: x.id, ordre: null, carre: null })));
    assert.equal(r.listeClasse(), '');
  });
};
