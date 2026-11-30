/* ISS-209 : le Terraformeur demande, en plus du métal, du cristal et du
   deutérium, une énergie de 1 000 × 2^(n-1) que le bilan de la planète doit
   couvrir. Sans elle, le jeu refuse le bouton : ni la tournée ni le plan ne
   doivent l'annoncer. */
module.exports = ({ t, assert, app }) => {
  const POUTINIA = bilan => g => {
    const p = g.S.planets[0];
    p.eAdj = 0; p.eAdj = bilan - g.production(p).eBal;
    return g;
  };
  const base = s => {
    const p = s.planets[0]; p.gid = '101';
    Object.assign(p.b, { nanite: 2, robot: 10, terra: 4 });
    p.cases = { max: 200, pris: 195 };
    p.stock = { m: 9e6, c: 9e6, d: 9e6, at: Date.now() };
    s.tech.energy = 12;
  };

  t('ISS-209 : le coût en énergie du Terraformeur suit 1 000 × 2^(n-1)', () => {
    const g = app(base);
    assert.equal(g.energieRequise(g.B.terra, 1), 1000);
    assert.equal(g.energieRequise(g.B.terra, 5), 16000);
    assert.equal(g.energieRequise(g.B.metal, 5), 0, 'une mine n\'a pas de seuil d\'énergie');
  });

  t('ISS-209 : la tournée publie le seuil d\'énergie et la production de la planète', () => {
    const g = POUTINIA(812)(app(base));
    const e = g.tourData()['101'];
    assert.equal(e.ce['33'], 16000, 'Terraformeur 5 demande 16 000');
    // ISS-226 : le seuil se compare à la production (données adaptées avec l'accord de Wilfried)
    assert.equal(e.ep, Math.round(g.production(g.S.planets[0]).eProd));
    assert.ok(e.ep < 16000);
    assert.ok(!('1' in e.ce), 'une mine n\'a pas de seuil publié');
  });

  /* Les candidats du plan, comme les lit la journée simulée : c'est là que le
     Terraformeur entre (INST_FIELDS_LOW), avant tout arbitrage de session. */
  const terra = g => g.pickBuildings(Object.assign({}, g.S.planets[0], { st: [9e6, 9e6, 9e6] }),
    { T: Date.now(), iv: 1.5, goals: [] }).filter(x => x.k === 'terra');

  t('ISS-209 : sans l\'énergie du niveau, le plan ne propose pas le Terraformeur', () => {
    assert.deepEqual(terra(POUTINIA(812)(app(base))), []);
  });

  t('ISS-209 : avec l\'énergie, le Terraformeur revient', () => {
    assert.ok(terra(POUTINIA(20000)(app(base))).length, 'le Terraformeur est proposé');
  });
};
