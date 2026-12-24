/* ENH-585 : une planète réglée « Pas de défense ici » ne reçoit plus aucune
   carte de défense, pas même les packs qui absorbent un hangar plein.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, relie, SOIR }) => {
  const AU_PALIER = { rl: 800, ll: 500, hl: 200, gc: 80, pt: 20 };
  /* Le décor de lot-defense.test.js : la mère au palier, métal au plafond,
     rien d'autre ne dépense le métal ; le plan y propose des packs. */
  function decor(mod) {
    const g = app(s => {
      relie(s); s.colo.built = true; s.colo.kit = 'none'; // ENH-724 : sans kit, la colonisation ne puise pas dans le métal au plafond
      Object.assign(s.tech, { laser: 6, energy: 6, ion: 4, shielding: 6, weapons: 3, plasma: 7 });
      const p = s.planets[0];
      p.b.shipyard = 8;
      p.defs = Object.assign({}, AU_PALIER); p.def = Object.values(AU_PALIER).reduce((a, n) => a + n, 0); p.defsAt = SOIR;
      p.ships = { lc: 50, sc: 20, pr: 10 };
      p.b.smetal = p.b.scrystal = p.b.sdeut = 10;
      s.timers = (s.timers || []).concat([
        { id: 'b1', kind: 'b', pid: p.id, k: 'solar', lvl: 15, at: SOIR, end: SOIR + 30 * 3600e3, done: false },
        { id: 't1', kind: 't', k: 'energy', lvl: 7, pid: p.id, at: SOIR, end: SOIR + 30 * 3600e3, done: false }]);
      if (mod) mod(s);
    });
    const p = g.S.planets[0], cap = g.production(p).cap;
    p.stock = { m: cap[0] * 0.99, c: cap[1] * 0.9, d: cap[2] * 0.9, at: SOIR };
    return g;
  }
  const defsDe = (g, i) => g.simulateDay().sessions.flatMap(x => x.acts).filter(a => a.kind === 'def' && a.p === i);

  t('ENH-585 : le décor propose bien des packs quand la planète veut de la défense', () => {
    const g = decor();
    assert.ok(g.defSurplus(g.S.planets[0]), 'des packs pour le métal au plafond');
    assert.ok(defsDe(g, 0).length, 'une carte de défense');
  });

  t('ENH-585 : « Pas de défense ici » : plus de packs, plus de carte de défense', () => {
    const g = decor(s => { s.planets[0].defPalier = 'off'; });
    const p = g.S.planets[0];
    assert.equal(g.defPalierDe(p), 'off');
    assert.equal(g.defSurplus(p), null, 'le hangar plein ne se vide plus en défense');
    assert.equal(defsDe(g, 0).length, 0, 'aucune carte : ' + defsDe(g, 0).map(a => a.what).join(' | '));
  });

  t('ENH-585 : une planète nue réglée « Pas de défense ici » n\'a ni manque ni plancher', () => {
    const g = decor(s => {
      s.profil = { style: 'mineur', set: true };
      const p = s.planets[0]; p.defs = {}; p.def = 0; p.defPalier = 'off';
    });
    const d = g.defPlan(g.S.planets[0]);
    assert.ok(d.lignes.every(l => l.manque === 0), 'rien ne manque');
    assert.ok(!d.plancherGap, 'pas de plancher du profil');
    assert.equal(defsDe(g, 0).length, 0);
  });

  t('ENH-585 : l\'option est au menu de la planète, pas à celui de l\'empire, et survit au chargement', () => {
    const g = decor(s => { s.planets[0].defPalier = 'off'; s.settings.defPalier = 'off'; });
    g.sainEtat();
    assert.equal(g.S.planets[0].defPalier, 'off', 'gardée sur la planète');
    assert.equal(g.S.settings.defPalier, 20, 'refusée pour l\'empire');
    const h = g.VIEWS.defense();
    assert.match(h, /<option value="off" selected>Pas de défense ici<\/option>/);
    assert.equal((h.match(/value="off"/g) || []).length, (h.match(/data-def="palier" data-dp=/g) || []).length, 'un seul menu par planète, aucun dans les réglages de l\'empire');
  });
};
