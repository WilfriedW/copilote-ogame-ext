/* ISS-566 : la carte d'un transport envoyé restait jusqu'à ce que le plan
   d'après le relevé soit calculé. Le relevé qui voit partir l'envoi le dit
   tout de suite ; un envoi seulement expiré ne compte pas comme parti.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'envoiPrepare', 'envoisSuivis', 'envoisEnAttente', 'envoisPartisDepuis'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); p.shipsAt = SOIR - 60e3; });
    s.planets[1].ships = Object.assign({}, s.planets[1].ships, { lc: 40 });
    return loadApp(s, SOIR, W);
  };
  t('ISS-566 : le relevé qui voit les vaisseaux quitter le quai nomme le trajet', () => {
    const g = charge(), de = g.S.planets[1], dest = g.S.planets[0];
    g.envoiPrepare({ de: de.coords, dest: dest.coords, mission: 3, ships: { lc: 30 }, charge: [1000, 0, 0] }, SOIR - 30e3);
    const avant = g.envoisEnAttente();
    assert.deepEqual([...avant], [de.coords + '>' + dest.coords]);
    // relevé de la page Flotte : 10 transporteurs restent
    de.ships = Object.assign({}, de.ships, { lc: 10 }); de.shipsAt = SOIR;
    g.envoisSuivis(SOIR);
    assert.deepEqual(g.envoisPartisDepuis(avant, SOIR), [de.coords + '>' + dest.coords]);
  });
  t('ISS-566 : un envoi qui attend encore, ou qui expire, n\'est pas parti', () => {
    const g = charge(), de = g.S.planets[1], dest = g.S.planets[0];
    g.envoiPrepare({ de: de.coords, dest: dest.coords, mission: 3, ships: { lc: 30 }, charge: [1000, 0, 0] }, SOIR - 30e3);
    const avant = g.envoisEnAttente();
    de.shipsAt = SOIR; // la page relue montre le quai intact
    g.envoisSuivis(SOIR);
    assert.deepEqual(g.envoisPartisDepuis(avant, SOIR), [], 'quai intact : toujours en attente');
    const tard = SOIR + 3 * 3600e3;
    g.envoisSuivis(tard);
    assert.equal((g.S.envois || []).length, 0, 'expiré, il sort du suivi');
    assert.deepEqual(g.envoisPartisDepuis(avant, tard), [], 'expiré n\'est pas parti');
  });
};
