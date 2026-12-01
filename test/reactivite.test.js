/* Réactivité du panneau (2026-12-01) : une journée simulée coûtait 300 ms et
   chaque dessin d'Aujourd'hui en refaisait une. Ces vérifications tiennent les
   trois raccourcis pris pour la rendre moins chère, sans qu'elle dise autre
   chose. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState }) => {
  const NOW = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['S', 'production', 'parseC', 'POS_BONUS_M', 'ecoSpeed', 'simulateDay', 'rankUpgrades', 'besoinEmpire', 'poseApi', 'allerOnglet', 'VIEWS'];
  const charge = (modifier) => {
    const s = fixtureState();
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = NOW; });
    return loadApp(s, NOW, WANT);
  };

  /* La formule telle qu'elle était avant ses raccourcis (copie de `b` entière,
     Math.pow à chaque niveau) : la version rapide doit rendre la même chose,
     au bit près, remplacements vides ou non définis compris. */
  t('réactivité : production() rend exactement la formule d\'avant ses raccourcis', () => {
    const g = charge();
    const S = g.S;
    /* Le même calcul, le remplacement déjà fondu dans `b` : seule la
       lecture des niveaux remplacés diffère entre les deux chemins. */
    const reference = (p, ov) => {
      const b = Object.assign({}, p.b, ov || {});
      const foreuses = ov && 'crawlers' in ov ? { crawlers: ov.crawlers } : undefined;
      return g.production(Object.assign({}, p, { b }), foreuses);
    };
    const cas = [];
    for (const p of S.planets) {
      cas.push([p, undefined], [p, {}], [p, { metal: p.b.metal + 1 }], [p, { solar: p.b.solar + 3, deut: 0 }],
        [p, { metal: undefined }], [p, { crystal: 250 }], [p, { fusion: 2.5 }], [p, { crawlers: 40 }],
        [Object.assign({}, p, { coords: '2:10:3', tmax: -40, sats: 12, eAdj: -30, pAdj: [100, 50, -20] }), { deut: 31 }]);
    }
    for (const [p, ov] of cas) assert.deepEqual(g.production(p, ov), reference(p, ov), JSON.stringify(ov));
    /* La table des puissances de 1,1 rend ce que rendait Math.pow, dedans
       comme au-delà de ses bornes : la mine L suit la formule du jeu, centrales
       assez hautes pour que rien ne soit bridé. */
    const nu = Object.assign({}, S.planets[0], { sats: 0, eAdj: 0, pAdj: null, crawlers: 0, gid: null });
    const pos = (g.parseC(nu.coords) || [])[2] || 0;
    const mult = 1 + .01 * S.tech.plasma + (S.settings.cls === 'collector' ? .25 : 0) + (S.settings.geo ? .1 : 0) + (g.POS_BONUS_M[pos] || 0);
    const e = g.ecoSpeed();
    for (const L of [0, 1, 2, 7, 20, 33, 199, 200, 201, 260]) {
      const vu = g.production(nu, { metal: L, crystal: 0, deut: 0, fusion: 0, solar: 5000 }).m;
      const attendu = 30 * e + 30 * L * Math.pow(1.1, L) * e * mult;
      assert.ok(Math.abs(vu - attendu) <= 1e-9 * Math.max(1, attendu), 'mine ' + L + ' : ' + vu + ' au lieu de ' + attendu);
    }
  });

  t('réactivité : la journée simulée se garde tant que rien ne bouge', () => {
    const g = charge();
    const a = g.simulateDay();
    assert.equal(g.simulateDay(), a, 'deux demandes de suite : le même plan');
    g.S.tech.energy += 1;
    const b = g.simulateDay();
    assert.notEqual(b, a, 'une recherche de plus : un plan neuf');
    g.S.planets[0].stock.m += 1;
    const c = g.simulateDay();
    assert.notEqual(c, b, 'un stock relu : un plan neuf');
    g.poseApi({ server: { speed: 4 }, at: NOW });
    assert.notEqual(g.simulateDay(), c, 'un univers relu : un plan neuf');
  });

  /* Le plan gardé sert plusieurs dessins : une vue qui l'annoterait
     changerait ce que la suivante lit. Figé, il lèverait à la moindre
     écriture (le panneau tourne en mode strict). */
  /* De jour comme en mode nuit, où Aujourd'hui vidait le plan sur place
     pour n'en montrer que la mise à l'abri. */
  for (const nuit of [false, true]) t('réactivité : aucune vue n\'écrit dans le plan qu\'elle reçoit' + (nuit ? ' (mode nuit)' : ''), () => {
    const g = charge(s => {
      s.planets[0].stock = { m: 2e6, c: 1e6, d: 5e5, at: 0 };
      if (nuit) { s.day.night = true; s.day.until = NOW + 3 * 3600e3; }
    });
    // le numéro des volets « pourquoi » avance à chaque dessin : il ne dit rien du plan
    const lu = () => JSON.stringify(g.html()).replace(/why\d+/g, 'why#');
    const avant = {};
    // deux tours : html() rend aussi ce que les onglets suivants ont écrit, absent au premier
    for (let tour = 0; tour < 2; tour++) for (const k of Object.keys(g.VIEWS)) { g.allerOnglet(k); avant[k] = lu(); }
    const fige = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(fige); } return o; };
    fige(g.simulateDay());
    const erreurs = [], err = console.error;
    console.error = (...a) => erreurs.push(a.map(String).join(' '));
    try {
      for (const k of Object.keys(g.VIEWS)) { g.allerOnglet(k); assert.equal(lu(), avant[k], 'vue ' + k + ' changée par le plan figé'); }
    } finally { console.error = err; }
    assert.deepEqual(erreurs, [], 'une vue a voulu écrire dans le plan');
  });

  t('réactivité : rankUpgrades classe au besoin qu\'on lui passe', () => {
    const g = charge();
    const p = g.S.planets[0];
    const seul = g.rankUpgrades(p), donne = g.rankUpgrades(p, g.besoinEmpire());
    assert.deepEqual(donne, seul, 'le besoin calculé à part classe comme celui du dedans');
    const metalCher = g.rankUpgrades(p, [0.5, 2, 2]).find(u => u.key === 'metal');
    const metalBase = seul.find(u => u.key === 'metal');
    assert.notEqual(metalCher.score, metalBase.score, 'un autre besoin change le score');
    assert.equal(metalCher.payback, metalBase.payback, 'mais pas l\'amortissement affiché');
  });

  /* Un relevé du jeu toutes les cinq secondes : le moteur le lit aussitôt,
     mais le squelette de la vue ne se repose que s'il change. Le faux DOM du
     harnais n'a pas d'enfants : on lui en donne un à chaque écriture. */
  const surveille = onglet => {
    const s = fixtureState(); s.planets.forEach(p => { p.stock.at = NOW; }); s.__tab = onglet;
    const g = loadApp(s, NOW, ['S', 'applyGame', 'render', 'simulateDay', 'view']);
    const v = g.view;
    let h = v.innerHTML;
    g.poses = 0;
    Object.defineProperty(v, 'innerHTML', { get: () => h, set: x => { h = x; g.poses++; v.firstElementChild = {}; } });
    g.render();
    // le stock avance, lu à une heure neuve, comme le service worker le range
    g.releve = m => g.applyGame({ meta: {}, order: g.S.planets.map((p, i) => 'g' + i), timers: [], moves: [],
      planets: Object.fromEntries(g.S.planets.map((p, i) => ['g' + i, { name: p.name, coords: p.coords, b: Object.assign({}, p.b),
        stock: { m: 9000 + m, c: p.stock.c, d: p.stock.d, at: NOW - 60e3 + m } }])) });
    g.releve(0);
    return g;
  };

  t('réactivité : sur Aujourd\'hui, un relevé lit le stock sans reposer le squelette', () => {
    const g = surveille('today');
    const avant = g.poses, plan = g.simulateDay();
    g.releve(5000);
    assert.equal(g.poses, avant, 'même squelette : rien de reposé');
    assert.equal(g.S.planets[0].stock.m, 14000, 'le stock relu est dans l\'état');
    assert.notEqual(g.simulateDay(), plan, 'et le moteur l\'a relu');
    g.render();
    assert.equal(g.poses, avant + 1, 'un dessin demandé par le joueur repose toujours');
  });

  t('réactivité : sur Empire, le stock est dans le squelette : un relevé le repose', () => {
    const g = surveille('empire');
    const avant = g.poses;
    g.releve(5000);
    assert.equal(g.poses, avant + 1, 'le champ du stock doit dire le nouveau chiffre');
  });
};
