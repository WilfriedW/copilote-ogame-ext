/* ENH-639 (Geof, 2026-12-19) : l'ordre des chantiers de lune suit l'usage.
   Pour un mineur qui se sert de sa lune comme quai : la Base lunaire, puis la
   phalange seulement si elle voit un ennemi, la porte de saut seulement avec
   une deuxième lune. Le profil par défaut garde l'ordre d'avant (couvert par
   test/lunes.test.js). Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'applyGame', 'constats', 'luneProchain', 'luneOrdre'];
  const HOST = 's1-fr.ogame.gameforge.com';
  const B0 = { lunarBase: 0, phalanx: 0, jumpGate: 0, robot: 0, shipyard: 0, smetal: 0, scrystal: 0, sdeut: 0 };
  /* Mes planètes en 1:142:8 et 1:142:6 ; un ennemi actif, un inactif. */
  const univers = planets => ({ at: { universe: SOIR, players: SOIR }, scores: {}, server: { systems: 499, donutSystem: 1 },
    players: { moi: ['Moi', '', ''], 500: ['Valerio', '', ''], 600: ['Dormeur', 'i', ''] }, planets });
  const releve = ({ b = B0, cases, deuxLunes = false }) => ({
    meta: { host: HOST }, order: ['1001', '1002'],
    planets: {
      // les cases prises suivent les niveaux connus : sinon la lune passe pour périmée (ISS-220)
      1001: { name: 'Planète mère', coords: '1:142:8', b: {}, lune: { id: '7001', name: 'Lune', cases: cases || { pris: Object.values(b).reduce((a, n) => a + n, 0), max: 6 } } },
      1002: { name: 'Colonie', coords: '1:142:6', b: {}, ...(deuxLunes ? { lune: { id: '7002', name: 'Lune 2', cases: { pris: 0, max: 1 } } } : {}) }
    },
    moons: { 7001: { b, bAt: SOIR - 60e3, stock: { m: 9e6, c: 9e6, d: 9e6, at: SOIR - 60e3 } },
      ...(deuxLunes ? { 7002: { b: B0, bAt: SOIR - 60e3, stock: { m: 0, c: 0, d: 0, at: SOIR - 60e3 } } } : {}) },
    timers: [], moves: []
  });
  function suit({ style = 'mineur', b, cases, deuxLunes, planets = [], tech } = {}) {
    const s = fixtureState();
    s.me = 'moi'; s.host = HOST;
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].gid = '1001'; s.planets[1].gid = '1002';
    s.profil = { style, classe: '', activite: 'regulier', focus: [], set: !!style };
    if (tech) Object.assign(s.tech, tech);
    const g = loadApp(s, SOIR, W, univers(planets), true);
    g.applyGame(releve({ b: Object.assign({}, B0, b), cases, deuxLunes }));
    const c = g.constats().find(x => x.regle === 'LUNE_PROCHAIN' && x.pid === 'mere');
    return { g, c, valeur: c ? c.valeur : null };
  }
  const ENNEMI = ['1:142:9', '500', '1', 'Base', null, 0];
  const INACTIF = ['1:142:9', '600', '1', 'Dormeur', null, 0];
  const LOIN = ['1:150:3', '500', '2', 'Loin', null, 0];

  t('ENH-639 : profil mineur, lune neuve : Base lunaire 1, pas Phalange 1', () => {
    const r = suit({ planets: [ENNEMI] });
    assert.equal(r.valeur, 'lunarBase1');
    assert.doesNotMatch(r.c.why, /l'exige d'abord/, 'la base vient de l\'ordre du mineur, pas du prérequis de la phalange');
  });

  t('ENH-639 : profil mineur, une planète ennemie active à portée : la phalange vient après la base', () => {
    assert.equal(suit({ b: { lunarBase: 1 }, planets: [ENNEMI] }).valeur, 'phalanx1');
  });

  t('ENH-639 : sans ennemi actif à portée, la phalange est sautée', () => {
    assert.equal(suit({ b: { lunarBase: 1 }, planets: [LOIN] }).valeur, null, 'phalange 1 : son seul système');
    assert.equal(suit({ b: { lunarBase: 1 }, planets: [INACTIF] }).valeur, null, 'un inactif ne compte pas');
  });

  t('ENH-639 : avec une seule lune, la Porte de saut n\'est jamais proposée', () => {
    assert.equal(suit({ b: { lunarBase: 1, phalanx: 1 }, planets: [ENNEMI], tech: { hyper: 7 } }).valeur, null);
  });

  t('ENH-639 : deux lunes : la porte de saut, et le survol dit pourquoi la phalange est sautée', () => {
    const r = suit({ b: { lunarBase: 1 }, planets: [LOIN], tech: { hyper: 7 }, deuxLunes: true });
    assert.equal(r.valeur, 'jumpGate1');
    assert.match(r.c.why, /Phalange de capteurs 1 sautée : aucune planète ennemie active à portée/);
  });

  t('ENH-639 : l\'ordre se lit par profil, l\'ancien format tableau reste lu', () => {
    const rules = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.ok(Array.isArray(rules.lune.ordre.mineur) && Array.isArray(rules.lune.ordre.defaut));
    rules.lune.ordre = [{ k: 'robot', lvl: 1 }];
    const s = fixtureState(); s.profil = { style: 'mineur', set: true, classe: '', activite: 'regulier', focus: [] };
    const g = loadApp(s, SOIR, W, null, true, null, rules);
    assert.deepEqual(JSON.parse(JSON.stringify(g.luneOrdre())), [{ k: 'robot', lvl: 1 }]);
  });
};
