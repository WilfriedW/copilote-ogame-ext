/* ENH-503 : l'état se réécrit à chaque battement du jeu, et chaque écriture
   part vers tous les contextes de l'extension. L'historique des expéditions,
   près de la moitié de l'état chez Wilfried, ne change qu'au retour d'une
   flotte : il vit sous sa propre clé et ne se réécrit que s'il a changé.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const KEY = 'ogame-copilot-v1', KEY_EXPO = KEY + '-expo';
  const entree = (at) => ({cle:'1:1:1>1:1:16@' + at, at, sys:'1:1', de:'1:1:1', dest:'1:1:16'});
  const charge = (modif) => {
    const s = fixtureState();
    if(modif) modif(s);
    return loadApp(s, SOIR, ['S', 'save'], null, true);
  };

  t('ENH-503 : l\'historique des expéditions s\'écrit à part, l\'état sans lui', () => {
    const g = charge(s => { s.expoLog = [entree(SOIR - 3600e3)]; });
    g.save();
    const st = g.stockage();
    assert.ok(!('expoLog' in JSON.parse(st[KEY])), 'l\'état écrit ne porte plus l\'historique');
    const e = JSON.parse(st[KEY_EXPO]);
    assert.equal(e.length, g.S.expoLog.length);
    assert.equal(e[0].sys, '1:1');
    assert.ok(Array.isArray(g.S.expoLog) && g.S.expoLog.length, 'en mémoire, rien ne change');
  });

  t('ENH-503 : au démarrage, l\'historique se relit sous sa clé ; une sauvegarde d\'avant garde le sien', () => {
    const avant = charge(s => { s.expoLog = [entree(SOIR - 3600e3)]; });
    assert.equal(avant.S.expoLog.length, 1, 'sauvegarde d\'avant : l\'historique est dans l\'état');
    const apres = charge(s => {
      delete s.expoLog;
      s.__store = {[KEY_EXPO]: JSON.stringify([entree(SOIR - 3600e3), entree(SOIR - 7200e3)])};
    });
    assert.equal(apres.S.expoLog.length, 2, 'l\'historique écrit à part revient');
  });

  t('ENH-503 : ce qui n\'a pas changé ne se réécrit pas', () => {
    const g = charge(s => { s.expoLog = [entree(SOIR - 3600e3)]; });
    g.save();
    // une marque à la place de ce qui est écrit : une réécriture l'effacerait
    g.poseStockage(KEY_EXPO, 'marque');
    g.S.planets[0].stock.m += 1;
    g.save();
    assert.equal(g.stockage()[KEY_EXPO], 'marque', 'un stock qui bouge ne réécrit pas l\'historique');
    assert.ok(JSON.parse(g.stockage()[KEY]).planets, 'l\'état, lui, est écrit');
    g.S.expoLog.push(entree(SOIR - 60e3));
    g.save();
    assert.equal(JSON.parse(g.stockage()[KEY_EXPO]).length, 2, 'un retour de flotte réécrit l\'historique');
  });
};
