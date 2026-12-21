/* Demande de Wilfried (2026-12-21) : la carte « Phalange de capteurs 1 »
   sortait alors que la lune construisait déjà ; les cartes de lune
   tombaient sous « Pour tout l'empire ». Une lune à la file prise ne fait
   plus de carte, et ses cartes ont leur section « Lunes ».
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, lu, SOIR }) => {
  const W = ['S', 'applyGame', 'constats', 'dailyMissions', 'conseilLignes', 'simulateDay', 'VIEWS', 'REFRESH'];
  const LUNE = '33700001', HOST = 's1-fr.ogame.gameforge.com';
  const B0 = { lunarBase: 1, phalanx: 0, jumpGate: 0, robot: 0, shipyard: 0, smetal: 0, scrystal: 0, sdeut: 0 };
  const releve = (timers = []) => ({
    meta: { host: HOST },
    order: ['1001', '1002'],
    planets: {
      1001: { name: 'Planète mère', coords: '1:142:8', b: {}, lune: { id: LUNE, name: 'Lune', cases: { pris: 1, max: 4 } } },
      1002: { name: 'Colonie', coords: '1:142:6', b: {} }
    },
    moons: { [LUNE]: { b: B0, bAt: SOIR - 60e3, stock: { m: 260000, c: 220000, d: 184717, at: SOIR - 60e3 } } },
    timers, moves: []
  });
  const charge = timers => {
    const s = fixtureState();
    s.host = HOST;
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].gid = '1001'; s.planets[1].gid = '1002';
    const g = loadApp(s, SOIR, W, null, true);
    g.applyGame(releve(timers));
    return g;
  };
  const fin = Math.round(SOIR / 1000) + 3600;
  const carte = g => g.dailyMissions().find(x => x.rubrique === 'Lune');

  t('lune : file de bâtiments prise, pas de carte de chantier dans Maintenant', () => {
    assert.ok(carte(charge()), 'préalable : sans chantier, la phalange payable fait sa carte');
    const g = charge([{ end: fin, techId: '41', type: 'building', label: 'Base lunaire', planetId: LUNE }]);
    assert.ok(!carte(g), 'la lune construit : rien ne se lance');
    const l = g.conseilLignes(g.simulateDay()).find(x => x.regle === 'LUNE_PROCHAIN');
    assert.ok(l, 'le prochain chantier reste dit dans les Conseils');
    assert.match(lu(l.why || ''), /Après Base lunaire 2, en cours jusqu'à/);
  });

  t('lune : un chantier dont le jeu ne dit pas la case prend aussi la file', () => {
    assert.ok(!carte(charge([{ end: fin, techId: null, type: 'building', label: 'Construction', planetId: LUNE }])));
    // le chantier spatial de la lune a sa propre file
    assert.ok(carte(charge([{ end: fin, techId: '202', type: 'shipyard', label: 'Petit transporteur', planetId: LUNE }])));
  });

  t('lune : ses cartes ont leur section, pas « Pour tout l\'empire »', () => {
    const g = charge();
    g.VIEWS.today(); g.REFRESH.today();
    const h = lu(g.html().tdNow || ''), afaire = h.split('data-mvue="afaire"')[1].split('data-mvue=')[0];
    const i = afaire.indexOf('<p class="note mt-2">Lunes</p>');
    assert.ok(i >= 0, 'une section Lunes : ' + afaire.slice(0, 400));
    assert.match(afaire.slice(i), /Phalange de capteurs 1/);
    const empire = afaire.split("Pour tout l'empire")[1] || '';
    assert.ok(!/Phalange de capteurs/.test(empire), 'pas sous l\'empire');
  });
};
