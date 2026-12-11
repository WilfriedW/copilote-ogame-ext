/* ENH-526 : boosteur d'expédition : la semaine où le joueur active un objet « +40 % de
   ressources d'expédition », le fret visé grossit d'autant et les
   transporteurs ne sont plus bornés par le plafond de points. Hors boosteur
   (case décochée, ou date de fin passée), rien ne change.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 12, 14, 0, 0).getTime();
  const WANT = ['expoFleet', 'expoFind', 'expoFret', 'expoBoost', 'expoSain', 'EXPO_MARGE', 'S', 'VIEWS'];
  // Le compte de Wilfried : n° 1 ≥ 100 M, éco x8, facteur de fret 500.
  const charge = boost => {
    const s = fixtureState();
    s.settings.top1 = 5e9; s.settings.eco = 8; s.settings.cls = 'collector'; s.settings.expoFret = 500;
    Object.assign(s.settings, boost || {});
    s.planets[0].ships = { pr: 1, pf: 1, rp: 1, lc: 5000 };
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };
  const flotte = g => g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);

  t('boosteur : sans lui, le plafond de points borne les transporteurs', () => {
    const g = charge();
    assert.equal(g.expoBoost(), 1);
    const f = flotte(g);
    assert.ok(f.pts <= 25000 * g.EXPO_MARGE, f.pts + ' points');
    assert.ok(f.ships.lc < 500, f.ships.lc + ' grands transporteurs');
  });

  t('boosteur : actif, +40 % de trouvaille et des transporteurs au-delà du plafond', () => {
    const sans = charge(), g = charge({ expoBoostOn: true, expoBoost: 40, expoBoostFin: '2026-12-14' });
    assert.equal(g.expoBoost(), 1.4);
    assert.ok(Math.abs(g.expoFind(true) - sans.expoFind(true) * 1.4) < 1);
    const f = flotte(g);
    assert.ok(f.ships.lc > 1500, f.ships.lc + ' grands transporteurs');
    assert.ok(f.cargo >= Math.min(g.expoFret(), g.expoFind(true)) - 1, 'la soute porte la trouvaille maximale');
    assert.equal(f.depasse, 0, 'le classement ne pénalise pas le dépassement voulu');
  });

  t('boosteur : la date de fin passée, le plan revient à la normale', () => {
    const g = charge({ expoBoostOn: true, expoBoost: 40, expoBoostFin: '2026-12-11' });
    assert.equal(g.expoBoost(), 1);
    assert.ok(flotte(g).ships.lc < 500);
  });

  t('boosteur : case décochée, le pourcentage seul ne fait rien', () => {
    assert.equal(charge({ expoBoostOn: false, expoBoost: 40 }).expoBoost(), 1);
  });

  t('boosteur : réglages absurdes du stockage remis d\'aplomb', () => {
    const g = charge({ expoBoostOn: 'oui', expoBoost: -5, expoBoostFin: 'demain' });
    g.expoSain();
    assert.equal(g.S.settings.expoBoostOn, false);
    assert.equal(g.S.settings.expoBoost, 40);
    assert.equal(g.S.settings.expoBoostFin, '');
  });

  t('boosteur : la case et ses deux champs sont dans Taille d\'expédition', () => {
    const c = charge().VIEWS.today();
    for (const id of ['expoBoostOn', 'expoBoost', 'expoBoostFin']) assert.ok(c.includes(`id="${id}"`), id);
  });

  /* ISS-528 : avec le boosteur, chaque kit de la flotte cible
     voulait 2 700 grands transporteurs ; trois kits avalaient tous les
     transporteurs de l'empire, la soute du soir tombait à zéro et chaque
     planète recevait une carte Rééquilibrer « envoie tout vers HQ ». Le
     boosteur dure quelques jours : il grossit l'expédition qui part, pas la
     flotte que chaque planète garde. */
  const empire = boost => {
    const s = fixtureState();
    s.settings.top1 = 5e9; s.settings.eco = 8; s.settings.cls = 'collector'; s.settings.expoFret = 500;
    Object.assign(s.settings, boost || {});
    s.planets.forEach((p, i) => { p.stock.at = MIDI; p.ships = { pf: 1, rp: 1, lc: 1500, sc: 1500 }; });
    return loadApp(s, MIDI, ['S', 'flotteCible', 'reequilibreCartes']);
  };
  t('boosteur : la flotte cible garde ses kits et sa soute du soir', () => {
    const sans = empire(), g = empire({ expoBoostOn: true, expoBoost: 40, expoBoostFin: '2026-12-14' });
    assert.ok(g.S.planets.length > 1, 'plusieurs planètes');
    const rs = sans.flotteCible(MIDI), rg = g.flotteCible(MIDI);
    for (const p of g.S.planets) {
      assert.deepEqual(rg.par[p.id].kitShips, rs.par[p.id].kitShips, p.name + ' : même kit');
      assert.deepEqual(rg.par[p.id].soute.ships, rs.par[p.id].soute.ships, p.name + ' : même soute');
    }
    const n = r => g.reequilibreCartes(MIDI, Object.assign(r, { fen: Object.assign({}, r.fen, { dedans: false }) })).length;
    assert.equal(n(rg), sans.reequilibreCartes(MIDI, Object.assign(rs, { fen: Object.assign({}, rs.fen, { dedans: false }) })).length, 'pas de carte de plus');
  });
};
