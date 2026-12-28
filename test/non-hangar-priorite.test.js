/* ISS-693 : « Non » sur le chantier qu'une priorité impose (un hangar trop
   petit, un prérequis) tient d'un calcul à l'autre, et une recherche ne
   réclame plus de hangar quand un convoi peut livrer. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const W = ['simulateDay', 'S', 'production', 'levelCost', 'T', 'cardKey'];
  /* Plasma 7 : 256 k de cristal, le hangar 5 du centre en loge 140 k ; rien
     d'autre ne manque. La colonie est riche. */
  const scene = opts => {
    const s = fixtureState(), [m, c] = s.planets;
    Object.assign(m.b, { smetal: 8, scrystal: 5, sdeut: 8, lab: 10, robot: 10 });
    Object.assign(s.tech, { energy: 8, laser: 10, ion: 5, plasma: 6 });
    m.stock = { m: 300000, c: 100000, d: 100000, at: JOUR };
    Object.assign(c.b, { smetal: 9, scrystal: 9, sdeut: 8 });
    c.stock = { m: 900000, c: 900000, d: 300000, at: JOUR };
    c.ships = opts.gt ? { lc: opts.gt } : {}; m.ships = {};
    s.prio = [opts.prio || { kind: 't', k: 'plasma', lvl: 7 }];
    s.settings.convoiMin = 0; s.syncAt = JOUR; s.slots = { fleet: [0, 10], at: JOUR };
    s.daily = Object.assign({}, s.daily, { no: Object.fromEntries((opts.non || []).map(k => [k, JOUR])) });
    if (opts.mod) opts.mod(s);
    /* La vague (une recherche longue part d'un coup) est coupée dans ce décor :
       ces vérifications portent sur les convois au fil de l'eau. */
    const r = Object.assign(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')), { vague: { heures: 0 } });
    return loadApp(s, JOUR, W, undefined, undefined, undefined, r);
  };
  const HANGAR = 'b:mere:scrystal';
  const tout = (g, k) => g.simulateDay().sessions.flatMap(x => x.acts.concat(x.waits)).filter(a => a.kind === 'b' && a.k === k && g.S.planets[a.p].id === 'mere');

  const epargne = g => g.simulateDay().sessions[0].goals.map(x => x.key);

  t('ISS-693 : la scène dit bien un coût au-dessus du hangar', () => {
    const g = scene({});
    assert.ok(g.levelCost(g.T.plasma, 7)[1] > g.production(g.S.planets[0]).cap[1]);
  });

  t('ISS-693 : sans transporteur ailleurs, le hangar reste le pas de la recherche', () => {
    assert.ok(epargne(scene({})).some(k => k.startsWith('prio:mere:scrystal')));
  });

  t('ISS-693 : « Non » sur ce hangar tient sur toute la journée', () => {
    const g = scene({ non: [HANGAR] });
    assert.equal(tout(g, 'scrystal').length, 0);
    const se = g.simulateDay().sessions[0];
    assert.ok(se.goals.some(x => x.key === 't:plasma7'), 'la recherche garde son épargne');
    assert.ok(!se.goals.some(x => /scrystal/.test(x.key)), 'rien ne s\'épargne pour le hangar refusé');
    assert.ok(se.waits.some(w => w.k === 'plasma' && /de côté/.test(w.why)), 'et la carte dit pourquoi elle attend');
  });

  t('ISS-693 : un convoi peut livrer : pas de hangar, le cristal part, la recherche se lance', () => {
    const g = scene({ gt: 60 }), ss = g.simulateDay().sessions;
    assert.ok(!tout(g, 'scrystal').some(a => /en priorité/.test(a.why || '')), 'aucun hangar au nom de la recherche');
    const vol = ss[0].acts.find(a => a.kind === 'transfer' && a.dest === g.S.planets[0].coords);
    assert.ok(vol && vol.res[1] > 0, 'du cristal vient de la colonie');
    assert.ok(ss.some(x => x.acts.some(a => a.kind === 't' && a.k === 'plasma' && a.lvl === 7)), 'Plasma 7 part dans la journée');
  });

  /* Le réservoir est trop petit mais payable : sans `livre` sur l'objectif de
     la recherche, il sortait quand même, sous « Hangar trop petit pour… ». */
  t('ISS-693 : un réservoir payable ne sort pas non plus au nom d\'une recherche livrée', () => {
    const g = scene({ gt: 60, non: ['metal', 'crystal', 'deut', 'solar', 'robot', 'shipyard', 'lab'].map(k => 'b:mere:' + k), mod: s => { Object.assign(s.planets[0].b, { scrystal: 8, sdeut: 2 }); s.planets[0].stock = { m: 500000, c: 600000, d: 1000, at: JOUR }; } });
    assert.ok(g.levelCost(g.T.plasma, 7)[2] > g.production(g.S.planets[0]).cap[2]);
    const se = g.simulateDay().sessions[0];
    assert.ok(!se.acts.concat(se.waits).some(a => a.kind === 'b' && a.k === 'sdeut'), 'aucune carte de réservoir');
  });

  /* La production du centre s'arrête au plafond : elle ne couvrira jamais ce
     qui dépasse le hangar, même si le deutérium retient la recherche longtemps. */
  t('ISS-693 : ce qui dépasse le hangar se livre, la production locale n\'y suffira jamais', () => {
    const g = scene({ gt: 60, mod: s => { s.planets.forEach(p => { p.stock.d = 0; }); s.planets[0].b.crystal = 24; s.planets[0].b.solar = 26; s.planets[1].stock.d = 20000; s.planets[0].stock.c = 139000; } });
    const vol = g.simulateDay().sessions[0].acts.find(a => a.kind === 'transfer' && a.dest === g.S.planets[0].coords);
    const cap = g.production(g.S.planets[0]).cap[1], c = g.levelCost(g.T.plasma, 7)[1];
    assert.ok(vol && vol.res[1] >= (c - cap) * .95, `cristal livré : ${vol && vol.res[1]}, manque ${c - cap}`);
  });

  t('ISS-693 : « Non » sur le hangar d\'un bâtiment en priorité tient aussi', () => {
    const o = { prio: { kind: 'b', pid: 'mere', k: 'nanite', lvl: 1 }, mod: s => { s.tech.computer = 10; s.planets[0].b.smetal = 5; } };
    assert.ok(epargne(scene(o)).some(k => /^prio:mere:s(metal|crystal)/.test(k)), 'sans refus, un hangar est demandé : ' + epargne(scene(o)));
    const g = scene(Object.assign({ non: ['b:mere:smetal', 'b:mere:scrystal'] }, o));
    assert.equal(tout(g, 'smetal').length + tout(g, 'scrystal').length, 0);
    assert.ok(g.simulateDay().sessions[0].prio[0].etat, 'la priorité dit son état');
  });

  t('ISS-693 : « Non » sur un prérequis tient, et la priorité le dit', () => {
    const o = { gt: 60, prio: { kind: 'b', pid: 'mere', k: 'nanite', lvl: 1 }, mod: s => { s.tech.computer = 10; s.planets[0].b.robot = 8; } };
    assert.ok(tout(scene(o), 'robot').length, 'sans refus, Robots est le pas');
    const g = scene(Object.assign({ non: ['b:mere:robot'] }, o));
    assert.equal(tout(g, 'robot').length, 0);
    assert.match(g.simulateDay().sessions[0].prio[0].etat, /de côté/);
  });
};
