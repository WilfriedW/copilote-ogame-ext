/* ENH-201 : pas de hangar pour loger une ressource que l'empire produit déjà
   en trop, sur une planète qui n'y est pas dédiée. L'excédent part par
   Ressources en trop. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  /** Trois débordements de la ressource k sur la planète pid en sept jours. */
  const deborde = (pid, k) => Array.from({ length: 3 }, (_, i) => ({ pid, k, d: SOIR - (i + 1) * 864e5, f: SOIR - (i + 1) * 864e5 + 36e5 }));
  /* La colonie passe en position 2 : planète à cristal (+30 %), et la mère,
     en position 8, est la planète à métal. L'empire produit trois fois plus
     de métal que sa part au ratio 3:2:1. */
  const charge = (log, mod) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].b.solar = 30;
    s.planets[1].coords = '1:142:2';
    s.__win = { __surplusLog: log };
    if (mod) mod(s);
    return loadApp(s, SOIR, ['S', 'hangarSiJustifie', 'vocations', 'besoinEmpire']);
  };
  const p = (g, id) => g.S.planets.find(x => x.id === id);

  t('ENH-201 : préalable, la colonie est la planète à cristal et l\'empire a du métal en trop', () => {
    const g = charge([]);
    assert.deepEqual(g.vocations().colo.keys, ['crystal']);
    assert.ok(g.besoinEmpire()[0] < 0.95, 'besoin en métal : ' + g.besoinEmpire()[0]);
  });

  t('ENH-201 : des débordements de métal sur la planète à cristal ne justifient plus le hangar', () => {
    const g = charge(deborde('colo', 0));
    assert.equal(g.hangarSiJustifie(p(g, 'colo'), 0), null);
  });

  t('ENH-201 : sur la planète à métal, les mêmes débordements le justifient toujours', () => {
    const g = charge(deborde('mere', 0)), h = g.hangarSiJustifie(p(g, 'mere'), 0);
    assert.ok(h, 'le hangar de métal de la mère sort');
    assert.equal(h.k, 'smetal');
  });

  t('ENH-201 : une ressource dont l\'empire manque garde son hangar, même hors vocation', () => {
    // Le deutérium manque (besoin > 1) : la colonie, qui n'est pas la planète à deutérium, le loge quand même.
    const g = charge(deborde('colo', 2));
    assert.ok(g.hangarSiJustifie(p(g, 'colo'), 2), 'le hangar de deutérium sort');
  });

  t('ENH-201 : le seuil d\'excédent se règle (RES_STORAGE_FULL.excedentEmpire)', () => {
    const g = charge(deborde('colo', 0), s => { s.settings.regles = { RES_STORAGE_FULL: { p: { excedentEmpire: 0.5 } } }; });
    assert.ok(g.hangarSiJustifie(p(g, 'colo'), 0), 'à 0,5, le métal de l\'empire n\'est plus « en trop »');
  });

  t('ENH-201 : le hangar qu\'exige la mine suivante sort toujours, même hors vocation', () => {
    /* Hangar M 0 (10 000) : la mine de métal 15 de la colonie coûte plus que
       ce que le hangar loge. */
    const g = charge([], s => { Object.assign(s.planets[1].b, { metal: 14, crystal: 14, deut: 10, solar: 20 }); });
    const h = g.hangarSiJustifie(p(g, 'colo'), 0);
    assert.ok(h, 'le hangar sort');
    assert.match(h.pourquoi, /coûte plus que la capacité/);
  });
};
