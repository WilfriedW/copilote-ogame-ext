/* 2026-12-10 : Wilfried trouve le panneau lent. Sur sa sauvegarde (9
   planètes), une journée simulée redemandait `vocations()` plus de deux mille
   fois, chaque appel une boucle de `production` par planète. Le classement ne
   dépend que du sol : il se garde tant que planètes, réglages et recherches
   n'ont pas bougé. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const charge = () => {
    const s = fixtureState();
    s.planets[0].coords = '1:1:2'; s.planets[1].coords = '1:1:8';
    return loadApp(s, SOIR, ['S', 'vocations', 'simulateDay'], null, true);
  };

  t('vocations : le même classement, gardé tant que le sol ne change pas', () => {
    const g = charge();
    const a = g.vocations();
    const b = g.vocations();
    assert.deepEqual(b, a);
    b[g.S.planets[0].id].keys.push('faux');
    assert.deepEqual(g.vocations(), a, 'un appelant qui touche au résultat ne fausse pas le suivant');
    // les mines qui montent pendant la simulation n'y changent rien
    g.S.planets[0].b.metal += 5;
    assert.deepEqual(g.vocations(), a);
  });

  t('vocations : des coordonnées changées refont le classement', () => {
    const g = charge();
    const a = JSON.stringify(g.vocations());
    g.S.planets[0].coords = '1:1:8'; g.S.planets[1].coords = '1:1:2';
    assert.notEqual(JSON.stringify(g.vocations()), a);
  });

  t('vocations : un appel par journée simulée ne refait pas la boucle de production', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'plan', 'vocations.js'), 'utf8');
    assert.match(src, /vocTenu\.cle === cle\) return vocCopie\(vocTenu\.out\)/);
  });
};
