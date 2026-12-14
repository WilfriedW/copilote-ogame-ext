/* ENH-589 : « Une cible à la fois ». Option coupée par défaut (choix de
   Wilfried, 2026-12-14) : allumée, l'empire sert la cible de tête seule,
   sans que les sources gardent leurs chantiers, et jusqu'à
   `uneCible.sources` planètes livrent ensemble. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const W = ['simulateDay', 'S', 'choisirSources', 'dayValue', 'uneCibleReglages', 'prioFocus', 'prioOrdonne', 'prioEnTete', 'prioRef',
    'ordreConseille', 'proposeOrdre', 'prioHtml', 'veilleCibles', 'propositionHtml', 'appliqueOrdre', 'fermeOrdre'];
  const autre = (id, coords, b, stock, ships) => ({ id, name: id, coords, tmax: 40, b, sats: 0, ships, shipsAt: 0, stock: Object.assign({ at: JOUR }, stock) });
  /* Deux cibles, sur la colonie (posée d'abord) et sur « trois » ; deux
     planètes riches qui livrent, la mère et « quatre ». Sans l'option,
     chacune des deux cibles a son convoi (ISS-154). */
  const scene = (focus, ...mods) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const [m, c] = s.planets;
    Object.assign(c.b, { robot: 6, metal: 10, crystal: 8, deut: 6, solar: 10, smetal: 8, scrystal: 8, sdeut: 8, shipyard: 0 });
    c.stock = { m: 9000, c: 4000, d: 500, at: JOUR };
    Object.assign(m.b, { smetal: 8, scrystal: 8, sdeut: 8 });
    m.stock = { m: 600000, c: 250000, d: 400000, at: JOUR };
    m.ships = { lc: 60, sc: 4 };
    s.planets.push(autre('trois', '1:150:8', Object.assign({}, c.b), { m: 9000, c: 4000, d: 500 }, {}));
    s.planets.push(autre('quatre', '1:151:8', Object.assign({}, m.b), { m: 600000, c: 250000, d: 400000 }, { lc: 60, sc: 4 }));
    s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }, { kind: 'b', pid: 'trois', k: 'robot', lvl: 10 }];
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    s.syncAt = JOUR; s.slots = { fleet: [0, 10], at: JOUR };
    if (focus) s.day.uneCible = true;
    mods.forEach(f => f(s));
    return loadApp(s, JOUR, W);
  };
  const vers = (se, coords) => se.acts.filter(a => a.kind === 'transfer' && a.dest === coords);

  t('ENH-589 : réglage coupé par défaut, case lue comme un oui/non', () => {
    const g = scene(false);
    assert.ok(!g.S.day.uneCible);
    assert.equal(g.dayValue('uneCible', '1'), true);
    assert.equal(g.dayValue('uneCible', '0'), false);
    assert.equal(g.uneCibleReglages().sources, 4);
  });

  t('ENH-589 : sans l\'option, chaque cible a son convoi', () => {
    const se = scene(false).simulateDay().sessions[0];
    assert.equal(vers(se, '1:142:6').length, 1, 'la colonie');
    assert.equal(vers(se, '1:150:8').length, 1, 'trois');
  });

  t('ENH-589 : avec l\'option, seule la cible de tête est servie', () => {
    const se = scene(true).simulateDay().sessions[0];
    assert.ok(vers(se, '1:142:6').length >= 1, 'la colonie, en tête');
    assert.equal(vers(se, '1:150:8').length, 0, 'trois attend que la tête soit payée');
  });

  t('ENH-589 : la tête qui n\'a besoin de rien laisse passer la suivante', () => {
    const se = scene(true, s => { s.planets[1].stock = { m: 900000, c: 900000, d: 900000, at: JOUR }; }).simulateDay().sessions[0];
    assert.equal(vers(se, '1:142:6').length, 0);
    assert.equal(vers(se, '1:150:8').length, 1, 'trois est servie');
  });

  t('ENH-589 : avec l\'option, une source donne aussi ce qu\'elle gardait pour ses chantiers', () => {
    // Une seule source, juste ce qu'il faut : sa garde retient une part du métal.
    const peu = s => {
      s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 10 }];
      s.planets[1].b.robot = 9;
      s.planets.splice(2, 2);
      s.planets[0].stock = { m: 150000, c: 50000, d: 100000, at: JOUR };
    };
    const off = vers(scene(false, peu).simulateDay().sessions[0], '1:142:6')[0];
    const on = vers(scene(true, peu).simulateDay().sessions[0], '1:142:6')[0];
    assert.ok(on, 'un convoi avec l\'option');
    // 81 k de métal sans l'option, la soute des transporteurs libres avec
    assert.ok(off && on.res[0] > off.res[0] * 1.5, `plus de métal avec l'option : ${off && off.res} contre ${on.res}`);
  });

  t('ENH-589 : plus de deux sources quand l\'option le demande', () => {
    const g = scene(false);
    const c = n => ({ q: n, libre: [100, 0, 0], soute: 1e9, dist: n, fuel: 0 });
    const v = x => x[0] + x[1] + x[2];
    const somme = l => l.reduce((t, s) => t + s.charge[0], 0);
    assert.equal(somme(g.choisirSources([250, 0, 0], [c(1), c(2), c(3)], v)), 200, 'deux au plus par défaut');
    const trois = g.choisirSources([250, 0, 0], [c(1), c(2), c(3)], v, 4);
    assert.equal(trois.length, 3);
    assert.equal(somme(trois), 250, 'la troisième complète');
  });

  /* ---------- l'ordre des cibles ---------- */

  // « trois » a presque tout sur place : c'est elle qui peut lancer la première.
  const troisPrete = s => { s.planets[2].stock = { m: 25000, c: 7000, d: 12000, at: JOUR }; };

  t('ENH-589 : Focus place une cible en tête de toute la liste', () => {
    const g = scene(true);
    const ref = g.prioRef('b', 'trois', 'robot');
    assert.ok(!g.prioEnTete(ref));
    assert.match(g.prioHtml(g.simulateDay()), /data-prio-focus="b\|trois\|robot"/, 'le bouton, option allumée');
    g.prioFocus(ref);
    assert.equal(g.S.prio[0].pid, 'trois');
    assert.ok(g.prioEnTete(ref));
    assert.doesNotMatch(g.prioHtml(g.simulateDay()), /data-prio-focus="b\|trois\|robot"/, 'plus de bouton sur la tête');
  });

  t('ENH-589 : pas de bouton Focus option coupée', () => {
    const g = scene(false);
    assert.doesNotMatch(g.prioHtml(g.simulateDay()), /data-prio-focus/);
  });

  t('ENH-589 : l\'ordre conseillé met d\'abord la cible à qui il manque le moins', () => {
    const g = scene(true, troisPrete);
    assert.deepEqual(g.ordreConseille(JOUR), ['b|trois|robot', 'b|colo|robot']);
    assert.deepEqual(scene(true).ordreConseille(JOUR), ['b|colo|robot', 'b|trois|robot'], 'à égalité, l\'ordre du joueur');
  });

  t('ENH-589 : la proposition date chaque cible, sans toucher l\'ordre du joueur', () => {
    const g = scene(true, troisPrete);
    const avant = JSON.stringify(g.S.prio);
    const p = g.proposeOrdre();
    assert.equal(JSON.stringify(g.S.prio), avant, 'S.prio intact');
    assert.ok(p.change);
    assert.equal(p.lignes[0].cle, 'b|trois|robot');
    assert.ok(p.lignes[0].lancement != null && p.lignes[0].lancement >= JOUR, 'un lancement daté : ' + p.lignes[0].lancement);
    assert.ok(p.lignes.every(l => 'finActuelle' in l));
  });

  t('ENH-589 : une cible posée fait proposer l\'ordre, option allumée seulement', () => {
    const pose = g => { g.S.prio.push({ kind: 'b', pid: 'quatre', k: 'robot', lvl: 12 }); };
    const off = scene(false); off.veilleCibles(); pose(off); off.veilleCibles();
    assert.equal(off.propositionHtml(), '', 'option coupée : rien');
    const on = scene(true); on.veilleCibles(); pose(on); on.veilleCibles();
    assert.match(on.propositionHtml(), /compare l'ordre/);
    on.fermeOrdre();
    assert.equal(on.propositionHtml(), '');
  });

  t('ENH-589 : « Appliquer cet ordre » réordonne les cibles', () => {
    const g = scene(true, troisPrete);
    g.prioOrdonne(['b|trois|robot']);
    assert.deepEqual(g.S.prio.map(e => e.pid), ['trois', 'colo'], 'la nommée devant, les autres derrière dans leur ordre');
  });

  /* ISS (2026-12-14, D 92 11 en focus) : la tête n'avait plus besoin de convoi
     (2,7 M en route), la suivante était servie, et la planète de la tête,
     sans garde en focus, lui envoyait le stock de sa propre cible. */
  t('ENH-589 : la planète de la tête ne donne pas ce que sa cible attend', () => {
    const g = scene(true, s => {
      // la colonie a de quoi lancer Robots 7, et des transporteurs ; seule source
      s.planets[1].stock = { m: 60000, c: 20000, d: 30000, at: JOUR };
      s.planets[1].ships = { lc: 60 };
      s.planets[0].ships = {};
      s.planets.splice(3, 1);
      // trois vise Robots 10 depuis 9 : 204 800 M, bien plus que la colonie n'a
      s.planets[2].b.robot = 9;
    });
    const se = g.simulateDay().sessions[0];
    const vol = vers(se, '1:150:8').find(a => a.p === 1);
    assert.ok(vol, 'trois est servie par la colonie');
    // Robots 7 : 25 600 M, 7 680 C, 12 800 D restent sur la colonie
    assert.ok(vol.res[0] <= 60000 - 25600 && vol.res[1] <= 20000 - 7680, 'la colonie garde Robots 7 : ' + vol.res);
  });
};
