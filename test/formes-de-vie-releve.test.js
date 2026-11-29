/* ISS-178 : la carte « Clique une case » ne réclame que ce que le joueur, ou le bouton
   Actualiser, peut encore apprendre en ouvrant une case. Lancé par test/run.js. */
module.exports = ({ t, assert, app, appRegles, SOIR }) => {
  const cas = (lvl, cost, plus) => Object.assign({ lvl, state: 'ok', next: lvl + 1, cost, secs: 60 }, plus);
  /** Des Humains partout, la synchro fraîche, comme dans l'extension. */
  const empire = (lfDe) => app(s => {
    s.syncAt = SOIR; s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.gid = String(101 + i); p.lf = lfDe(i); });
  }, SOIR, null, true);
  const carte = g => g.dailyMissions().find(m => m.id === 'lfb');

  t('formes de vie : toutes les cases chiffrées, aucune utile, pas de carte « clique une case »', () => {
    const g = empire(() => ({
      11101: cas(25, [1000, 400, 0], { nom: 'Secteur résidentiel' }),
      11102: cas(25, [900, 300, 0], { nom: 'Ferme biosphérique' }),
      11103: cas(3, [50, 50, 0], { nom: 'Centre de recherche' })
    }));
    const c = carte(g);
    assert.ok(!c, 'rien à ouvrir, et pourtant : ' + (c && c.what));
  });
  t('formes de vie : une case sans prix et rien d\'utile ailleurs, la carte reste et nomme Actualiser', () => {
    const g = empire(i => ({
      11101: cas(25, [1000, 400, 0], { nom: 'Secteur résidentiel' }),
      11106: { lvl: 4, state: 'ok', nom: 'Fusion à haute énergie' }
    }));
    const c = carte(g);
    assert.ok(c, 'la case sans prix doit encore être réclamée');
    assert.ok(/1 case sans prix/.test(c.why), c.why);
    assert.ok(/Actualiser/.test(c.how[0]), c.how[0]);
  });

  t('formes de vie : les cases chiffrées mais écartées ne se comptent pas « pas encore chiffrées »', () => {
    const g = empire(() => ({
      11101: cas(25, [1000, 400, 0]),
      11103: cas(3, [50, 50, 0]),
      11106: cas(4, [2000, 800, 0], { eff: 0 })
    }));
    const c = g.lfCandidates(g.S.planets[0], 'lfbuilding');
    assert.deepEqual(c.map(x => x.id), [11106]);
    assert.ok(!/pas encore chiffrée/.test(c[0].why), c[0].why);
  });

  t('formes de vie : l\'effet lu sur une planète vaut pour la même case ailleurs', () => {
    const g = empire(i => i === 0
      ? { 11106: cas(4, [2000, 800, 0], { eff: 0 }) }
      : { 11106: { lvl: 4, state: 'ok' } });
    g.lfMetEnCommun();
    assert.equal(g.S.planets[1].lf[11106].eff, 0, 'effet non partagé');
    assert.deepEqual(g.lfCandidates(g.S.planets[1], 'lfbuilding').map(x => x.id), [11106],
      'chiffrée par la mère, productive : proposée sur la colonie aussi');
  });

  /* Le relevé : la case se choisit au moment d'y aller, plusieurs par page. */
  const releve = lf => app(s => {
    s.host = 's1-fr.ogame.gameforge.com'; s.lfMenu = true;
    s.planets.forEach((p, i) => { p.gid = String(101 + i); });
    s.planets[0].lf = lf;
  });
  const arret = g => g.releveEtapes().find(x => x.page === 'lfbuildings' && x.gid === '101');
  const sansPrix = { 11101: { lvl: 1, state: 'ok' }, 11102: { lvl: 1, state: 'ok' }, 11103: { lvl: 1, state: 'ok' },
    11104: { lvl: 1, state: 'ok' }, 11105: { lvl: 1, state: 'ok' } };

  t('relevé : plusieurs cases sans prix s\'ouvrent dans le même passage, chacune une fois', () => {
    const g = releve(sansPrix);
    const e = arret(g), deja = new Set([String(e.tuile)]), vus = [];
    for (let r; (r = g.lfEncore(e, deja));) { deja.add(String(r.tuile)); vus.push(r); }
    assert.equal(e.tuile, '11101');
    assert.deepEqual(vus.map(r => r.tuile), ['11102', '11103'], 'trois cases au plus par page (rules.json)');
    vus.forEach(r => assert.equal((r.url.match(/openTech=/g) || []).length, 1, r.url));
  });

  t('relevé : le nombre de cases ouvertes par page se règle dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.equal(r.lfCasesParReleve, 3);
    r.lfCasesParReleve = 5;
    const g = appRegles(r, s => {
      s.host = 's1-fr.ogame.gameforge.com'; s.lfMenu = true;
      s.planets.forEach((p, i) => { p.gid = String(101 + i); });
      s.planets[0].lf = sansPrix;
    });
    const e = arret(g), deja = new Set([String(e.tuile)]);
    let n = 0; for (let x; (x = g.lfEncore(e, deja));) { deja.add(String(x.tuile)); n++; }
    assert.equal(n, 4);
  });

  t('relevé : une case chiffrée entre-temps (par une autre planète) n\'est pas rouverte', () => {
    const g = releve(sansPrix);
    const e = arret(g);
    g.S.planets[0].lf[11102] = cas(1, [10, 10, 0]);
    const r = g.lfEncore(e, new Set([String(e.tuile)]));
    assert.equal(r.tuile, '11103');
  });
};
