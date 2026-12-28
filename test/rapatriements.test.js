/* ISS-137 : un rapatriement n'envoie une ressource que pour une raison qui la
   concerne, la dit, et ne part pas pour presque rien. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const W = ['simulateDay', 'S', 'production', 'convoiSeuils', 'reglesCard'];
  /** La mère épargne pour Astrophysique 12 et a déjà son deutérium ; la
      colonie, dans une autre galaxie par défaut, a le métal et le cristal, et
      un réservoir de deutérium plein à 99 %. */
  const scene = (opts = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    Object.assign(m.b, { lab: 12, smetal: 10, scrystal: 10, sdeut: 9, solar: 24, metal: 22, crystal: 20, deut: 18 });
    /* ISS-596 : un rapatriement déduit ce que la mère produira d'ici la cible
       payable. Sans mine de métal, tout le métal qui manque vient de la
       colonie, comme ces vérifications l'attendent (accord de Wilfried,
       2026-12-16). */
    m.b.metal = 0;
    m.stock = { m: 500000, c: 500000, d: opts.dMere == null ? 3000000 : opts.dMere, at: JOUR };
    Object.assign(s.tech, { energy: 12, astro: 11, espionage: 8, impulse: 6, computer: 10 });
    s.prio = [{ kind: 't', k: 'astro', lvl: 12 }];
    c.coords = opts.coords || '2:100:6';
    Object.assign(c.b, { metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 9, scrystal: 9, sdeut: 5, shipyard: 2, robot: 6 });
    c.ships = { lc: 200 };
    const capD = 255000;
    c.stock = { m: opts.m == null ? 2500000 : opts.m, c: opts.c == null ? 1500000 : opts.c, d: Math.round(capD * (opts.plein == null ? .99 : opts.plein)), at: JOUR };
    if (opts.settings) Object.assign(s.settings, opts.settings);
    /* La vague (une recherche longue part d'un coup) est coupée dans ce décor :
       ces vérifications portent sur les convois au fil de l'eau. */
    const r = Object.assign(opts.rules || JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')), { vague: { heures: 0 } });
    return loadApp(s, JOUR, W, undefined, undefined, undefined, r);
  };
  const vols = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'transfer' && a.p === 1);

  t('ISS-137 : préalable, le réservoir de la colonie fait bien 255 k', () => {
    const g = scene();
    assert.equal(Math.round(g.production(g.S.planets[1]).cap[2]), 255000);
  });

  t('ISS-137 : vers une autre galaxie, seuls le métal et le cristal manquants partent', () => {
    /* La mère a la place de loger le deutérium : seule la galaxie le retient. */
    const [a] = vols(scene({ dMere: 1900000 }));
    assert.ok(a, 'un rapatriement vers la mère');
    assert.ok(a.res[0] > 0 && a.res[1] > 0, 'métal et cristal : ' + a.res);
    assert.equal(a.res[2], 0, 'pas de deutérium vers une planète qui n\'en manque pas : ' + a.res);
  });

  t('ISS-137 : le motif dit la raison de chaque ressource', () => {
    const [a] = vols(scene());
    assert.match(a.why, /^Métal et cristal : pour Astrophysique 12 sur Planète mère\./, a.why);
    assert.ok(!/épargne pour/.test(a.why), 'plus de motif global : ' + a.why);
  });

  t('ISS-137 : dans la même galaxie, un réservoir plein se vide vers une destination qui a la place', () => {
    const [a] = vols(scene({ coords: '1:142:6', dMere: 1900000 }));
    assert.ok(a && a.res[2] > 0, 'le deutérium part : ' + (a && a.res));
    assert.match(a.why, /Deutérium : réservoir de Colonie presque plein \(99 %\)\./, a.why);
  });

  t('ISS-137 : pas de vidage sans place à destination, même dans la même galaxie', () => {
    const [a] = vols(scene({ coords: '1:142:6' }));
    assert.ok(a, 'un rapatriement');
    assert.equal(a.res[2], 0, 'la mère est pleine de deutérium : ' + a.res);
  });

  t('ISS-137 : le vidage suit le seuil de « Stockage plein », plus les 70 %', () => {
    const [a] = vols(scene({ coords: '1:142:6', dMere: 1900000, plein: .75 }));
    assert.ok(a, 'un rapatriement');
    assert.equal(a.res[2], 0, 'un réservoir à 75 % ne se vide pas : ' + a.res);
  });

  t('ISS-137 : un convoi sous le minimum n\'est pas proposé, et le minimum se règle', () => {
    /* ISS-372 : la colonie garderait ses 50 k pour Robots 8 et 9 ; le décor
       ne garde que son prochain chantier, comme quand ce test a été écrit. */
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.gardeSource = { chantiers: 1, heures: 12 };
    const petit = { m: 20000, c: 30000, rules: r };
    assert.equal(vols(scene(petit)).length, 0, 'un convoi de 46 k ne vaut pas le vol');
    assert.equal(vols(scene(Object.assign({ settings: { convoiMin: 10000 } }, petit))).length, 1,
      'avec un minimum de 10 000, il part');
  });

  t('ISS-137 : un convoi qui brûle trop de carburant n\'est pas proposé, et la part se règle', () => {
    assert.equal(vols(scene({ settings: { convoiCarburant: 0.0001 } })).length, 0);
    assert.equal(vols(scene({ settings: { convoiCarburant: 0.5 } })).length, 1);
  });

  t('ISS-137 : les deux seuils viennent de rules.json, et les Réglages les montrent', () => {
    const fichier = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.deepEqual(fichier.rapatriement, { convoiMin: 500000, carburantMax: 0.05, placeMax: 0.95 });
    const g = scene({ settings: { convoiMin: 250000 } });
    assert.equal(g.convoiSeuils().min, 250000);
    assert.equal(g.convoiSeuils().carburant, 0.05);
    const h = g.reglesCard();
    assert.match(h, /data-convoi-min value="250000"/);
    assert.match(h, /data-convoi-carbu value="5"/);
  });
};
