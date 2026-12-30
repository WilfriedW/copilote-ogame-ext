/* ENH-245, 3e partie, revue par ENH-755 : des satellites refusés que les
   centrales ont rendus superflus se vendent au ferrailleur, qu'un chantier en
   ait besoin ou non. Tant qu'il faut une centrale, seule la carte qui la
   construit sort. Le risque se chiffre en débris. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const WANT = ['S', 'satsMargeCartes', 'satsRemplaceCartes', 'dailyMissions', 'production', 'remplacementSats', 'fmt'];
  /* 130 satellites refusés ; les centrales couvrent déjà la consommation sans
     eux, marge comprise. */
  const charge = modifier => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = 130;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 15, robot: 10, nanite: 1, shipyard: 6, terra: 5 });
    if (modifier) modifier(s);
    const g = loadApp(s, SOIR, WANT);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = Math.ceil(sans().eCons * 1.1) - sans().eProd;
    return g;
  };
  /* Un plan réduit : un besoin en attente sur la colonie, à qui il manque du cristal. */
  const plan = (miss, p) => ({ sessions: [{ waits: [{ p: p == null ? 1 : p, what: 'Astrophysique 15', miss }] }] });

  t('ENH-755 : les centrales suffisent, la vente sort même sans besoin en attente', () => {
    const g = charge();
    assert.equal(g.remplacementSats(g.S.planets[1]), null, 'les centrales suffisent');
    const c = g.satsMargeCartes(plan([0, 0, 0]));
    assert.equal(c.length, 1);
    assert.equal(c[0].id, 'sats-ferraille:colo');
    assert.equal(c[0].what, 'Vendre 130 satellites solaires au ferrailleur');
    assert.match(c[0].why, /^Tes centrales couvrent la consommation sans eux\. Le ferrailleur rend environ .+ \(35 %\)\. /, c[0].why);
    // les débris au taux de l'univers (30 % par défaut)
    assert.ok(c[0].why.includes(`partent en débris : ${g.fmt(Math.floor(130 * 2000 * 0.3))} de cristal`), c[0].why);
    assert.ok(c[0].how.some(h => h.includes(`${g.fmt(Math.round(130 * 28.6))} d'énergie`)), c[0].how.join(' | '));
  });

  t('ENH-245 : quand la vente avance un chantier en attente, la carte le dit', () => {
    const c = charge().satsMargeCartes(plan([0, 5e6, 0]))[0];
    assert.match(c.why, /\(35 %\), et Astrophysique 15 part .+ plus tôt\./, c.why);
    assert.ok(c.how[0].startsWith('Marchand › Ferrailleur, depuis '), c.how[0]);
  });

  t('ENH-245 : un besoin d\'une autre planète ne se dit pas ici', () => {
    const c = charge().satsMargeCartes(plan([0, 5e6, 0], 0))[0];
    assert.ok(!/Astrophysique/.test(c.why), c.why);
  });

  t('ENH-755 : la carte ouvre la page Ferrailleur de sa planète', () => {
    const c = charge(s => { s.host = 's1-fr.ogame.gameforge.com'; s.planets[1].gid = '102'; }).satsMargeCartes(plan([0, 0, 0]))[0];
    assert.match(c.url, /component=trader&cp=102&action=scrap$/);
  });

  t('ENH-755 : hangars trop pleins pour la reprise, la carte prévient', () => {
    const dit = m => charge(m).satsMargeCartes(plan([0, 0, 0]))[0].how.some(h => /pas la place/.test(h));
    assert.ok(dit(null), 'hangars de 10 000 dans le décor');
    assert.ok(!dit(s => { Object.assign(s.planets[1].b, { smetal: 14, scrystal: 14, sdeut: 14 }); }));
  });

  /* Chaque retenue contre son témoin : le même décor sans elle vend. */
  const chantier = t => s => { s.timers = [Object.assign({ id: 'x', pid: s.planets[1].id, end: SOIR + 3600e3, done: false }, t)]; };
  t('ENH-755 : une mine en chantier aura besoin d\'eux, pas de vente', () => {
    const c = t => charge(chantier(t)).satsMargeCartes(plan([0, 0, 0])).length;
    assert.equal(c({ kind: 'b', k: 'deut', lvl: 28 }), 0);
    assert.equal(c({ kind: 'b', k: 'robot', lvl: 11 }), 1, 'témoin : un chantier sans énergie');
    assert.equal(c({ kind: 'b', k: 'deut', lvl: 28, done: true }), 1, 'témoin : un chantier fini est déjà dans les niveaux');
  });
  t('ENH-755 : une centrale en chantier ne compte pas d\'avance', () => {
    const g = charge(chantier({ kind: 'b', k: 'fusion', lvl: 20 }));
    g.S.planets[1].eAdj -= 3000;
    assert.deepEqual(g.satsMargeCartes(plan([0, 0, 0])), []);
  });
  t('ENH-755 : des satellites en construction, ou un Terraformeur visé, pas de vente', () => {
    assert.deepEqual(charge(chantier({ kind: 'x', k: 'sats', n: 5 })).satsMargeCartes(plan([0, 0, 0])), []);
    assert.deepEqual(charge(s => { s.prio = [{ kind: 'b', pid: s.planets[1].id, k: 'terra', lvl: 6 }]; }).satsMargeCartes(plan([0, 0, 0])), []);
  });

  t('ENH-755 : construire et vendre ne sortent jamais ensemble', () => {
    for (const d of [0, 3000]) {
      const g = charge(s => { Object.assign(s.planets[1].b, { smetal: 14, scrystal: 14, sdeut: 14 });
        s.planets[1].stock = { m: 7e6, c: 5e6, d: 2e6, at: SOIR }; });
      g.S.planets[1].eAdj -= d;
      const c = g.satsRemplaceCartes(SOIR).concat(g.satsMargeCartes(plan([0, 0, 0])));
      assert.equal(c.length, 1, c.map(x => x.what).join(' | '));
      assert.match(c[0].what, d ? /^Construire Centrale/ : /^Vendre 130/);
    }
  });

  t('ENH-245 : satellites autorisés, ou centrale encore à monter, pas de carte', () => {
    assert.deepEqual(charge(s => { s.settings.sats = true; }).satsMargeCartes(plan([0, 5e6, 0])), []);
    const g = charge();
    g.S.planets[1].eAdj -= 3000;
    assert.ok(g.remplacementSats(g.S.planets[1]), 'il faut encore une centrale');
    assert.deepEqual(g.satsMargeCartes(plan([0, 5e6, 0])), []);
  });

  t('ENH-245 : la carte entre dans les missions du jour', () => {
    const g = charge();
    assert.ok(g.dailyMissions(plan([0, 0, 0])).some(m => m.id === 'sats-ferraille:colo'));
  });
};
