/* ENH-586 : la mine du groupe d'une planète garde un niveau d'avance sur les
   deux autres. Cas réel de Wilfried : C 88 1, position 1 (groupe cristal),
   métal 25 et cristal 25 ; le plan proposait Mine de métal 26 et un convoi de
   544 k de métal. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'pickBuildings', 'stockNow', 'mineDuGroupeEnRetard'];
  const regles = mod => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    const g = r.regles.find(x => x.id === 'RES_MINE_GROUPE');
    if (g && mod) mod(g);
    return r;
  };
  /* Colonie en position 1 (groupe cristal), chaude, mines égales. */
  const charge = (b, stock, modRegle) => {
    const s = fixtureState();
    const c = s.planets[1];
    c.coords = '1:142:1'; c.tmax = 220;
    Object.assign(c.b, { metal: 8, crystal: 8, deut: 4, solar: 14, robot: 2 }, b);
    c.stock = Object.assign({ m: 5000, c: 5000, d: 1000, at: SOIR }, stock);
    return loadApp(s, SOIR, W, undefined, undefined, undefined, regles(modRegle));
  };
  const mines = g => {
    const p = g.S.planets[1];
    return g.pickBuildings(Object.assign({}, p, { st: g.stockNow(p) }), { T: SOIR, iv: 2, goals: [] })
      .filter(o => ['metal', 'crystal', 'deut'].includes(o.k));
  };

  t('ENH-586 : planète à cristal, métal et cristal égaux, le cristal passe devant', () => {
    const g = charge();
    const r = g.mineDuGroupeEnRetard(g.S.planets[1]);
    assert.equal(r && r.k, 'crystal');
    const l = mines(g);
    assert.equal(l[0] && l[0].k, 'crystal', l.map(o => o.k).join(','));
    assert.equal(l[0].lvl, 9);
  });
  t('ENH-586 : le cristal a son niveau d\'avance, la règle ne pousse plus', () => {
    const g = charge({ crystal: 9 });
    assert.equal(g.mineDuGroupeEnRetard(g.S.planets[1]), null);
  });
  t('ENH-586 : cristal impayable, le métal payable ne lui passe pas devant', () => {
    const g = charge(null, { m: 5000, c: 500 });
    const l = mines(g);
    assert.ok(!l.some(o => o.k === 'metal' || o.k === 'deut'), l.map(o => o.k).join(','));
  });
  t('ENH-586 : écart 0, retour à ENH-464 (égalité suffit)', () => {
    const g = charge(null, null, r => { r.parametres.ecart = 0; });
    assert.equal(g.mineDuGroupeEnRetard(g.S.planets[1]), null);
  });
};
