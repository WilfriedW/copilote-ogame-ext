/* Panneau qui fige au clic (2026-12-11) : avec onze cibles, chaque relevé du
   jeu (toutes les cinq secondes) bloquait le panneau près d'une seconde. Le
   classement d'une planète relisait des centaines de fois les mêmes règles et
   repassait les libellés de son relevé à l'expression régulière. Sous
   `sousTenue`, une seule lecture ; hors d'elle, rien n'est gardé. Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const charge = (modif) => {
    const s = fixtureState();
    if(modif) modif(s);
    return loadApp(s, SOIR, ['S', 'regle', 'sousTenue', 'speciesOfPlanet'], null, true);
  };

  t('réactivité : une règle se lit une fois par classement, pas au-delà', () => {
    const g = charge();
    const id = 'RES_STORAGE_FULL';
    assert.ok(g.regle(id), 'la règle existe');
    const [a, b] = g.sousTenue(() => [g.regle(id), g.regle(id)]);
    assert.equal(a, b, 'dans un classement, la même lecture');
    assert.notEqual(g.regle(id), g.regle(id), 'hors d\'un classement, une lecture neuve');
    // un réglage changé entre deux classements se lit au suivant
    g.S.settings.regles = Object.assign({}, g.S.settings.regles, {[id]: {on:false}});
    assert.equal(g.sousTenue(() => g.regle(id).on), false);
  });

  t('réactivité : l\'espèce d\'un relevé se déduit une fois par classement', () => {
    const g = charge();
    const p = g.S.planets[0];
    p.gid = p.gid || '33620001';
    let lus = 0;
    const rows = [{label:'Centre de recherche (Niveau 12)'}, {label:'Mine de métal (Niveau 30)'}];
    g.S.prod = Object.assign({}, g.S.prod, {[p.gid]: {at:Date.now(), get rows(){ lus++; return rows; }}});
    const sans = g.speciesOfPlanet(p), une = lus;
    assert.equal(sans, 'humans', 'le centre de recherche dit les Humains');
    assert.ok(une > 0, 'la déduction lit le relevé');
    lus = 0;
    const vus = g.sousTenue(() => [g.speciesOfPlanet(p), g.speciesOfPlanet(p), g.speciesOfPlanet(p)]);
    assert.deepEqual(vus, ['humans', 'humans', 'humans']);
    assert.equal(lus, une, `relevé relu ${lus / une} fois dans un même classement`);
    lus = 0; g.speciesOfPlanet(p); g.speciesOfPlanet(p);
    assert.equal(lus, 2 * une, 'hors d\'un classement, chaque lecture relit le relevé');
  });
};
