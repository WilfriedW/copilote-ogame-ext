/* ISS-197 : une carte de hangar dit d'abord pourquoi elle est là. Sur C 90 1,
   la priorité Nanites 1 (1 M de métal d'un coup) demandait le Hangar de métal,
   mais la carte affichait « Hangar plein dans moins de 8 h » alors que le stock
   dépassait déjà la capacité, et la priorité restait cachée derrière le ⓘ.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'pickBuildings', 'production', 'stockNow', 'whyLead'];
  /** Trois débordements de métal sur la mère en sept jours : le hangar de secours est justifié. */
  const RECURRENT = Array.from({ length: 3 }, (_, i) => ({ pid: 'mere', k: 0, d: SOIR - (i + 1) * 864e5, f: i ? SOIR - (i + 1) * 864e5 + 36e5 : null }));
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].b.solar = 30;
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  /** La mère au-dessus de son hangar de métal, sans cristal ni deutérium : aucune mine n'est payable. */
  const auPlafond = s => {
    Object.assign(s.planets[0].b, { smetal: 6 });
    Object.assign(s.planets[0].stock, { m: 833000, c: 0, d: 0 });
    s.__win = { __surplusLog: RECURRENT };
  };
  const hangar = g => {
    const p = g.S.planets[0];
    return g.pickBuildings(Object.assign({}, p, { st: g.stockNow(p) }), { T: SOIR, iv: 1.5, goals: [] }).find(x => x.k === 'smetal');
  };

  t('ISS-197 : un stock déjà au-dessus du hangar ne se dit pas « plein dans moins de… »', () => {
    const g = charge(auPlafond), h = hangar(g);
    assert.ok(h, 'préalable : le hangar de secours sort');
    assert.doesNotMatch(h.why, /plein dans moins de/, h.why);
    assert.match(h.why, /^Le métal est au plafond \(833 k pour 470 k\)/, h.why);
  });

  t('ISS-197 : la priorité qui demande le hangar passe en tête de la raison', () => {
    const g = charge(s => {
      auPlafond(s);
      s.prio = [{ kind: 'b', pid: 'mere', k: 'nanite', lvl: 1 }];
      s.planets[0].b.robot = 10; s.tech.computer = 10;
    });
    const h = g.simulateDay().sessions[0].acts.find(a => a.k === 'smetal');
    assert.ok(h, 'le hangar de métal est lancé');
    assert.equal(h.what, 'Hangar de métal 7');
    assert.equal(g.whyLead(h.why), 'Tu as mis Nanites 1 en priorité.', h.why);
    assert.match(h.why, /Nanites 1 demande 1,00 M de métal d'un coup, le hangar n'en loge que 470 k\./, h.why);
    // Le niveau 7 loge 865 k : la carte dit qu'il faudra le 8.
    assert.match(h.why, /jusqu'au Hangar M 8/, h.why);
    // Le secours reste dit, mais derrière.
    assert.ok(h.why.indexOf('Nanites 1') < h.why.indexOf('au plafond'), h.why);
  });
};
