/* ENH-686 : le 22/12/2026, neuf flottes changeaient de planète soutes vides et
   la liste des planètes du jeu n'en montrait aucune. Elles s'y lisent comme
   les livraisons, avec un autre mot. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const H = 3600e3;
  const vol = o => Object.assign({ id: '88', mission: 4, ret: false, arrival: Math.round((SOIR + H) / 1000), camp: 'own', hostile: false,
    origin: '1:142:6', dest: '1:142:8', originName: 'Colonie', destName: 'Planète mère', ships: { lc: 35 }, cargo: [0, 0, 0] }, o);
  const publie = moves => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); });
    s.moves = moves;
    const g = loadApp(s, SOIR, ['S', 'simulateDay', 'livData', 'livraisonsEnRoute']);
    return { d: g.livData(g.simulateDay(), SOIR), n: g.livraisonsEnRoute(g.simulateDay(), SOIR).length, colonie: g.S.planets.find(p => p.coords === '1:142:6') };
  };

  t('ENH-686 : une flotte sans cargaison est publiée avec ses vaisseaux, hors des livraisons', () => {
    const { d, n, colonie } = publie([vol()]);
    assert.deepEqual(Object.keys(d), ['101'], JSON.stringify(d));
    assert.equal(d['101'].length, 1);
    assert.equal(d['101'][0].deGid, colonie.gid);
    assert.equal(d['101'][0].flotte, '35 grands transporteurs');
    assert.equal(d['101'][0].arrivee, SOIR + H);
    assert.equal(n, 0, 'aucune carte « Livraison en route » dans le panneau');
  });

  t('ENH-686 : un vol chargé reste une seule livraison', () => {
    const { d } = publie([vol({ cargo: [300000, 0, 0] })]);
    assert.equal(d['101'].length, 1);
    assert.ok(!d['101'][0].flotte, JSON.stringify(d));
  });

  t('ENH-686 : retour, expédition, vol d\'un autre et vol vers sa propre lune ne sont pas publiés', () => {
    const { d } = publie([vol({ ret: true }), vol({ mission: 15, dest: '1:142:16' }), vol({ camp: 'neutral' }),
      vol({ origin: '1:142:8', destLune: true }), vol({ arrival: Math.round((SOIR - H) / 1000) })]);
    assert.deepEqual(d, {});
  });

  const TUILES = [{ id: '101', nom: 'Nova', coords: '1:90:1' }, { id: '102', nom: 'Echo', coords: '1:79:8' }, { id: '103', nom: 'Iris', coords: '1:90:13' }];
  const base = { cargo: [0, 0, 0], arrivee: Date.now() + H, heure: '19:58', pour: '' };
  const flotte = Object.assign({ de: 'Echo', deGid: '102', flotte: '35 grands transporteurs' }, base);
  const charge = Object.assign({}, base, { de: 'Iris', deGid: '103', cargo: [300000, 0, 0], pour: 'Nanites 4' });
  const page = l => runPage({ skin: { livs: { '101': l } }, planetId: '101', planetes: TUILES });

  t('ENH-686 : la liste du jeu montre le trajet d\'une flotte, l\'encart reste aux livraisons', () => {
    const r = page([flotte]);
    const e = r.etiquettesLiv()['102'][0];
    assert.equal(e.txt, 'Nova');
    assert.match(e.titre, /^Flotte en route · de Echo · 35 grands transporteurs · arrivée 19:58/);
    assert.equal(r.pastillesLiv()['101'].txt, '↙ 1');
    assert.equal(r.livraisons(), null, 'pas d\'encart sans charge attendue');
  });

  t('ENH-686 : le compte des arrivées réunit flottes et livraisons, l\'infobulle les distingue', () => {
    assert.equal(page([flotte, flotte]).pastillesLiv()['101'].txt, '↙ 2');
    const r = page([flotte, charge]);
    assert.equal(r.pastillesLiv()['101'].txt, '↙ 2');
    assert.match(r.camions()['101'], /Flotte en route[^]*Livraison en cours pour Nanites 4/);
    assert.equal(r.livraisons().lignes.length, 1, 'l\'encart ne garde que la livraison');
  });
};
