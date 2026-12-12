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
    return loadApp(s, SOIR, ['S', 'etapesJournee', 'journeeSimulee', 'planPlusTard', 'simulateDay', 'dernierPlan', 'quandPlanNeuf'], null, true);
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
  ta('ENH-517 : le plan découpé finit dans le plan gardé ; un relevé en route ne l\'annule pas (ISS-524)', async () => {
    /* Une vraie page a requestAnimationFrame : posé le temps de l'appel
       seulement, pour que les vérifications asynchrones qui tournent en même
       temps gardent leur rendu immédiat. */
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    // le canal des tranches ne retient pas Node : un minuteur le fait, le temps du test
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      const attendu = JSON.stringify(g.journeeSimulee());
      await new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      assert.equal(JSON.stringify(g.dernierPlan()), attendu, 'le plan découpé est gardé');
      const garde0 = g.dernierPlan();
      assert.equal(g.simulateDay(), garde0, 'simulateDay le rend sans recalcul');
      /* Un relevé arrive pendant le calcul : le calcul en cours va au bout et
         se dessine (les relevés qui se suivent ne le relancent plus sans
         fin), puis un second part sur l'état neuf. */
      g.S.planets[0].b.metal += 1; // un état qui n'a pas encore de plan
      const vus = [];
      const fini = new Promise(ok => decoupe(() => {
        g.planPlusTard(() => vus.push(['premier', g.simulateDay() === g.dernierPlan()]));
        g.S.planets[0].stock.m += 1000;
        g.planPlusTard(() => { vus.push(['second', JSON.stringify(g.dernierPlan())]); if(vus.length >= 3) ok(); });
      }));
      // un calcul annulé ne dessinerait jamais : la vérification échoue au lieu d'attendre sans fin
      let borne;
      await Promise.race([fini, new Promise((_, ko) => { borne = setTimeout(() => ko(new Error('aucun dessin : le calcul en cours a été abandonné')), 20000); })])
        .finally(() => clearTimeout(borne));
      assert.deepEqual(vus[0], ['premier', true], 'le premier calcul se dessine sans recalcul d\'un trait');
      const neuf = JSON.stringify(g.journeeSimulee());
      assert.equal(vus[vus.length - 1][1], neuf, 'le dernier dessin porte le plan de l\'état neuf');
      assert.equal(g.simulateDay(), g.dernierPlan(), 'et il est gardé pour cet état-là');
    } finally { clearInterval(vivant); }
  });

  /* Clic qui fige pendant un relevé (2026-12-12) : le relevé change S et
     lance un plan découpé ; un clic d'onglet qui dessinait pendant ce temps
     ne trouvait pas de plan pour ce S et le refaisait d'un trait, en plus du
     calcul découpé (2 à 3 s mesurées sur la save de Wilfried, processeur
     ralenti). Il dessine désormais le dernier plan ; le calcul en cours
     redessine, puis un second part sur l'état neuf. */
  ta('ISS-536 : un dessin pendant un plan découpé prend le dernier plan, sans recalcul d\'un trait', async () => {
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      await new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      const ancien = g.dernierPlan();
      const vus = [];
      const fini = new Promise(ok => decoupe(() => {
        g.S.planets[0].stock.m += 5000; // le relevé
        g.planPlusTard(() => { vus.push('releve'); });
        // le clic, pendant le calcul : un vrai changement d'état aussi
        g.S.planets[0].b.metal += 1;
        vus.push(['clic', g.simulateDay() === ancien]);
        g.planPlusTard(() => { vus.push('apres'); ok(); });
      }));
      let borne;
      await Promise.race([fini, new Promise((_, ko) => { borne = setTimeout(() => ko(new Error('aucun dessin')), 20000); })])
        .finally(() => clearTimeout(borne));
      assert.deepEqual(vus[0], ['clic', true], 'le clic dessine le dernier plan, sans le refaire d\'un trait');
      assert.equal(JSON.stringify(g.dernierPlan()), JSON.stringify(g.journeeSimulee()), 'le dernier dessin porte le plan de l\'état neuf, clic compris');
    } finally { clearInterval(vivant); }
  });
  ta('ISS-536 : un plan qui a seulement vieilli se redessine en arrière-plan', async () => {
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      await new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      const ancien = g.dernierPlan();
      const dessine = new Promise(ok => { g.quandPlanNeuf(ok); });
      global.__horlogeAvance = 60e3;
      const rendu = decoupe(() => g.simulateDay());
      assert.equal(rendu, ancien, 'le clic dessine tout de suite le plan d\'il y a une minute');
      let borne;
      await Promise.race([dessine, new Promise((_, ko) => { borne = setTimeout(() => ko(new Error('aucun redessin')), 20000); })])
        .finally(() => clearTimeout(borne));
      assert.notEqual(g.dernierPlan(), ancien, 'puis un plan neuf arrive et se dessine');
      assert.equal(g.simulateDay(), g.dernierPlan(), 'gardé ensuite');
    } finally { delete global.__horlogeAvance; clearInterval(vivant); }
  });

  /* ISS-539 : Fait, Non, Ignorer refaisaient le plan d'un trait pour effacer
     une carte. La carte s'efface sous le doigt ; le plan suit par tranches. */
  for(const [attr, cle] of [['data-no', 'no'], ['data-done', 'done'], ['data-ign', 'ign']])
  ta(`ISS-539 : ${attr} efface la carte tout de suite, sans plan d'un trait`, async () => {
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      await new Promise(ok => decoupe(() => g.planPlusTard(ok)));
      const ancien = g.dernierPlan();
      const carte = { hidden: false };
      const bouton = { dataset: { [cle]: 'm:essai' }, closest: sel => sel === '[data-ck], li.refus' ? carte : null };
      const cible = { closest: sel => sel === '[' + attr + ']' ? bouton : null, dataset: {} };
      const dessine = new Promise(ok => { const t0 = Date.now(); const v = setInterval(() => { if(g.dernierPlan() !== ancien){ clearInterval(v); ok(); } }, 20); setTimeout(() => clearInterval(v), 20000); });
      decoupe(() => g.click('view', cible));
      assert.equal(carte.hidden, true, 'la carte s\'efface sous le doigt');
      assert.equal(g.dernierPlan(), ancien, 'aucun plan refait d\'un trait au clic');
      await dessine;
      assert.equal(g.simulateDay(), g.dernierPlan(), 'le plan neuf, calculé par tranches, tient compte du choix');
    } finally { clearInterval(vivant); }
  });

  ta('ISS-539 : trois relevés pendant un calcul ne redessinent qu\'une fois à son arrivée', async () => {
    const decoupe = f => { global.requestAnimationFrame = f => setTimeout(f, 0); try { return f(); } finally { delete global.requestAnimationFrame; } };
    const vivant = setInterval(() => {}, 1000);
    try {
      const g = chargeDecoupe();
      let n = 0; const dessin = () => { n++; };
      await new Promise(ok => decoupe(() => { g.planPlusTard(dessin); g.planPlusTard(dessin); g.planPlusTard(dessin); g.planPlusTard(ok); }));
      assert.equal(n, 1, `${n} dessins pour un même plan`);
    } finally { clearInterval(vivant); }
  });

  /* ISS-548 : le temps d'un dessin, les vols du jeu se lisent une fois. Hors
     d'un dessin, rien n'est gardé ; une simulation lancée pendant un dessin
     ne voit rien de ce qu'il garde. */
  t('ISS-548 : un dessin lit les vols une fois, sans changer ce qu\'il montre', () => {
    const s = fixtureState();
    s.moves = [{mission:3, arrival:(SOIR + 3600e3) / 1000, origin:s.planets[1] ? s.planets[1].coords : '1:1:1', dest:s.planets[0].coords, ships:{transporterLarge:5}, cargo:[1000, 0, 0]}];
    const g = loadApp(s, SOIR, ['S', 'sousDessin', 'mouvements', 'livraisons', 'journeeSimulee', 'simulateDay', 'projectResources'], null, true);
    const p = g.S.planets[0];
    assert.notEqual(g.mouvements(), g.mouvements(), 'hors d\'un dessin, une lecture neuve');
    const hors = JSON.stringify([g.mouvements(), g.livraisons(p), g.projectResources(p, SOIR + 7200e3)]);
    const [a, b, la, lb, dedans] = g.sousDessin(() => [g.mouvements(), g.mouvements(), g.livraisons(p), g.livraisons(p),
      JSON.stringify([g.mouvements(), g.livraisons(p), g.projectResources(p, SOIR + 7200e3)])]);
    assert.equal(a, b, 'dans un dessin, la même lecture');
    assert.equal(la, lb, 'les livraisons d\'une planète aussi');
    assert.equal(dedans, hors, 'et les mêmes valeurs');
    assert.equal(g.livraisons(p).length, 1, 'la livraison est bien comptée');
    // un relevé qui change les vols entre deux dessins se lit au suivant
    g.sousDessin(() => g.mouvements());
    g.S.moves = [];
    assert.equal(g.sousDessin(() => g.livraisons(p)).length, 0, 'les vols neufs se lisent');
    const plan = JSON.stringify(g.journeeSimulee());
    assert.equal(g.sousDessin(() => JSON.stringify(g.journeeSimulee())), plan, 'une simulation pendant un dessin donne le même plan');
  });

  t('ISS-548 : la bande du jeu ne se republie que si elle change, hors stock de la tournée', () => {
    const g = loadApp(fixtureState(), SOIR, ['publieSkin'], null, true);
    const a = {hints:{1:'x'}, tour:{1:{st:[1, 2, 3], at:SOIR}}};
    assert.equal(g.publieSkin(a, SOIR), true, 'la première se publie');
    assert.equal(g.publieSkin(Object.assign({}, a, {tour:{1:{st:[5, 6, 7], at:SOIR + 2000}}}), SOIR + 2000), false, 'le stock seul a bougé : rien');
    assert.equal(g.publieSkin(Object.assign({}, a, {hints:{1:'y'}}), SOIR + 3000), true, 'un conseil a changé : publiée');
    assert.equal(g.publieSkin(Object.assign({}, a, {hints:{1:'y'}, tour:{1:{st:[1, 2, 3], at:SOIR, bq:SOIR + 9e5}}}), SOIR + 4000), true, 'une file qui se remplit : publiée');
    assert.equal(g.publieSkin(Object.assign({}, a, {hints:{1:'y'}, tour:{1:{st:[9, 9, 9], at:SOIR, bq:SOIR + 9e5}}}), SOIR + 4000 + 30e3), true, 'trente secondes plus tard, le stock se republie');
  });

  t('ISS-524 : le relevé se signale lu avant que le plan ne se calcule', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    const corps = src.slice(src.indexOf('function applyGame('), src.indexOf('function applyGame(') + 1500);
    assert.ok(corps.indexOf('releveLu()') > 0 && corps.indexOf('releveLu()') < corps.indexOf('planPlusTard('),
      "l'actualisation n'attend pas le plan pour passer à la page suivante");
  });
};
