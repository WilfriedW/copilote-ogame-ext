/* ENH-70 : le palier d'une cible d'installation livré en un seul convoi.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, SOIR }) => {
  const W = ['simulateDay', 'S', 'palierDe', 'besoinPalier', 'choisirSources', 'rangeCost', 'B', 'flotteLibre',
    'levelCost', 'production', 'prioHtml', 'VIEWS', 'livraisonMode'];
  /* La colonie à Robots 6 avec la cible Robots 10, la mère riche et pleine de
     grands transporteurs. Des hangars à la mesure du palier des deux côtés :
     sans eux, le plafond de la destination raboterait la livraison et le test
     ne parlerait plus de ce qu'il croit. */
  const base = s => {
    const A = s.planets[1], Bm = s.planets[0];
    Object.assign(A.b, { robot: 6, metal: 10, crystal: 8, deut: 6, solar: 10, smetal: 8, scrystal: 8, sdeut: 8, shipyard: 0 });
    Object.assign(Bm.b, { smetal: 8, scrystal: 8, sdeut: 8 });
    A.stock = { m: 9000, c: 4000, d: 500, at: s.planets[0].stock.at };
    Bm.stock = { m: 600000, c: 250000, d: 400000, at: Bm.stock.at };
    Bm.ships = { lc: 60, sc: 4 };
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
    // un palier d'essai, sous le minimum de convoi (ENH-341) : plancher retiré
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
  };
  const charge = (now, ...mods) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = now; });
    base(s);
    mods.forEach(m => m(s));
    return loadApp(s, now, W);
  };
  const versColonie = se => se.acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6');
  const troisieme = (stock, ships) => s => {
    s.planets.push({ id: 'trois', name: 'Troisième', coords: '1:150:8', tmax: 40,
      b: Object.assign({}, s.planets[0].b), sats: 0, ships, shipsAt: 0, stock: Object.assign({ at: s.planets[0].stock.at }, stock) });
  };

  /* ---------- le calcul, sans simulation ---------- */

  t('ENH-70 : le palier Robots 6 → 10 coûte la somme des niveaux 7 à 10', () => {
    const g = charge(JOUR);
    const p = g.palierDe(6, false, 'robot', 10, 'palier');
    assert.deepEqual(p.cost, [384000, 115200, 192000]);
    assert.equal(p.de, 6); assert.equal(p.a, 10);
    assert.deepEqual(g.palierDe(6, false, 'robot', 10, 'niveau').cost, [25600, 7680, 12800], 'mode niveau : Robots 7 seul');
    assert.equal(g.palierDe(6, true, 'robot', 10, 'palier').de, 7, 'un niveau en chantier est déjà payé');
    assert.equal(g.palierDe(10, false, 'robot', 10, 'palier'), null, 'cible atteinte : rien');
  });

  t('ENH-70 : le besoin retire le stock libre, ce qui est en route et la production jusqu\'à l\'arrivée', () => {
    const g = charge(JOUR);
    const r = g.besoinPalier([384000, 115200, 192000], [9000, 4000, 500], [0, 10000, 0], [1000, 500, 200], 2, null);
    assert.deepEqual(r.besoin, [384000 - 9000 - 2000, 115200 - 4000 - 10000 - 1000, 192000 - 500 - 400]);
    assert.deepEqual(r.plafond, []);
    const p = g.besoinPalier([384000, 0, 0], [9000, 0, 0], [0, 0, 0], [0, 0, 0], 0, [75000, 75000, 75000]);
    assert.deepEqual(p.besoin, [66000, 0, 0], 'plafonné à la place du hangar');
    assert.deepEqual(p.plafond, [0]);
  });

  t('ENH-70 : une source qui couvre seule passe devant une paire plus proche', () => {
    const g = charge(JOUR), v = x => x[0] + x[1] + x[2];
    const loin = { q: 'loin', libre: [500, 500, 500], soute: 2000, dist: 90, fuel: 50 };
    const pres1 = { q: 'p1', libre: [300, 300, 300], soute: 2000, dist: 5, fuel: 5 };
    const pres2 = { q: 'p2', libre: [300, 300, 300], soute: 2000, dist: 6, fuel: 5 };
    const r = g.choisirSources([400, 400, 400], [pres1, pres2, loin], v);
    assert.deepEqual(r.map(x => x.q), ['loin']);
    assert.deepEqual(r[0].charge, [400, 400, 400]);
  });

  t('ENH-70 : de deux sources qui couvrent seules, la plus proche, même plus gourmande', () => {
    const g = charge(JOUR), v = x => x[0] + x[1] + x[2];
    const pres = { q: 'pres', libre: [500, 0, 0], soute: 1e6, dist: 5, fuel: 50 };
    const loin = { q: 'loin', libre: [500, 0, 0], soute: 1e6, dist: 10, fuel: 10 };
    assert.deepEqual(g.choisirSources([400, 0, 0], [loin, pres], v).map(x => x.q), ['pres']);
  });

  t('ENH-70 : sans source qui couvre seule, deux au plus, la plus grosse part en premier', () => {
    const g = charge(JOUR), v = x => x[0] + x[1] + x[2];
    const a = { q: 'a', libre: [100, 0, 0], soute: 1e6, dist: 1, fuel: 1 };
    const b = { q: 'b', libre: [300, 0, 0], soute: 1e6, dist: 2, fuel: 1 };
    const c = { q: 'c', libre: [200, 0, 0], soute: 1e6, dist: 3, fuel: 1 };
    const r = g.choisirSources([1000, 0, 0], [a, b, c], v);
    assert.deepEqual(r.map(x => x.q), ['b', 'c']);
    assert.deepEqual(r.map(x => x.charge[0]), [300, 200]);
  });

  t('ENH-70 : la soute rabote la part d\'une source', () => {
    const g = charge(JOUR), v = x => x[0] + x[1] + x[2];
    const r = g.choisirSources([1000, 0, 0], [{ q: 'a', libre: [1000, 0, 0], soute: 400, dist: 1, fuel: 1 }], v);
    assert.deepEqual(r[0].charge, [400, 0, 0]);
  });

  /* ---------- dans le plan du jour ---------- */

  t('ENH-70 : une seule carte Transport livre le palier, et nomme la cible du joueur', () => {
    const g = charge(JOUR);
    const s0 = g.simulateDay().sessions[0], l = versColonie(s0);
    assert.equal(l.length, 1, 'un convoi : ' + l.map(a => a.what).join(' | '));
    const a = l[0];
    assert.match(a.q, /Planète mère/);
    assert.match(a.why, /Usine de robots 6 → 10/);
    assert.ok(!/Robots 7/.test(a.what + a.why), 'jamais le seul pas en cours : ' + a.what + ' / ' + a.why);
    assert.equal(a.mission, 3);
    // le montant : le palier moins le stock et la production de la colonie d'ici l'arrivée
    const pr = g.production(g.S.planets[1]), h = (a.end - JOUR) / 3600e3;
    const attendu = g.besoinPalier([384000, 115200, 192000], [9000, 4000, 500], [0, 0, 0], [pr.m, pr.c, pr.d], h, null).besoin;
    assert.deepEqual(a.res, attendu);
  });

  t('ENH-70 : une planète qui a tout envoie seule, les autres rien vers la destination', () => {
    const g = charge(JOUR, troisieme({ m: 100000, c: 100000, d: 100000 }, { lc: 20 }));
    const l = versColonie(g.simulateDay().sessions[0]);
    assert.equal(l.length, 1, l.map(a => a.q + ' ' + a.what).join(' | '));
    assert.match(l[0].q, /Planète mère/);
  });

  t('ENH-70 : aucune ne couvre seule, deux cartes au plus, la plus grosse d\'abord', () => {
    const g = charge(JOUR, s => { s.planets[0].stock = { m: 250000, c: 80000, d: 120000, at: JOUR }; },
      troisieme({ m: 150000, c: 60000, d: 100000 }, { lc: 40 }));
    const l = versColonie(g.simulateDay().sessions[0]);
    assert.equal(l.length, 2, l.map(a => a.q + ' ' + a.what).join(' | '));
    const tot = a => a.res[0] + a.res[1] + a.res[2];
    assert.ok(tot(l[0]) >= tot(l[1]), 'la première source est celle qui couvre le plus');
  });

  t('ENH-70 : mode niveau, la carte ne livre que le niveau suivant', () => {
    const g = charge(JOUR, s => { s.day.livraison = 'niveau'; });
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'une carte');
    assert.ok(a.res[0] <= 25600 - 9000, 'pas plus que Robots 7 moins le stock : ' + a.res);
    assert.equal(g.livraisonMode({}), 'palier', 'le palier par défaut');
  });

  t('ENH-70 : kit d\'expédition et réserve de GT restent à quai', () => {
    const g = charge(JOUR, s => { s.settings.expoRes = 50; });
    const libre = g.flotteLibre(g.S.planets[0]);
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'une carte, avec ce qui reste');
    assert.ok((a.ships.lc || 0) <= libre.lc, a.ships.lc + ' GT envoyés pour ' + libre.lc + ' libres');
  });

  t('ENH-70 : aucun emplacement de flotte libre, une ligne d\'attente le dit', () => {
    const g = charge(JOUR, s => {
      s.syncAt = JOUR; s.slots = { fleet: [7, 7], at: JOUR };
      s.timers = [{ id: 'r', kind: 'x', k: 'fleet', end: JOUR + 2 * 3600e3, done: false }];
    });
    const s0 = g.simulateDay().sessions[0];
    assert.equal(versColonie(s0).length, 0);
    const w = s0.waits.find(x => /Transport pour Robots 10/.test(x.what + ' ' + (x.why || '')));
    assert.ok(w, 'la ligne d\'attente : ' + s0.waits.map(x => x.what + ' ' + (x.why || '')).join(' | '));
    assert.match(w.why, /aucun emplacement de flotte libre avant \d\d:\d\d/);
  });

  t('ENH-70 : un palier plus grand que les hangars de la destination est plafonné, et la carte le dit', () => {
    const g = charge(JOUR, s => { Object.assign(s.planets[1].b, { smetal: 3, scrystal: 3, sdeut: 3 }); });
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'une carte');
    const cap = g.production(g.S.planets[1]).cap;
    assert.ok(a.res[0] <= cap[0], 'pas plus que le hangar : ' + a.res[0] + ' / ' + cap[0]);
    assert.match(a.why, /capacité/);
  });

  t('ENH-70 : à la dernière connexion avant la nuit, seul le niveau suivant part', () => {
    const g = charge(SOIR);
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'une carte');
    assert.ok(a.res[0] <= 25600, 'Robots 7 seulement : ' + a.res);
    assert.match(a.why, /nuit/);
  });

  t('ENH-70 : une cargaison déjà en vol vers la destination se retire du convoi', () => {
    const g = charge(JOUR, s => { s.arrived = [{ mission: 3, origin: '1:142:8', dest: '1:142:6', arrival: JOUR / 1000 + 1800, cargo: [300000, 100000, 150000] }]; });
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'il reste à livrer');
    assert.ok(a.res[0] <= 384000 - 9000 - 300000, 'le vol en cours est compté : ' + a.res);
  });

  t('ENH-70 : un palier en route ne repart pas à la session suivante', () => {
    const g = charge(JOUR);
    const ss = g.simulateDay().sessions;
    assert.equal(versColonie(ss[0]).length, 1);
    assert.equal(ss.slice(1, 4).reduce((n, se) => n + versColonie(se).length, 0), 0, 'pas de second convoi');
  });

  t('ENH-70 : le palier livré reste sur la destination jusqu\'au niveau visé', () => {
    /* Une case de forme de vie à 140 k M sur la colonie : sans retenue, elle
       mange le convoi dès son arrivée et un second transport repart. */
    const g = charge(JOUR, s => { s.planets[1].lf = {11101: { lvl: 24, state: 'ok', next: 25, cost: [139110, 39740, 0], secs: 1834, nom: 'Secteur résidentiel' }}; });
    const ss = g.simulateDay().sessions.slice(0, 4);
    assert.ok(!ss.some(se => se.acts.some(a => a.kind === 'lf' && a.p === 1)), 'la case attend que le palier soit monté');
    assert.equal(ss.reduce((n, se) => n + versColonie(se).length, 0), 1, 'un seul convoi');
  });

  t('ENH-70 : Robots 10 atteint, la cible Nanites 1 reçoit sa carte', () => {
    const g = charge(JOUR, s => {
      s.planets[1].b.robot = 10; s.tech.computer = 10;
      s.prio = [{ kind: 'b', pid: 'colo', k: 'nanite', lvl: 1 }];
    });
    const a = versColonie(g.simulateDay().sessions[0])[0];
    assert.ok(a, 'une carte Transport pour les nanites');
    assert.match(a.why, /Usine de nanites 0 → 1/);
  });

  t('ENH-70 : Ordinateur 9, pas de carte pour les nanites, la ligne d\'attente nomme Ordinateur 10', () => {
    const g = charge(JOUR, s => {
      s.planets[1].b.robot = 10; s.tech.computer = 9;
      s.prio = [{ kind: 'b', pid: 'colo', k: 'nanite', lvl: 1 }];
    });
    const s0 = g.simulateDay().sessions[0];
    assert.ok(!versColonie(s0).some(a => /nanites/i.test(a.why)), 'pas de transport');
    assert.ok(s0.waits.some(w => /Ordinateur 10/.test(w.why || '')), s0.waits.map(w => w.why).join(' | '));
  });

  t('ENH-70 : le bloc « Tes priorités » mentionne le transport', () => {
    const g = charge(JOUR);
    const h = g.prioHtml(g.simulateDay()).replace(/&#39;/g, "'");
    assert.match(h, /Transport depuis Planète mère/);
  });

  /* ---------- ISS-154 : chaque priorité a son convoi ---------- */

  /* La cible du joueur sur la colonie passe en seconde : la mère porte la
     sienne, posée avant. La tête seule recevait, et la colonie n'avait rien,
     alors que la mère a de quoi payer Robots 10 en un vol. */
  const secondeCible = s => {
    s.planets[1].b.robot = 9;
    s.prio = [{ kind: 'b', pid: 'mere', k: 'robot', lvl: 12 }, { kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
  };

  t('ISS-154 : une priorité posée en second reçoit aussi son convoi', () => {
    const g = charge(JOUR, secondeCible);
    const l = versColonie(g.simulateDay().sessions[0]);
    assert.equal(l.length, 1, 'un convoi vers la colonie : ' + l.map(a => a.what).join(' | '));
    assert.match(l[0].why, /Usine de robots 9 → 10/);
  });

  t('ISS-154 : la carte de livraison d\'une priorité passe en tête des cartes', () => {
    const g = charge(JOUR, secondeCible);
    const acts = g.simulateDay().sessions[0].acts;
    assert.ok(acts.length > 1, 'd\'autres cartes à côté : ' + acts.map(a => a.what).join(' | '));
    assert.equal(acts[0].kind, 'transfer', 'la première carte : ' + acts[0].what);
    assert.equal(acts[0].dest, '1:142:6');
  });

  t('ISS-154 : une planète ne reçoit pas et n\'envoie pas de palier dans la même session', () => {
    /* Chacune a ce qui manque à l'autre : la mère du métal, la colonie du
       cristal et du deutérium. Sans la règle, deux convois partaient l'un
       vers l'autre à la même connexion. Des emplacements en nombre : sans
       eux, c'est le manque de place qui retiendrait le second convoi. */
    const g = charge(JOUR, s => {
      s.planets[1].b.robot = 9; s.planets[1].b.solar = 20; s.planets[0].b.smetal = 13;
      s.planets[1].stock = { m: 0, c: 400000, d: 400000, at: JOUR }; s.planets[1].ships = { lc: 60 };
      s.planets[0].stock = { m: 3000000, c: 0, d: 0, at: JOUR };
      s.syncAt = JOUR; s.slots = { fleet: [0, 10], at: JOUR };
      s.prio = [{ kind: 'b', pid: 'mere', k: 'robot', lvl: 8 }, { kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
    });
    const ou = c => g.S.planets.findIndex(x => x.coords === c);
    const ss = g.simulateDay().sessions;
    assert.ok(ss[0].acts.some(a => a.kind === 'transfer'), 'la fixture fait bien voler quelque chose');
    for (const [i, se] of ss.entries()) {
      const vols = se.acts.filter(a => a.kind === 'transfer').map(a => [a.p, ou(a.dest)]);
      for (const [de, vers] of vols)
        assert.ok(!vols.some(([d2, v2]) => d2 === vers && v2 === de), `session ${i} : ${vols.map(v => v.join('→')).join(' et ')}`);
    }
  });

  /* ISS-154, suite : le cas relevé chez Wilfried. Robots 10 coûte 204 800 de
     métal, le Hangar M 4 de la colonie n'en loge que 140 000 : la priorité
     fait un pas de côté par le Hangar M 5, et le convoi ne partait pas tant
     que le pas n'était pas la cible elle-même. Le hangar se monte en
     quelques minutes, le convoi en met plus à arriver : il part pendant. */
  const hangarCourt = s => {
    Object.assign(s.planets[1].b, { robot: 9, smetal: 4 });
    s.planets[1].stock = { m: 33000, c: 900000, d: 400000, at: JOUR };
  };

  t('ISS-154 : un détour par le hangar n\'empêche pas le convoi de la cible', () => {
    const g = charge(JOUR, hangarCourt);
    const s0 = g.simulateDay().sessions[0], l = versColonie(s0);
    assert.equal(l.length, 1, 'un convoi vers la colonie : ' + l.map(a => a.what).join(' | '));
    assert.match(l[0].why, /Usine de robots 9 → 10/);
    // Le hangar suivant loge 255 000 : le convoi complète Robots 10 au lieu de
    // s'arrêter au plafond du Hangar M 4.
    assert.ok(l[0].res[0] + 33000 >= 204800 - 5000, 'de quoi payer Robots 10 : ' + l[0].res);
    assert.ok(l[0].res[0] + 33000 < g.production(g.S.planets[1]).cap[0] * 2, 'pas plus que le hangar suivant');
  });

  t('ISS-154 : une flotte de la source en vol ailleurs ne retient pas le convoi', () => {
    /* Chez Wilfried, cinq planètes avaient des chasseurs en Stationner : le
       mouvement marquait chacune « rapatriement déjà parti », et aucune ne
       livrait plus la priorité. Ce qui vole vers la destination se retire
       déjà du besoin ; un vol ailleurs ne dit rien du convoi. */
    const g = charge(JOUR, hangarCourt, s => {
      s.moves = [{ mission: 4, ret: false, origin: '1:142:8', dest: '1:150:8', arrival: JOUR / 1000 + 1200, cargo: [0, 0, 0], ships: { lf: 50 } }];
    });
    const l = versColonie(g.simulateDay().sessions[0]);
    assert.equal(l.length, 1, 'un convoi vers la colonie : ' + l.map(a => a.what).join(' | '));
  });

  t('ISS-154 : la carte du hangar dit qu\'elle loge le métal qui arrive', () => {
    /* « Tu as mis Robots 10 en priorité » sous Hangar M 5, juste après avoir
       envoyé le métal, se lisait comme un doublon de la livraison. */
    const g = charge(JOUR, hangarCourt);
    // Le hangar sort quand la colonie a fini ses centrales : à la session où il
    // passe, le convoi est en vol.
    const acts = g.simulateDay().sessions.flatMap(se => se.acts);
    const h = acts.find(a => a.kind === 'b' && a.k === 'smetal' && a.p === 1);
    assert.ok(h, 'la carte du hangar : ' + acts.map(a => a.what).join(' | '));
    assert.match(h.why, /^Pour loger le métal livré vers \d\d:\d\d : Robots 10 en demande 205 k, le hangar actuel n'en loge que 140 k. Tu as mis Robots 10 en priorité.$/);
  });

  /* ---------- ISS-191 : le chantier spatial occupé bloque les nanites ---------- */

  /* Le jeu refuse de monter l'Usine de nanites ou le Chantier spatial tant
     que le chantier spatial produit. Chez Wilfried, C 90 1 construisait des
     vaisseaux pour des jours, et le cristal des nanites partait quand même. */
  const FIN_CHANTIER = JOUR + 5 * 3600e3;
  const nanitesOccupees = s => {
    s.planets[1].b.robot = 10; s.tech.computer = 10; s.planets[1].b.shipyard = 4;
    s.prio = [{ kind: 'b', pid: 'colo', k: 'nanite', lvl: 1 }];
    s.timers = (s.timers || []).concat([{ id: 'cs', game: true, kind: 'x', k: 'shipyard', queue: 'shipyard', pid: 'colo', end: FIN_CHANTIER, done: false }]);
  };

  t('ISS-191 : chantier spatial en production, pas de convoi ni de carte pour les nanites', () => {
    const g = charge(JOUR, nanitesOccupees);
    const avant = g.simulateDay().sessions.filter(se => se.T < FIN_CHANTIER);
    assert.ok(avant.length, 'des sessions avant la fin du chantier');
    for (const se of avant) {
      assert.deepEqual(versColonie(se).map(a => a.what), [], 'session ' + new Date(se.T).toISOString());
      assert.ok(!se.acts.some(a => a.kind === 'b' && a.p === 1 && a.k === 'nanite'), 'pas de carte Nanites');
    }
  });

  t('ISS-191 : l\'attente dit que le chantier spatial produit, et jusqu\'à quand', () => {
    const g = charge(JOUR, nanitesOccupees);
    const s0 = g.simulateDay().sessions[0];
    const w = s0.waits.find(x => x.p === 1 && x.k === 'nanite');
    assert.ok(w, s0.waits.map(x => x.what + ' : ' + x.why).join(' | '));
    assert.match(w.why, /chantier spatial produit : il finit à \d\d:\d\d/);
  });

  t('ISS-191 : le chantier spatial libre, le convoi des nanites revient', () => {
    const g = charge(JOUR, nanitesOccupees);
    const apres = g.simulateDay().sessions.filter(se => se.T >= FIN_CHANTIER);
    assert.ok(apres.some(se => versColonie(se).some(a => /Usine de nanites 0 → 1/.test(a.why))), 'un convoi après la fin');
  });

  t('ENH-70 : le réglage de livraison est dans Profil et plan du jour', () => {
    const g = charge(JOUR);
    const h = g.VIEWS.settings();
    assert.match(h, /data-day="livraison"/);
  });
};
