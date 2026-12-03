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
    return loadApp(s, SOIR, ['S', 'specialites', 'planetesEnOrdre', 'ordreListeJeu', 'VIEWS', 'flotteCibleHtml', 'meteoHtml', 'gameSkin']);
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

  t('ENH-359 : rangée par ressource, la page reçoit le groupe de chaque planète, carré ou non', () => {
    const g = charge(s => { s.settings.ordrePl = 'ressource'; });
    assert.deepEqual(g.ordreListeJeu().grp, { 101: 'metal', 102: 'metal', 103: 'crystal', 104: 'deut', 105: 'crystal' });
    assert.equal(charge(s => { s.settings.ordrePl = 'eloignement'; }).ordreListeJeu().grp, undefined, 'pas de groupe hors ordre par ressource');
  });

  /* Demande de Wilfried (2026-12-03) : « dans la partie Flotte la liste
     n'est pas ordonnée alors qu'ailleurs oui ». Les tableaux par planète
     suivent l'ordre choisi comme les listes repliables. */
  t('ENH-353 : Outils › Flotte cible et la météo suivent l\'ordre choisi', () => {
    // le texte du premier tableau seulement : une note ou une infobulle peut nommer une planète avant sa ligne
    const corps = h => (String(h).match(/<tbody>([\s\S]*?)<\/tbody>/) || ['', ''])[1].replace(/<[^>]+>/g, ' ');
    const ordre = h => PL.map(([, nom]) => [nom, corps(h).indexOf(nom)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    const voulu = ['HQ 88 4', 'C 90 1', 'D 90 13', 'C 85 3', 'M 79 8'];
    const g = charge(s => { s.settings.ordrePl = 'eloignement'; });
    assert.deepEqual(ordre(g.flotteCibleHtml(SOIR)), voulu, 'Flotte cible');
    assert.deepEqual(ordre(g.meteoHtml([])), voulu, 'météo');
    assert.deepEqual(ordre(charge().flotteCibleHtml(SOIR)), PL.map(x => x[1]), 'option coupée : ordre du jeu');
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

  /* Demande de Wilfried (2026-12-03), maquette A choisie : la planète
     ouverte se voyait mal dans la liste du jeu. */
  t('ENH-365 : la planète ouverte est surlignée dans la liste du jeu, une seule', () => {
    const r = runPage({ planetes: TUILES, planetId: '103', skin: { ici: true } });
    assert.deepEqual(r.ici(), ['103']);
    r.majSkin({ ici: false });
    assert.deepEqual(r.ici(), [], 'coupé dans les Réglages : rien');
  });

  t('ENH-365 : sur une lune, c\'est la planète de la lune qui est surlignée', () => {
    const lune = { href: '/game/index.php?page=ingame&component=overview&cp=9001', tip: '<b>Lune [1:90:1]</b><br/>8.660km (2/4)' };
    const r = runPage({ planetes: TUILES.map(x => x.id === '103' ? { ...x, lune } : x), planetId: '9001', planetType: 'moon', skin: { ici: true } });
    assert.deepEqual(r.ici(), ['103']);
  });

  t('ENH-365 : le surlignage est allumé par défaut et se coupe dans les Réglages', () => {
    assert.equal(charge().gameSkin([], [], []).ici, true);
    assert.equal(charge(s => { s.settings.iciPl = false; }).gameSkin([], [], []).ici, false);
  });

  t('ENH-359 : un cadre à la couleur de la ressource entoure chaque groupe, du premier au dernier rang', () => {
    // métal : 101 puis 102 ; cristal : 103, 105 ; deutérium : 104 — affichés dans cet ordre
    const skin = { ordrePl: { rang: { 101: 0, 102: 1, 103: 2, 105: 3, 104: 4 },
      grp: { 101: 'metal', 102: 'metal', 103: 'crystal', 104: 'deut', 105: 'crystal' } } };
    const r = runPage({ planetes: TUILES, skin });
    assert.deepEqual(r.cadres(), {
      101: 'cp-grp cp-grp-metal cp-grp-debut', 102: 'cp-grp cp-grp-metal cp-grp-fin',
      103: 'cp-grp cp-grp-crystal cp-grp-debut', 105: 'cp-grp cp-grp-crystal cp-grp-fin',
      104: 'cp-grp cp-grp-deut cp-grp-debut cp-grp-fin' });
    // un autre ordre : plus de cadre
    r.majSkin({ ordrePl: { rang: skin.ordrePl.rang } });
    assert.deepEqual(r.cadres(), { 101: '', 102: '', 103: '', 104: '', 105: '' });
  });
};
