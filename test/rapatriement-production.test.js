/* ISS-596 : un rapatriement ne fait plus venir ce que la planète de la cible
   produira elle-même avant que la cible soit payable. Astrophysique 16 chez
   Wilfried : le cristal et le deutérium la retiennent des jours, le métal de
   la planète du labo arrive bien avant ; le faire venir privait les autres
   planètes de leurs chantiers de métal. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  /** La mère épargne pour Astrophysique 12 (1,9 M métal, 3,8 M cristal). Une
      colonie lointaine a 3 M de métal, 1,5 M de cristal et des transporteurs.
      Le cristal de l'empire ne suffit pas : la recherche attend des jours. */
  const scene = mere => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    Object.assign(m.b, { lab: 12, smetal: 14, scrystal: 14, sdeut: 12, solar: 24, metal: 22, crystal: 20, deut: 18 });
    m.stock = Object.assign({ m: 500000, c: 200000, d: 3000000 }, mere, { at: JOUR });
    Object.assign(s.tech, { energy: 12, astro: 11, espionage: 8, impulse: 6, computer: 10 });
    s.prio = [{ kind: 't', k: 'astro', lvl: 12 }];
    m.gid = '1001'; c.gid = '1002'; c.coords = '2:100:6';
    Object.assign(c.b, { metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 14, scrystal: 14, sdeut: 10, shipyard: 2, robot: 10 });
    c.ships = { lc: 2000 };
    c.stock = { m: 3000000, c: 1500000, d: 10000, at: JOUR };
    s.settings.convoiMin = 10000;
    /* La vague (une recherche longue part d'un coup) est coupée dans ce décor :
       ces vérifications portent sur les convois au fil de l'eau. */
    const r = Object.assign(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')), { vague: { heures: 0 } });
    return loadApp(s, JOUR, ['simulateDay', 'S'], undefined, undefined, undefined, r);
  };
  const rapatrie = g => g.simulateDay().sessions[0].acts.find(a => a.kind === 'transfer' && a.p === 1 && a.res);

  t('ISS-596 : le métal que la planète du labo produira d\'ici là ne voyage pas', () => {
    const a = rapatrie(scene());
    assert.ok(a, 'le cristal qui retient la recherche part toujours');
    assert.ok(a.res[1] > 500000, 'cristal rapatrié : ' + a.res);
    assert.equal(a.res[0], 0, 'le métal reste sur la colonie : ' + a.res);
  });

  t('ISS-596 : une cible presque payable fait venir tout ce qui manque, métal compris', () => {
    // 3,7 M de cristal sur la mère : la recherche est à portée, plus le temps de produire le métal
    const a = rapatrie(scene({ c: 3700000 }));
    assert.ok(a && a.res[0] > 1000000, 'métal rapatrié : ' + (a && a.res));
  });
};
