/* ENH-245, 2e partie : des satellites refusés au sol sont un pont. La centrale
   qui couvre la consommation sans eux, marge comprise, passe devant les mines,
   et ils ne justifient plus une mine. Autorisés, ils restent l'énergie de base
   que le joueur a choisie. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const WANT = ['S', 'simulateDay', 'production', 'remplacementSats', 'satsReglages', 'satsOk'];
  /* Poutinia après le Terraformeur 5 (exemple de l'issue) : 130 satellites ;
     sans eux, il manquerait 1 200 d'énergie. La solaire est déjà haute, la
     fusion est la moins chère par point. */
  const charge = (modifier, rules) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = 130;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6,
      terra: 5, lab: 1, smetal: 14, scrystal: 14, sdeut: 14 });
    p.cases = { pris: 150, max: 220 }; p.stock = { m: 5e6, c: 5e6, d: 2e6, at: SOIR };
    if (modifier) modifier(s);
    const g = loadApp(s, SOIR, WANT, undefined, undefined, undefined, rules);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = sans().eCons - 1200 - sans().eProd;
    return g;
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.satellites = Object.assign({}, r.satellites, over);
    return r;
  };
  const batis = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'b' && a.p === 1);

  /* ENH-352 (accord de Wilfried pour adapter ce test) : le plan ne pose plus
     la centrale tant que l'énergie tient avec les satellites. Le cas garde son
     sens quand elle ne tient plus : 20 satellites au lieu de 130. */
  const peu = s => { s.planets[1].sats = 20; };
  t('ENH-245 : cas Poutinia, la fusion remplace les satellites refusés, 14 puis 15', () => {
    const g = charge(peu);
    const r = g.remplacementSats(g.S.planets[1]);
    assert.equal(r.k, 'fusion');
    assert.deepEqual([r.lvl, r.vise], [14, 15]);
    assert.equal(r.manque, Math.ceil(1200 + 0.05 * g.production(g.S.planets[1]).eCons), 'les 1 200 manquants, plus 5 % de la consommation');
    const b = batis(g);
    assert.equal(b[0] && b[0].what, 'Centrale électrique de fusion 14', b.map(a => a.what).join(', '));
    assert.match(b[0].why, /^Remplace les 20 satellites solaires : sans eux, il manquerait .+ d'énergie, marge de 5 % comprise\. Centrale électrique de fusion 15 les couvre/, b[0].why);
    // une fois la 14 posée, la 15 suit
    const h = charge(s => { peu(s); s.planets[1].b.fusion = 14; });
    assert.equal(batis(h)[0].what, 'Centrale électrique de fusion 15');
  });

  t('ENH-245 : satellites autorisés, ils restent l\'énergie de base', () => {
    const g = charge(s => { s.settings.sats = true; });
    assert.ok(!batis(g).some(a => /^Remplace les/.test(a.why)), batis(g).map(a => a.what + ' : ' + a.why).join(' | '));
  });

  t('ENH-245 : la marge de remplacement se règle dans rules.json', () => {
    const g = charge(null, regles({ margeEnergie: 0 }));
    assert.equal(g.remplacementSats(g.S.planets[1]).manque, 1200);
    assert.equal(charge(null, regles({ margeEnergie: 'x' })).satsReglages().margeEnergie, 0.05);
  });

  t('ENH-245 : sans satellite, ou couverte sans eux, rien à remplacer', () => {
    const g = charge(s => { s.planets[1].sats = 0; });
    assert.equal(g.remplacementSats(g.S.planets[1]), null);
    const h = charge();
    h.S.planets[1].eAdj += 5000;
    assert.equal(h.remplacementSats(h.S.planets[1]), null);
  });

  t('ENH-245 : satellites refusés, ils ne justifient plus une mine', () => {
    /* Sans les satellites, la consommation est tout juste couverte : rien à
       remplacer (marge nulle), mais la mine suivante demanderait de l'énergie
       que seuls les satellites fournissent. */
    const juste = g => { const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
      q.eAdj = 0; q.eAdj = sans().eCons + 10 - sans().eProd; return g; };
    const mine = /^(Mine de métal|Mine de cristal|Synthétiseur de deutérium) /;
    const ok = juste(charge(s => { s.settings.sats = true; s.planets[1].sats = 400; }, regles({ margeEnergie: 0 })));
    assert.ok(batis(ok).some(a => mine.test(a.what)), 'autorisés : ' + batis(ok).map(a => a.what).join(', '));
    const non = juste(charge(s => { s.planets[1].sats = 400; }, regles({ margeEnergie: 0 })));
    assert.equal(non.remplacementSats(non.S.planets[1]), null, 'rien à remplacer');
    assert.ok(!batis(non).some(a => mine.test(a.what)), 'refusés : ' + batis(non).map(a => a.what).join(', '));
  });
};
