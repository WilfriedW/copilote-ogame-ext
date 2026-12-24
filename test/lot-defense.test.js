/* ISS-411 : une carte de défense à plusieurs pièces (les packs du modèle)
   garde ce qui reste à commander quand la première pièce occupe le
   chantier. Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, SOIR }) => {
  const AU_PALIER = { rl: 800, ll: 500, hl: 200, gc: 80, pt: 20 };
  /* Framework mineur au palier 20, tout débloqué, métal au plafond : le plan
     propose des packs du modèle à la mère (même décor que defense.test.js). */
  function packs(mod) {
    const g = app(s => {
      relie(s); s.colo.built = true; s.colo.kit = 'none'; // ENH-724 : sans kit, la colonisation ne puise pas dans le métal au plafond
      Object.assign(s.tech, { laser: 6, energy: 6, ion: 4, shielding: 6, weapons: 3, plasma: 7 });
      const p = s.planets[0];
      p.b.shipyard = 8;
      p.defs = Object.assign({}, AU_PALIER); p.def = Object.values(AU_PALIER).reduce((a, n) => a + n, 0); p.defsAt = SOIR;
      p.ships = { lc: 50, sc: 20, pr: 10 };
      p.b.smetal = p.b.scrystal = p.b.sdeut = 10;
      // une centrale et une recherche en cours : rien d'autre ne dépense le métal maintenant
      s.timers = (s.timers || []).concat([
        { id: 'b1', kind: 'b', pid: p.id, k: 'solar', lvl: 15, at: SOIR, end: SOIR + 30 * 3600e3, done: false },
        { id: 't1', kind: 't', k: 'energy', lvl: 7, pid: p.id, at: SOIR, end: SOIR + 30 * 3600e3, done: false }]);
      if (mod) mod(s);
    });
    const p = g.S.planets[0], cap = g.production(p).cap;
    p.stock = { m: cap[0] * 0.99, c: cap[1] * 0.9, d: cap[2] * 0.9, at: SOIR };
    return g;
  }
  const defs0 = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'def' && a.p === 0);
  /* Le relevé de la page Défense rechargée après un Construire : le sol n'a
     pas bougé, la file tient ce qui vient d'être commandé. */
  const releve = (g, lots, at = SOIR) => g.applyGame({
    planets: {
      '33601': Object.assign({ defs: Object.assign({}, AU_PALIER), defsAt: SOIR },
        lots ? { fileChantier: { at, lots, uniteFin: SOIR + 60e3, fileFin: SOIR + 60e3 + 3600e3 } } : {}),
      '33602': {}
    }, timers: [], moves: [], at: SOIR });
  const lanceurs = n => ({ id: 401, nom: 'Lanceur de missiles', n });
  const lasers = n => ({ id: 402, nom: 'Artillerie laser légère', n });

  t('ISS-411 : la carte des packs propose plusieurs pièces dans la connexion en cours', () => {
    const g = packs();
    const a = defs0(g).find(x => x.k === 'pack');
    assert.ok(a, defs0(g).map(x => x.what).join(' | ') || 'aucune carte de défense');
    assert.ok(Object.keys(a.ships).length >= 2, JSON.stringify(a.ships));
  });

  t('ISS-411 : la première pièce commandée, le reste du lot reste proposé', () => {
    const g = packs();
    const pack = defs0(g).find(x => x.k === 'pack');
    releve(g, [lanceurs(pack.ships.rl)]);
    const cartes = defs0(g);
    const r = cartes.find(x => x.reste);
    assert.ok(r, 'la carte du reste : ' + (cartes.map(x => x.what).join(' | ') || 'aucune'));
    const attendu = Object.assign({}, pack.ships); delete attendu.rl;
    assert.deepEqual(r.ships, attendu, 'les autres pièces, quantités intactes');
    assert.match(r.why, /^Reste du lot commencé à .+ : \d+ lanceurs? de missiles déjà commandés?\./, r.why);
    assert.ok(!cartes.some(x => x.k === 'pack'), 'pas un second lot par-dessus');
    // les cases de la page Défense gardent leurs quantités
    const h = g.chantierHints([r])['33601'];
    assert.equal(h['402'], attendu.ll);
    assert.ok(!('401' in h), 'les lanceurs ne sont plus à commander');
  });

  t('ISS-411 : le reste suit la file, pièce par pièce, et s\'arrête quand tout est commandé', () => {
    const g = packs();
    const pack = defs0(g).find(x => x.k === 'pack');
    releve(g, [lanceurs(pack.ships.rl)]);
    releve(g, [lanceurs(pack.ships.rl), lasers(pack.ships.ll)], SOIR + 1);
    const r = defs0(g).find(x => x.reste);
    assert.ok(r && !('ll' in r.ships) && !('rl' in r.ships), JSON.stringify(r && r.ships));
    const tout = [lanceurs(pack.ships.rl), lasers(pack.ships.ll), { id: 403, nom: 'Artillerie laser lourde', n: pack.ships.hl },
      { id: 404, nom: 'Canon de Gauss', n: pack.ships.gc }, { id: 406, nom: 'Lanceur de plasma', n: pack.ships.pt }];
    releve(g, tout, SOIR + 2);
    assert.ok(!defs0(g).some(x => x.reste), 'tout est commandé : ' + defs0(g).map(x => x.what).join(' | '));
    releve(g, tout, SOIR + 3);
    assert.equal(g.S.planets[0].lotDef, undefined, 'le lot fini s\'oublie');
  });

  t('ISS-411 : « Lancé » sur la carte du reste la retire aussi', () => {
    const g = packs();
    const pack = defs0(g).find(x => x.k === 'pack');
    releve(g, [lanceurs(pack.ships.rl)]);
    const r = defs0(g).find(x => x.reste);
    g.S.timers.push({ id: 'x1', kind: 'x', k: 'shipyard', ships: r.ships, pid: g.S.planets[0].id, at: SOIR + 1, end: SOIR + 3600e3, done: false });
    assert.ok(!defs0(g).some(x => x.reste));
  });

  t('ISS-411 : un lot jamais commencé ne revient pas comme reste', () => {
    const g = packs();
    defs0(g);
    releve(g, null);
    assert.ok(g.S.planets[0].lotDef, 'le lot affiché est retenu');
    assert.ok(!defs0(g).some(x => x.reste), 'rien commandé : pas de reste');
  });

  t('ISS-411 : un lot commencé il y a plus de 12 h (rules.json) s\'oublie', () => {
    const g = packs();
    const pack = defs0(g).find(x => x.k === 'pack');
    releve(g, [lanceurs(pack.ships.rl)]);
    g.S.planets[0].lotDef.at = SOIR - 13 * 3600e3;
    assert.ok(!defs0(g).some(x => x.reste));
  });
};
