/* ENH-754 : une planète sans vaisseau lent construit son recycleur au lieu
   de le faire venir. Le vécu : « Ramène 1 recycleur » demandait vingt minutes
   de vol et du deutérium pour un vaisseau que le chantier sort sur place.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR, REVEIL }) => {
  const a = (h, m) => { const d = new Date(SOIR); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
  /* Le décor d'ENH-617, avec un prêteur tout proche et de quoi construire. */
  const decor = plus => s => {
    s.host = 's1-fr.ogame.gameforge.com';
    s.settings.fleet = 4; s.settings.eco = 8;
    s.tech.combustion = 6; s.tech.shielding = 2;
    s.day.night = false; s.day.nightStart = 23; s.day.nightEnd = 7;
    s.planets[0].gid = '101';
    s.planets[1].coords = '1:160:6';
    s.planets[0].ships = { lc: 300 };
    s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
    s.planets.push(Object.assign({}, s.planets[1], { id: 'pres', name: 'Pres', coords: '1:145:6', ships: { rec: 3 }, stock: { m: 0, c: 0, d: 0, at: SOIR } }));
    if (plus) plus(s);
  };
  const cartes = (now, plus) => {
    const g = app(decor(plus), now), l = g.dailyMissions();
    return { g, faire: l.find(x => x.id === 'ralentisseur-chantier:mere'), venir: l.find(x => x.id === 'ralentisseur:mere'), nuit: l.find(x => x.id === 'night') };
  };
  const travaux = (k, fin) => s => { s.timers = [{ id: 't1', kind: 'b', k, pid: 'mere', lvl: 5, end: fin, at: a(12) }]; };
  const file = (id, n, uniteFin, fileFin, at) => s => { s.planets[0].fileChantier = { at, lots: [{ id, nom: 'x', n }], uniteFin, fileFin }; };

  t('ENH-754 : le recycleur se construit sur place, aucun vol n\'est demandé', () => {
    const { g, faire, venir, nuit } = cartes(a(20));
    assert.ok(faire, 'la carte de construction sort');
    assert.ok(!venir, 'et pas celle du transfert');
    assert.equal(faire.what, `Construire 1 recycleur sur ${g.planetRef(g.S.planets[0])}`);
    assert.equal(faire.at, a(19), 'à l\'heure où sortait le transfert');
    assert.ok(!faire.mission && !faire.vol, 'ce n\'est pas un envoi');
    assert.match(faire.url, /component=shipyard.*cp=101.*openTech=209.*cpnombre=1/);
    assert.match(nuit.sol, /^construis 1 recycleur ici, sorti vers /);
    assert.ok(!/Ramène 1|Aucune de tes planètes/.test(nuit.how.join(' ')), nuit.how.join(' '));
  });

  t('ENH-754 : même sans prêteur, la construction a sa carte', () => {
    assert.ok(cartes(a(20), s => { s.planets.pop(); }).faire);
  });

  for (const [quoi, plus] of [
    ['la technologie Bouclier manque', s => { s.tech.shielding = 1; }],
    ['le Chantier spatial est trop bas', s => { s.planets[0].b.shipyard = 3; }],
    ['le deutérium ne sera pas là avant le coucher', s => { s.planets[0].stock.d = 1000; s.planets[0].b.deut = 0; }],
    ['la file du chantier finit après le coucher', file(204, 1, a(23, 30), a(23, 30), a(19))],
    ['les Nanites montent jusqu\'après le coucher', travaux('nanite', a(23, 30))]
  ]) t(`ENH-754 : ${quoi}, le transfert reste le repli`, () => {
    const { faire, venir } = cartes(a(20), plus);
    assert.ok(!faire, 'construction impossible à temps');
    assert.ok(venir, 'le transfert sort');
  });

  t('ENH-754 : le recycleur sort après la file déjà lancée', () => {
    const [l] = app(decor(file(204, 1, a(21), a(21), a(19))), a(20)).ralentisseursManquants(a(22), a(20), a(23));
    assert.ok(l.chantier && !l.chantier.lance);
    assert.ok(l.la > a(21) && l.la < a(22), new Date(l.la));
  });

  t('ENH-754 : Nanites finies avant le soir, pas de transfert, la mise à l\'abri dit quand construire', () => {
    const { g, faire, venir, nuit } = cartes(a(20), travaux('nanite', a(21)));
    assert.ok(!faire, 'le jeu refuserait la commande');
    assert.ok(!venir, 'ni vol pour rien');
    assert.ok(nuit.sol.startsWith(`construis 1 recycleur ici à partir de ${g.formatTime(a(21))}`), nuit.sol);
  });

  t('ENH-754 : quelques minutes de production qui manquent se patientent, sans vol', () => {
    const { faire, venir, nuit } = cartes(a(20), s => { s.planets[0].stock.d = 1900; s.planets[0].stock.at = a(20); });
    assert.ok(!faire && !venir, 'pas encore payable, bientôt');
    assert.match(nuit.sol, /^construis 1 recycleur ici à partir de /);
  });

  t('ENH-754 : un recycleur déjà dans la file ne se redemande pas', () => {
    const { g, faire, venir, nuit } = cartes(a(20), file(209, 1, a(20, 10), a(20, 10), a(19, 59)));
    assert.ok(!faire && !venir, 'il est en construction');
    assert.ok(nuit.sol.startsWith(`attends 1 recycleur, sorti du chantier vers ${g.formatTime(a(20, 10))}`), nuit.sol);
  });

  t('ENH-754 : mode nuit déjà lancé, le chantier passe s\'il est plus rapide que le vol', () => {
    const { faire, venir } = cartes(a(22), s => { s.day.night = true; });
    assert.ok(faire && !venir);
  });

  t('ENH-754 : avec le recycleur construit, la flotte se pose après le réveil', () => {
    const [l] = app(decor(), a(20)).ralentisseursManquants(a(22), a(20), a(23));
    assert.ok(l.avec.arrive >= REVEIL && l.avec.partir <= a(23));
  });
};
