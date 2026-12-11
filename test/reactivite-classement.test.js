/* Panneau qui fige au clic (2026-12-11) : avec onze cibles, chaque relevé du
   jeu (toutes les cinq secondes) bloquait le panneau près d'une seconde. Le
   classement d'une planète relisait des centaines de fois les mêmes règles et
   repassait les libellés de son relevé à l'expression régulière. Sous
   `sousTenue`, une seule lecture ; hors d'elle, rien n'est gardé. Lancé par
   test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR }) => {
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

  /* ENH-517 : le plan d'un relevé se calcule par tranches. Entre deux, l'état
     réel est en place ; le plan découpé est celui d'un trait ; un état qui
     bouge en route relance le calcul. */
  const chargeDecoupe = () => {
    const s = fixtureState();
    s.prio = [{kind:'b', pid:s.planets[0].id, k:'robot', lvl:(s.planets[0].b.robot || 0) + 2}];
    return loadApp(s, SOIR, ['S', 'etapesJournee', 'journeeSimulee', 'planPlusTard', 'simulateDay', 'dernierPlan'], null, true);
  };
  t('ENH-517 : entre deux tranches, la simulation laisse l\'état réel en place', () => {
    const g = chargeDecoupe();
    const planetes = g.S.planets, tech = g.S.tech, it = g.etapesJournee({});
    let n = 0, r;
    while(!(r = it.next()).done){
      n++;
      assert.equal(g.S.planets, planetes, 'pause ' + n + ' : les vraies planètes');
      assert.equal(g.S.tech, tech, 'pause ' + n + ' : la vraie recherche');
    }
    assert.ok(n > 3, `${n} pauses : la journée se découpe par connexion`);
    assert.equal(JSON.stringify(r.value), JSON.stringify(g.journeeSimulee()), 'découpé ou d\'un trait, le même plan');
  });
  ta('ENH-517 : le plan découpé finit dans le plan gardé, et repart si l\'état bouge', async () => {
    /* Une vraie page a requestAnimationFrame : posé le temps de l'appel
       seulement, pour que les vérifications asynchrones qui tournent en même
       temps gardent leur rendu immédiat. */
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    // le canal des tranches ne retient pas Node : un minuteur le fait, le temps du test
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      const attendu = JSON.stringify(g.journeeSimulee());
      const fin = () => new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      await fin();
      assert.equal(JSON.stringify(g.dernierPlan()), attendu, 'le plan découpé est gardé');
      const garde0 = g.dernierPlan();
      assert.equal(g.simulateDay(), garde0, 'simulateDay le rend sans recalcul');
      // un niveau changé pendant le calcul : le plan rendu est celui du nouvel état
      const p = fin();
      g.S.planets[0].b.metal += 1;
      const neuf = JSON.stringify(g.journeeSimulee());
      await p;
      assert.notEqual(neuf, attendu);
      assert.equal(JSON.stringify(g.dernierPlan()), neuf, 'le calcul est reparti sur l\'état neuf');
      const garde = g.dernierPlan();
      assert.equal(g.simulateDay(), garde, 'et il est gardé pour cet état-là');
    } finally { clearInterval(vivant); }
  });
};
