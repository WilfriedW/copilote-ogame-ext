/* ISS-372 : une planète qui livre garde ses chantiers prévus, pas seulement le
   prochain, et l'encart « Livrer depuis » de la page du jeu part de ce
   qu'elle peut donner, plus de son stock brut. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  const regles = garde => {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
    if (garde) r.gardeSource = Object.assign({}, r.gardeSource, garde);
    /* ENH-453 : les mines passent devant les installations par défaut. La
       chaîne de la colonie (Robots 7, 8, 9) est le décor de ces vérifications :
       on la garde en rangeant les installations avant les mines. */
    /* La vague (une recherche longue part d'un coup) est coupée dans ce décor :
       ces vérifications portent sur les convois au fil de l'eau. */
    r.vague = { heures: 0 };
    r.ordreChantiers = ['cible', 'besoin', 'installation', 'mine', 'energie', 'plafond', 'hangar'];
    return r;
  };
  /** La mère épargne pour Astrophysique 12. La colonie, dans la même galaxie,
      a 50 k et une file de bâtiments vide : Robots 7 maintenant, puis 8 et 9
      dans les cinq heures. */
  const scene = (garde, stock) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    Object.assign(m.b, { lab: 12, smetal: 10, scrystal: 10, sdeut: 9, solar: 24, metal: 22, crystal: 20, deut: 18 });
    /* ISS-596 : un rapatriement déduit ce que la mère produira d'ici la cible
       payable. Sans mine de métal, tout le métal qui manque vient de la
       colonie, comme ces vérifications l'attendent (accord de Wilfried,
       2026-12-16). */
    m.b.metal = 0;
    m.stock = { m: 500000, c: 500000, d: 3000000, at: JOUR };
    Object.assign(s.tech, { energy: 12, astro: 11, espionage: 8, impulse: 6, computer: 10 });
    s.prio = [{ kind: 't', k: 'astro', lvl: 12 }];
    m.gid = '1001'; c.gid = '1002';
    c.coords = '2:100:6';
    Object.assign(c.b, { metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 9, scrystal: 9, sdeut: 5, shipyard: 2, robot: 6 });
    c.ships = { lc: 200 };
    c.stock = Object.assign({ m: 20000, c: 30000, d: 1000, at: JOUR }, stock);
    s.settings.convoiMin = 10000;
    return loadApp(s, JOUR, ['simulateDay', 'S', 'donorsOf', 'gameSkin', 'levelCost', 'B'], undefined, undefined, undefined, regles(garde));
  };
  const vols = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'transfer' && a.p === 1);

  t('ISS-372 : rules.json règle la garde des sources', () => {
    assert.deepEqual(regles().gardeSource, { chantiers: 3, heures: 12 });
  });

  t('ISS-372 : la source garde ses chantiers suivants, le petit convoi ne part plus', () => {
    assert.equal(vols(scene()).length, 0, 'Robots 8 et 9 de la colonie retiennent ses 50 k');
    assert.equal(vols(scene({ chantiers: 1 })).length, 1, 'avec le seul prochain chantier gardé, le convoi part comme avant');
  });

  t('ISS-372 : seuls les chantiers qui démarrent dans l\'horizon sont gardés', () => {
    // Robots 8 démarre vers 1,9 h : sous une heure d'horizon, seul Robots 7 est gardé
    assert.equal(vols(scene({ heures: 1 })).length, 1);
  });

  t('ISS-372 : un chantier suivant ne garde que ce que la production n\'aura pas couvert', () => {
    const g = scene({ chantiers: 2 }, { m: 150000, c: 100000, d: 100000 });
    const r7 = g.levelCost(g.B.robot, 7), r8 = g.levelCost(g.B.robot, 8);
    const [a] = vols(g);
    assert.ok(a, 'un rapatriement vers la mère');
    // Ce que la colonie garde : plus que le seul prochain chantier, moins que les deux payés d'avance
    const garde = 150000 - a.res[0];
    assert.ok(garde > r7[0] && garde < r7[0] + r8[0], `métal gardé ${garde}, entre ${r7[0]} et ${r7[0] + r8[0]}`);
  });

  t('ISS-372 : le plan publie ce que la colonie peut donner, et l\'encart de la page en part', () => {
    const g = scene();
    const plan = g.simulateDay(), c = g.S.planets[1], m = g.S.planets[0];
    assert.deepEqual(plan.dispo[c.id].slice(0, 2), [0, 0], 'tout est gardé pour ses chantiers : ' + plan.dispo[c.id]);
    const brut = g.donorsOf()[m.gid].find(x => x.n === c.name);
    assert.ok(brut.st[0] >= 20000, 'sans plan, le stock brut comme avant');
    const don = g.gameSkin([], [], [], plan).donors[m.gid].find(x => x.n === c.name);
    assert.deepEqual(don.st, plan.dispo[c.id]);
  });

  /* Cas de Wilfried (2026-12-08, save 9) : HQ 88 4 avait 5 M de métal, mais
     son prochain chantier, une Centrale solaire 31 à 14,4 M, ne se payait
     qu'en trois jours. La garde le retenait en entier : plus un gramme de
     métal à livrer, et l'encart n'offrait que le deutérium. */
  t('Livrer tout le manque : un premier chantier hors de portée dans l\'horizon ne gèle pas le stock', () => {
    const stock = { m: 400000, c: 400000, d: 1000 };
    // Robots 7 manque de deutérium : la colonie ne se le paie qu'au bout de plusieurs heures
    const [a] = vols(scene({ chantiers: 1 }, stock));
    assert.ok(a && a.res[0] < 400000, 'dans l\'horizon, la colonie garde Robots 7 : ' + (a && a.res));
    // le même chantier, payable seulement au-delà d'une minute d'horizon, ne retient plus rien
    const [b] = vols(scene({ chantiers: 1, heures: 1 / 60 }, stock));
    assert.ok(b && b.res[0] === 400000, 'hors de l\'horizon, tout le métal part : ' + (b && b.res));
  });
};
