/* ENH-341 : l'encart de livraison de la page du jeu prévient quand l'envoi
   demandé passe sous le plancher des convois. Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, runPage }) => {
  t('ENH-341 : le panneau publie le plancher des convois pour la page du jeu', () => {
    const g = app(s => { relie(s); Object.assign(s.settings, { convoiMin: 1e6, convoiCarburant: .05 }); });
    const c = g.gameSkin([]).convoi;
    assert.equal(c.min, 1e6);
    assert.equal(c.carburant, .05);
    assert.deepEqual(c.ratio, g.S.settings.ratio);
  });

  const ICI = '33657643';
  // Artillerie laser lourde : 6 000 métal, 2 000 cristal l'unité
  const LOURD = [['resource metal icon sufficient tooltip js_hideTipOnMobile', 6000],
    ['resource crystal icon sufficient tooltip js_hideTipOnMobile', 2000]];
  const LOT = { [ICI]: { nom: 'Framework', cases: { 403: { n: 180, cible: 200, au: 20 } } } };
  const donneuse = (f, o = {}) => ({ n: 'Caribou', st: [2e6, 1e6, 1e6], lc: 60, sc: 0, sec: [600, 900], f: [f, 0], cp: '33607', vers: '1:142:8', mission: 3, ...o });
  // il manque 980 000 métal et 310 000 cristal : 1,445 M éq. métal au ratio 3:2:1
  const page = (convoi, f) => {
    const r = runPage({ planetId: ICI, search: '?page=ingame&component=defenses', tiles: [403],
      niveaux: { 403: { nombre: 20 } }, stock: [100000, 50000, 0],
      skin: { hints: {}, rates: { [ICI]: [12000, 6000, 3000] }, lean: false, cargo: [25000, 5000], defLot: LOT,
        donors: { [ICI]: [donneuse(f || 0)] }, convoi } });
    r.detailArrive(403, LOURD);
    return r.read();
  };
  const RATIO = [3, 2, 1];

  t('ENH-341 : une livraison sous le minimum de convoi garde son bouton et le dit', () => {
    const r = page({ min: 2e6, carburant: .05, ratio: RATIO });
    assert.ok(/^Petit envoi : 1\.4M éq\. métal, sous ton minimum de convoi \(2M\)$/m.test(r.eta), r.eta);
    assert.ok(r.etaLink, 'le joueur peut livrer quand même');
  });

  t('ENH-341 : un vol qui brûle plus que la part de carburant le dit', () => {
    // 2 000 de plein par GT : 57 GT pour 1,29 M (soute nette 23 000), 114 000 deutérium, plus de 5 % de 1,445 M
    const r = page({ min: 1e6, carburant: .05, ratio: RATIO }, 2000);
    assert.ok(/^Vol coûteux : 114\s000 deutérium, plus de 5 % de la charge$/m.test(r.eta), r.eta);
  });

  t('ENH-341 : au-dessus du plancher, ou sans plancher publié, rien de plus', () => {
    assert.ok(!/Petit envoi|Vol coûteux/.test(page({ min: 1e6, carburant: .05, ratio: RATIO }).eta));
    assert.ok(!/Petit envoi|Vol coûteux/.test(page(undefined).eta), 'un panneau plus ancien ne publie rien');
  });
};
