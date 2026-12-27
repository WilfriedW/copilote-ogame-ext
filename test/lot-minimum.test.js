/* ISS-746 : une planète neuve au cristal plein proposait « Construire 1 laser
   léger » dès que le métal en payait un. Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, SOIR }) => {
  /* La mère presque nue, cristal au plafond, ses files occupées : la défense
     est la seule dépense possible (le décor de Boreas). */
  function neuve(metal, mod) {
    const g = app(s => {
      relie(s); s.colo.built = true; s.colo.kit = 'none';
      Object.assign(s.tech, { laser: 6, energy: 6, ion: 0, shielding: 0, weapons: 0, plasma: 0 });
      const p = s.planets[0];
      p.ships = { pr: 10, sc: 20, lc: 50 }; // aucune sonde à construire : elle prendrait la place de la défense
      p.b.shipyard = 3; p.b.smetal = p.b.scrystal = p.b.sdeut = 2;
      p.defs = { rl: 800 }; p.def = 800; p.defsAt = SOIR;
      s.timers = (s.timers || []).concat([
        { id: 'b1', kind: 'b', pid: p.id, k: 'solar', lvl: 15, at: SOIR, end: SOIR + 30 * 3600e3, done: false },
        { id: 't1', kind: 't', k: 'energy', lvl: 7, pid: p.id, at: SOIR, end: SOIR + 30 * 3600e3, done: false }]);
      if (mod) mod(s);
    });
    const p = g.S.planets[0];
    p.stock = { m: metal, c: g.production(p).cap[1] * 1.5, d: 0, at: SOIR };
    return g;
  }
  const lots = g => g.surplusListe(g.simulateDay()).filter(x => x.p === g.S.planets[0])
    .flatMap(x => x.solutions).filter(x => x.kind === 'def').map(x => x.ships);

  t('ISS-746 : cristal au plafond, de quoi payer 1 à 3 lasers : aucune carte de défense', () => {
    for (const m of [1600, 3200, 5000]) assert.deepEqual(lots(neuve(m)), [], m + ' de métal');
  });
  t('ISS-746 : la moitié d\'un hangar plein : le lot sort, entier', () => {
    const g = neuve(0), moitie = Math.ceil(Math.floor(g.production(g.S.planets[0]).cap[0] / 1500) / 2);
    assert.deepEqual(lots(neuve(moitie * 1500 - 100)), [], 'une pièce de moins : pas encore');
    const l = lots(neuve(moitie * 1500 + 100));
    assert.ok(l.length && l[0].ll === moitie, moitie + ' attendus : ' + JSON.stringify(l));
  });
  t('ISS-746 : un petit lot qui termine le modèle sort quand même', () => {
    const g = neuve(5000, s => { s.planets[0].defs = { rl: 800, ll: 498 }; });
    const a = g.simulateDay().sessions[0].acts.filter(x => x.kind === 'def' && x.p === 0).map(x => x.ships);
    assert.deepEqual(a, [{ ll: 2 }]);
  });
  t('ISS-746 : palier tenu, la pièce seule de defSurplus suit le même minimum', () => {
    const tenu = s => {
      Object.assign(s.tech, { ion: 4, shielding: 6, weapons: 3, plasma: 7 });
      s.planets[0].b.shipyard = 8;
      s.planets[0].defs = { rl: 800, ll: 500, hl: 200, gc: 80, pt: 20 };
    };
    const pauvre = neuve(1600, tenu);
    assert.equal(pauvre.defSurplus(pauvre.S.planets[0]), null, 'une pièce ne vide pas le cristal');
    const riche = neuve(39000, tenu), s = riche.defSurplus(riche.S.planets[0]);
    assert.ok(s && s.n > 1, JSON.stringify(s));
  });
  t('ISS-746 : le reste d\'un lot commencé n\'arrive pas pièce par pièce', () => {
    const reste = metal => {
      const g = neuve(metal, s => {
        s.planets[0].lotDef = { ships: { rl: 40, ll: 25 }, base: { rl: 760 }, at: SOIR };
      });
      return g.simulateDay().sessions[0].acts.filter(a => a.reste).map(a => a.ships);
    };
    assert.deepEqual(reste(1600), []);
    assert.deepEqual(reste(39000), [{ ll: 25 }]);
  });

  t('ISS-746 : le dernier laser que le plan garde pour plus tard ne se propose pas maintenant', () => {
    const g = neuve(5000), plan = g.simulateDay(), p = g.S.planets[0];
    plan.sessions.push({ T: SOIR + 6 * 3600e3, waits: [], acts: [{ kind: 'def', p: 0, ships: { ll: 1 }, what: 'Construire 1 laser léger', cost: [1500, 500, 0] }] });
    const d = g.surplusListe(plan).filter(x => x.p === p).flatMap(x => x.solutions).filter(x => x.kind === 'def');
    assert.deepEqual(d.map(x => x.ships), []);
  });
};
