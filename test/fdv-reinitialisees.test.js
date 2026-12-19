/* ISS-619 : le joueur réinitialise les recherches de forme de vie d'une
   planète, ou change de forme de vie. La page lue en entier fait alors foi :
   une case de sa file qu'elle ne montre plus n'a plus de niveau. Une lecture
   partielle (panneau de détail seul, autre page) ne remet rien à zéro.
   Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const ids = () => new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { lfFondPage };')();
  const avant = () => ({
    11202: { lvl: 7, nom: 'Extracteurs à haute performance', seen: { 8: [945000, 1350000, 675000] } },
    11201: { lvl: 4 },
    11101: { lvl: 12 }
  });

  t('ISS-619 : une page de recherche lue en entier remet à zéro la case qu\'elle ne montre plus', () => {
    const { lfFondPage } = ids();
    const lf = lfFondPage(avant(), { 11201: { lvl: 5 } }, { lfresearch: true }, 900);
    assert.equal(lf[11202].lvl, 0, 'la recherche réinitialisée n\'a plus de niveau');
    assert.deepEqual(lf[11202].seen, { 8: [945000, 1350000, 675000] }, 'les prix vus restent, ils valent pour les autres planètes');
    assert.equal(lf[11202].nom, 'Extracteurs à haute performance');
    assert.equal(lf[11201].lvl, 5, 'la case lue prend son niveau');
    assert.equal(lf[11201].at, 900);
    assert.equal(lf[11101].lvl, 12, 'un bâtiment n\'est pas dans la file relue');
  });

  t('ISS-619 : une lecture partielle ne remet rien à zéro', () => {
    const { lfFondPage } = ids();
    const lf = lfFondPage(avant(), { 11201: { next: 5, cost: [1, 2, 3] } }, null, 900);
    assert.equal(lf[11202].lvl, 7);
    assert.equal(lf[11201].lvl, 4, 'le panneau de détail ne dit pas le niveau');
    assert.deepEqual(lf[11201].cost, [1, 2, 3]);
  });

  t('ISS-619 : une page de bâtiments lue en entier oublie les bâtiments de l\'ancienne forme de vie', () => {
    const { lfFondPage } = ids();
    const lf = lfFondPage(Object.assign(avant(), { 11102: { lvl: 9, monte: true } }), { 12101: { lvl: 1 } }, { lfbuilding: true }, 900);
    assert.equal(lf[11101].lvl, 0);
    assert.equal(lf[11102].lvl, 0);
    assert.equal(lf[11102].monte, undefined, 'une case remise à zéro ne monte plus');
    assert.equal(lf[11202].lvl, 7, 'les recherches ne sont pas dans la file relue');
    assert.equal(lf[12101].lvl, 1);
  });

  t('ISS-619 : le service worker fond le relevé d\'une page de forme de vie par lfFondPage', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.ok(/cur\.lf = lfFondPage\(cur\.lf, s\.lf, s\.lfComplet, s\.at\)/.test(src),
      'sans elle, la fusion garde à jamais le niveau d\'une case que la page ne montre plus');
    assert.ok(/cur\.lfComplet = /.test(src), 'le panneau doit savoir quelle file a été lue en entier');
  });

  t('ISS-619 : le panneau oublie le niveau d\'une case qu\'un relevé complet ne connaît plus', () => {
    const g = loadApp(fixtureState(), SOIR, ['S', 'applyGame']);
    const p = g.S.planets[0]; p.gid = '33009';
    p.lf = { 11202: { lvl: 7, state: 'ok' }, 11101: { lvl: 12 } };
    g.applyGame({ planets: { 33009: { lf: { 11201: { lvl: 5 } }, lfComplet: { lfresearch: 1 } } }, timers: [], moves: [] });
    assert.equal(g.S.planets[0].lf[11202].lvl, 0, 'plus de « Lancer Extracteurs à haute performance 8 »');
    assert.equal(g.S.planets[0].lf[11101].lvl, 12);
    assert.equal(g.S.planets[0].lf[11201].lvl, 5);
  });

  t('ISS-619 : sans relevé complet, le panneau garde les niveaux connus', () => {
    const g = loadApp(fixtureState(), SOIR, ['S', 'applyGame']);
    const p = g.S.planets[0]; p.gid = '33009';
    p.lf = { 11202: { lvl: 7, state: 'ok' } };
    g.applyGame({ planets: { 33009: { lf: { 11201: { lvl: 5 } } } }, timers: [], moves: [] });
    assert.equal(g.S.planets[0].lf[11202].lvl, 7);
  });

  t('ISS-619 : la page de recherche de forme de vie dit qu\'elle a lu sa grille en entier', () => {
    const snap = r => r.envois().find(m => m.type === 'snapshot').data;
    const complet = runPage({ search: '?page=ingame&component=lfresearch', tiles: [11201, 11202], niveaux: { 11201: 3, 11202: 0 }, details: false });
    assert.deepEqual(snap(complet).lfComplet, { lfresearch: true });
    const bat = runPage({ search: '?page=ingame&component=lfbuildings', tiles: [11101], niveaux: { 11101: 3 }, details: false });
    assert.deepEqual(snap(bat).lfComplet, { lfbuilding: true });
    const vide = runPage({ search: '?page=ingame&component=lfresearch', tiles: [], details: false });
    assert.equal(snap(vide).lfComplet, null, 'sans grille, rien n\'est complet');
    const autre = runPage({ search: '?page=ingame&component=research', tiles: [113], niveaux: { 113: 3 }, details: false });
    assert.equal(snap(autre).lfComplet, null);
  });
};
