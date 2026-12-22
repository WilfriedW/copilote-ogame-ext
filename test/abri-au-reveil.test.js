/* ENH-681 : la mise à l'abri se pose au réveil. Le vécu : la carte du
   recycleur sortait à une heure du coucher, trop tard pour qu'il arrive, et
   une flotte partie dès l'allumage du mode nuit se posait juste avant le
   réveil. Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR, REVEIL }) => {
  const MIN = 60e3;
  const a = (h, m) => { const d = new Date(SOIR); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
  /* Même décor qu'ENH-617 : en grands transporteurs l'aller tient moins de
     4 h, avec un recycleur plus de 9 h. */
  const decor = (ships, autres, plus) => s => {
    s.settings.fleet = 4;
    s.day.night = false; s.day.nightStart = 23; s.day.nightEnd = 7;
    s.planets[1].coords = '1:160:6';
    s.planets[0].ships = ships;
    s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
    for (const [id, coords, sh] of autres || []) s.planets.push(Object.assign({}, s.planets[1], { id, name: id, coords, ships: sh, stock: { m: 0, c: 0, d: 0, at: SOIR } }));
    if (plus) plus(s);
  };
  const cartes = (now, ships, autres, plus) => { const g = app(decor(ships, autres, plus), now); return { g, de: id => g.dailyMissions().find(x => x.id === id) }; };
  /* Assez près pour qu'un recycleur parti à 22 h se pose un peu avant 7 h. */
  const PROCHE = '1:150:6';
  const LOIN = ['loin', '1:158:6', { rec: 3 }], PRES = ['pres', '1:145:6', { rec: 3 }];

  t('ENH-681 : « Ramène 1 recycleur » sort trois heures avant la mise à l\'abri, pas au rappel', () => {
    /* À 16 h aucun vol n'atteint le lendemain 7 h : jugée sur l'heure du
       clic, la carte n'existait pas encore. */
    const m = cartes(a(16), { lc: 300 }, [LOIN]).de('ralentisseur:mere');
    assert.ok(m, 'pas de carte l\'après-midi');
    assert.equal(m.at, a(19), 'rappel à 22 h moins trois heures, pas ' + new Date(m.at));
  });

  t('ENH-681 : le recycleur vient du prêteur le plus proche', () => {
    const { g, de } = cartes(a(20), { lc: 300 }, [LOIN, PRES]);
    assert.equal(g.S.planets[de('ralentisseur:mere').p].id, 'pres');
  });

  t('ENH-681 : la carte dit d\'attendre le recycleur, et quand la flotte se posera avec lui', () => {
    const { g, de } = cartes(a(22), { lc: 300 }, [PRES]);
    const [l] = g.ralentisseursManquants(a(22), a(22), a(23)), n = de('night');
    assert.ok(l.la > a(22) && l.avec.arrive > REVEIL, 'avec lui, après le réveil : ' + new Date(l.avec.arrive));
    assert.ok(n.sol.startsWith(`attends 1 recycleur, là vers ${g.formatTime(l.la)}`), n.sol);
    assert.ok(n.sol.includes(g.formatTime(l.avec.arrive)), n.sol);
    assert.ok(!/Aucune de tes planètes n'est assez loin/.test(n.how.join(' ')), 'le recycleur règle le problème : ' + n.how.join(' '));
  });

  t('ENH-681 : un recycleur qui se pose après le coucher, la carte le dit', () => {
    const n = cartes(a(22, 55), { lc: 300 }, [LOIN]).de('night');
    assert.match(n.sol, /après ton coucher/);
  });

  t('ENH-681 : un recycleur déjà en vol n\'en fait pas demander un second', () => {
    const vol = s => { s.moves = [{ id: 'v1', mission: 4, origin: '1:145:6', dest: '1:142:8', arrival: a(22, 40) / 1000, ret: false, camp: 'own', hostile: false, ships: { rec: 1 }, cargo: [0, 0, 0] }]; };
    const { g, de } = cartes(a(22), { lc: 300 }, [PRES], vol);
    assert.ok(!de('ralentisseur:mere'), 'il est déjà parti');
    assert.ok(de('night').sol.startsWith(`attends 1 recycleur, là vers ${g.formatTime(a(22, 40))}`), de('night').sol);
    assert.match(de('night').how.join(' '), /déjà en vol/);
  });

  t('ENH-681 : un vol trop court de quelques minutes attend son heure, sans recycleur de plus', () => {
    const { g, de } = cartes(a(22), { lc: 300, rec: 1 }, [PRES], s => { s.planets[1].coords = PROCHE; });
    const fs = g.fleetsavePlan(a(22)), n = de('night');
    assert.ok(fs.court && fs.arrive < REVEIL, 'le décor : partie à 22 h, elle se pose avant 7 h, à ' + new Date(fs.arrive));
    assert.equal(fs.partir + fs.arrive - a(22), REVEIL + 5 * MIN, 'posée 5 minutes après le réveil');
    assert.ok(fs.partir > a(22) && fs.partir <= a(23), 'avant le coucher');
    assert.ok(n.sol.startsWith(`pars à ${g.formatTime(fs.partir)}, pas avant`), n.sol);
    assert.ok(!de('ralentisseur:mere'), 'attendre suffit');
    assert.ok(!g.fleetsavePlan(fs.partir).court, 'à l\'heure dite, elle tient la nuit');
  });

  t('ENH-681 : un recycleur qui tient la nuit à condition d\'attendre un peu se demande aussi', () => {
    const { g, de } = cartes(a(22), { lc: 300 }, [PRES], s => { s.planets[1].coords = '1:146:6'; s.planets[2].coords = PROCHE; });
    const [l] = g.ralentisseursManquants(a(22), a(22), a(23));
    assert.ok(l && l.avec && l.avec.arrive >= REVEIL && l.avec.partir <= a(23), 'avec lui : ' + JSON.stringify(l && l.avec));
    assert.ok(de('ralentisseur:mere'), 'la carte sort');
  });

  t('ENH-681 : avant le rappel, l\'heure de pose se juge sur le départ du soir', () => {
    const { g, de } = cartes(a(20), { lc: 300 }, [PRES]);
    const [l] = g.ralentisseursManquants(a(22), a(20), a(23));
    assert.equal(l.avec.partir, a(22), 'le recycleur est là bien avant le rappel');
    assert.ok(de('night').sol.includes(g.formatTime(l.avec.arrive)), de('night').sol);
  });

  t('ENH-681 : sans rien pour l\'étirer, la carte dit fermée que la flotte se pose avant le réveil', () => {
    const n = cartes(SOIR, { lc: 300 }).de('night');
    assert.match(n.sol, /^se pose à .* avant ton réveil/);
  });

  t('ENH-681 : un vol qui tient la nuit ne dit rien de plus', () => {
    const n = cartes(SOIR, { lc: 300, rec: 1 }).de('night');
    assert.match(n.sol, /^au sol : /);
  });
};
