/* ISS-758 : après une réinitialisation, ou quand une case tient la recherche
   d'une autre race, le copilote proposait encore une recherche de forme de vie
   qu'aucune case ne tient : le jeu montre son détail au niveau 0, « Rechercher »
   grisé. Seule la grille dit ce qui est dans les cases. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const ids = () => new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { lfFondPage };')();
  const cas = (lvl, cost, plus) => Object.assign({ lvl, state: 'ok', next: lvl + 1, cost, secs: 600 }, plus);
  const humains = s => {
    s.planets[0].gid = '33009';
    s.planets[0].lf = {
      // le Centre de recherche, sans lequel aucune recherche ne se lance
      11101: cas(40, [9e9, 9e9, 0], { nom: 'Secteur résidentiel' }),
      11103: cas(10, [9e9, 9e9, 0], { nom: 'Centre de recherche' }),
      11201: cas(1, [5000, 2500, 0], { nom: 'Recherche intergalactique' }),
      11202: cas(7, [50, 50, 0], { nom: 'Extracteurs à haute performance' })
    };
    // posée en priorité, pour qu'elle soit proposée dans sa case
    s.prio = [{ kind: 'lf', pid: 'mere', k: 11202, lvl: 9 }];
    return s;
  };
  const lancees = plan => plan.sessions.flatMap(x => x.acts).filter(a => a.kind === 'lf' && a.p === 0).map(a => a.id);
  /* Ce que le service worker publie après la grille et le détail ouvert par la
     carte : le prix du niveau 1 est lu, c'est lui qui rendait la carte payable. */
  const releveComplet = () => {
    const { lfFondPage } = ids();
    const lu = { 11201: { lvl: 1, state: 'ok' }, 13201: { lvl: 7, state: 'ok' }, 11202: { next: 1, cost: [50, 50, 0], secs: 600, horsGrille: true } };
    const lf = lfFondPage(humains(fixtureState()).planets[0].lf, lu, { lfresearch: true }, SOIR);
    return { planets: { 33009: { lf, lfComplet: { lfresearch: 1 } } }, timers: [], moves: [] };
  };

  t('ISS-758 : une recherche que la grille lue en entier ne montre plus est hors case', () => {
    const { lfFondPage } = ids();
    const lf = lfFondPage({ 11202: { lvl: 7, seen: { 8: [1, 2, 3] } } }, { 13201: { lvl: 7 } }, { lfresearch: true }, 900);
    assert.equal(lf[11202].horsCase, true);
    assert.deepEqual(lf[11202].seen, { 8: [1, 2, 3] }, 'ses prix vus restent');
    assert.equal(lf[13201].horsCase, undefined);
    const revue = lfFondPage(lf, { 11202: { lvl: 0 } }, { lfresearch: true }, 1000);
    assert.equal(revue[11202].horsCase, undefined, 'revue dans une tuile, elle revient dans la grille');
  });

  t('ISS-758 : le panneau de détail seul ne fait pas une case de la grille', () => {
    const { lfFondPage } = ids();
    const lf = lfFondPage({ 11202: { lvl: 7 } }, { 13201: { lvl: 7 }, 11202: { cost: [9, 9, 9], next: 1, horsGrille: true } }, { lfresearch: true }, 900);
    assert.equal(lf[11202].horsCase, true);
    assert.deepEqual(lf[11202].cost, [9, 9, 9], 'son prix se garde');
    assert.equal(lf[11202].horsGrille, undefined, 'la marque de lecture ne se garde pas');
    const partiel = lfFondPage({ 11202: { lvl: 7 } }, { 11202: { cost: [9, 9, 9], horsGrille: true } }, null, 900);
    assert.equal(partiel[11202].horsCase, undefined, 'sans grille lue, rien ne se décide');
  });

  t('ISS-758 : témoin, la recherche dans sa case se propose', () => {
    const g = loadApp(humains(fixtureState()), SOIR, ['simulateDay']);
    assert.ok(lancees(g.simulateDay()).includes(11202), JSON.stringify(lancees(g.simulateDay())));
  });

  t('ISS-758 : plus de carte pour une recherche qu\'aucune case ne tient après un relevé complet', () => {
    const g = loadApp(humains(fixtureState()), SOIR, ['S', 'applyGame', 'simulateDay']);
    g.applyGame(releveComplet());
    assert.equal(g.S.planets[0].lf[11202].horsCase, true);
    assert.ok(!lancees(g.simulateDay()).includes(11202), JSON.stringify(lancees(g.simulateDay())));
  });

  t('ISS-758 : la page de recherche ne relève pas le détail d\'une recherche hors grille comme une case', () => {
    const r = runPage({ search: '?page=ingame&component=lfresearch', tiles: [11201, 13201], niveaux: { 11201: 1, 13201: 7 },
      costs: [{ cls: 'metal resource', value: 6947 }] });
    r.detailArrive(11202, [['metal resource', 6947]]);
    const snaps = r.envois().filter(m => m.type === 'snapshot').map(m => m.data);
    const s = snaps[snaps.length - 1];
    assert.ok(s.lf[11202], 'le détail se lit, pour ses prix : ' + JSON.stringify(Object.keys(s.lf)));
    assert.equal(s.lf[11202].horsGrille, true);
    assert.equal(s.lf[11201].horsGrille, undefined, 'une tuile de la grille est une case');
    assert.deepEqual(s.lfComplet, { lfresearch: true });
  });
};
