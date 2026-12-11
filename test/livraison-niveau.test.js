/* Les cibles se livrent niveau par niveau (choix de Wilfried, 2026-12-11),
   et le stock livré n'est pas un trop-plein. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const W = ['simulateDay', 'S', 'production', 'livraisonMode'];
  /* La colonie à Robots 6, cible Robots 10 ; la mère riche et pleine de grands transporteurs. */
  const charge = (...mods) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const A = s.planets[1], Bm = s.planets[0];
    Object.assign(A.b, { robot: 6, metal: 10, crystal: 8, deut: 6, solar: 10, smetal: 8, scrystal: 8, sdeut: 8, shipyard: 0 });
    Object.assign(Bm.b, { smetal: 8, scrystal: 8, sdeut: 8 });
    A.stock = { m: 9000, c: 4000, d: 500, at: JOUR };
    Bm.stock = { m: 600000, c: 250000, d: 400000, at: JOUR };
    Bm.ships = { lc: 60, sc: 4 };
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    mods.forEach(m => m(s));
    return loadApp(s, JOUR, W);
  };
  const versColonie = se => se.acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6');

  t('Livraison : une cible Robots 10 depuis Robots 6 ne reçoit que Robots 7', () => {
    const g = charge();
    assert.equal(g.livraisonMode(), 'niveau');
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'un convoi');
    assert.match(a.why, /Usine de robots 6 → 7, vers ta cible 10/);
    // Robots 7 : 25 600 M, 7 680 C, 12 800 D, moins ce que la colonie a déjà
    assert.ok(a.res[0] <= 25600 - 9000 && a.res[1] <= 7680 && a.res[2] <= 12800, 'le seul niveau suivant : ' + a.res);
  });

  t('Livraison : le métal déjà sur place ne repart pas, seul ce qui manque arrive', () => {
    const g = charge(s => { s.planets[1].stock = { m: 30000, c: 1000, d: 500, at: JOUR }; });
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'un convoi pour le cristal et le deut');
    assert.equal(a.res[0], 0, 'pas de métal : ' + a.res);
    assert.ok(a.res[1] > 0, 'du cristal : ' + a.res);
  });

  t('Livraison : le métal livré au-dessus du hangar ne se dépense pas au plafond', () => {
    /* Hangar de métal 0 (10 k) : les 30 k livrés pour Robots 7 le dépassent.
       Le cristal manque encore, il est en route. Sans retenue, la règle du
       plafond paie une mine avec le métal de la cible, et un convoi repart. */
    const g = charge(s => {
      // une centrale de plus : l'énergie ne passe pas devant
      Object.assign(s.planets[1].b, { smetal: 0, solar: 16 });
      s.planets[1].stock = { m: 30000, c: 3000, d: 20000, at: JOUR };
      s.arrived = [{ mission: 3, origin: '1:142:8', dest: '1:142:6', arrival: JOUR / 1000 + 1800, cargo: [0, 6000, 0] }];
    });
    const ss = g.simulateDay().sessions.slice(0, 3);
    const plafond = ss.flatMap(se => se.acts).filter(a => a.kind === 'b' && a.p === 1 && /au plafond/.test(a.why || ''));
    assert.equal(plafond.length, 0, 'rien payé avec le métal de la cible : ' + plafond.map(a => a.what).join(' | '));
    assert.equal(versColonie(ss[0]).length, 0, 'rien ne repart pour Robots 7');
  });
};
