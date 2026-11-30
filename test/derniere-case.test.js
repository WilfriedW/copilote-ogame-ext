/* ISS-226 : à une case libre, le plan la garde pour le Terraformeur ; s'il
   manque d'énergie, il chiffre les satellites ; et l'énergie exigée se compare
   à la production de la planète, pas à son bilan (le jeu a accepté un
   Terraformeur 5 à 16 000 avec une production de 16 288 et un bilan de
   +3 886). Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR }) => {
  /* Poutinia : la colonie, une case libre, Terraformeur 4 → 5 (16 000 d'énergie),
     Collecteur, tmax 16 : 26 × 1,1 = 28,6 d'énergie par satellite. */
  const POUTINIA = s => {
    s.settings.cls = 'collector'; s.settings.sats = true;
    const p = s.planets[1]; p.gid = '102'; p.tmax = 16;
    Object.assign(p.b, { metal: 20, crystal: 18, deut: 16, solar: 10, robot: 10, nanite: 1, shipyard: 6, terra: 4 });
    p.cases = { pris: 198, max: 199 };
    p.stock = { m: 9e6, c: 9e6, d: 9e6, at: SOIR };
    s.tech.energy = 12;
  };
  /* La production d'énergie voulue, par l'écart lu dans le jeu. */
  const prod = cible => g => { const p = g.S.planets[1]; p.eAdj = 0; p.eAdj = cible - g.production(p).eProd; return g; };
  const choix = (g, ctx) => g.pickBuildings(Object.assign({}, g.S.planets[1], { st: [9e6, 9e6, 9e6] }),
    Object.assign({ T: SOIR, iv: 1.5, goals: [] }, ctx || {}));

  t('ISS-226 : l\'énergie exigée se compare à la production, pas au bilan', () => {
    // trois cases libres : c'est INST_FIELDS_LOW qui pousse le Terraformeur, hors garde de la dernière case
    const g = prod(16288)(app(s => { POUTINIA(s); s.planets[1].cases = { pris: 196, max: 199 }; }));
    const pr = g.production(g.S.planets[1]);
    assert.ok(pr.eBal < 16000, 'le bilan seul ne couvrirait pas : ' + pr.eBal);
    assert.ok(choix(g).some(x => x.k === 'terra' && x.lvl === 5), 'Terraformeur 5 proposé');
  });

  t('ISS-226 : à une case libre, le plan ne propose que le Terraformeur', () => {
    const c = choix(prod(16288)(app(POUTINIA)));
    assert.deepEqual(c.map(x => x.k), ['terra'], 'rien d\'autre ne prend la dernière case : ' + c.map(x => x.k).join(', '));
  });

  t('ISS-226 : une priorité du joueur passe quand même, avec l\'avertissement', () => {
    const c = choix(prod(16288)(app(POUTINIA)), { prio: { k: 'fusion', lvl: 1, why: 'Tu as mis Fusion 1 en priorité.' } });
    const f = c.find(x => x.k === 'fusion');
    assert.ok(f, 'la priorité est servie : ' + c.map(x => x.k).join(', '));
    assert.match(f.why, /prend la dernière case : plus de Terraformeur possible ensuite/);
    assert.ok(!c.some(x => x.k !== 'fusion' && x.k !== 'terra'), c.map(x => x.k).join(', '));
  });

  t('ISS-226 : deux cases libres, le plan reprend ses bâtiments', () => {
    const c = choix(prod(16288)(app(s => { POUTINIA(s); s.planets[1].cases = { pris: 197, max: 199 }; })));
    assert.ok(c.some(x => x.k !== 'terra'), c.map(x => x.k).join(', '));
  });

  t('ISS-226 : sans l\'énergie, ni Terraformeur ni autre bâtiment sur la dernière case', () => {
    assert.deepEqual(choix(prod(12570)(app(POUTINIA))), []);
  });

  t('ISS-226 : l\'énergie manque, le plan chiffre les satellites puis le Terraformeur', () => {
    const g = prod(12570)(app(POUTINIA));
    assert.equal(g.satsPourEnergie(g.S.planets[1], 3430), 120, '3 430 ÷ 28,6, arrondi au-dessus');
    const s = g.simulateDay().sessions[0].acts.concat(g.simulateDay().sessions[0].waits)
      .find(a => a.kind === 'sats' && a.p === 1);
    assert.ok(s, 'une carte de satellites sur la planète');
    assert.match(s.what, /^120 Satellites solaires, puis Terraformeur 5$/, s.what);
    assert.match(s.why || '', /vérifiée qu'au lancement/, s.why);
  });

  t('ISS-226 : le constat de la dernière case chiffre ce qui manque', () => {
    const g = prod(12570)(app(POUTINIA));
    const c = g.constats().find(x => x.regle === 'INST_FIELDS_FULL' && x.pid === 'colo');
    assert.ok(c, 'le constat sort');
    assert.match(c.why, /Terraformeur 5 : il manque 3[\s\u202f]430 d'énergie, soit 120 satellites/, c.why);
  });

  t('ISS-226 : la tournée publie la production d\'énergie', () => {
    const g = prod(16288)(app(POUTINIA));
    assert.equal(g.tourData()['102'].ep, 16288);
  });
};
