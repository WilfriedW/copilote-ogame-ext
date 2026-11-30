/* ENH-227 : l'Usine de nanites se propose dès qu'elle fait gagner plus de
   temps sur les prochaines mines qu'elle n'en coûte à construire
   (INST_NANITES_PAYBACK), à côté de la règle du retard. Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR }) => {
  /* La mère en Nanites 4 : la colonie en 2 n'est pas « en retard » (écart 2). */
  const BASE = s => {
    s.tech.computer = 10;
    Object.assign(s.planets[0].b, { robot: 10, nanite: 4 });
    const p = s.planets[1];
    p.stock = { m: 9e7, c: 9e7, d: 9e7, at: SOIR };
  };
  /* Saguenaia : Robots 10, Nanites 2, mines 28 et 28. */
  const SAGUENAIA = s => { BASE(s); Object.assign(s.planets[1].b, { robot: 10, nanite: 2, metal: 28, crystal: 28, deut: 26, solar: 30 }); s.planets[1].sats = 400; };
  const choix = g => g.pickBuildings(Object.assign({}, g.S.planets[1], { st: [9e7, 9e7, 9e7] }), { T: SOIR, iv: 1.5, goals: [] });
  const nan = g => choix(g).find(x => x.k === 'nanite');

  t('ENH-227 : Saguenaia en Nanites 2, la montée se paie sur ses prochaines mines', () => {
    const g = app(SAGUENAIA);
    assert.equal(g.naniteRetard(g.S.planets[1]), null, 'la règle du retard ne joue pas ici');
    const c = nan(g);
    assert.ok(c, 'Usine de nanites proposée : ' + choix(g).map(x => x.k).join(', '));
    assert.equal(c.lvl, 3);
    assert.match(c.why, /^Nanites 3 : .+ de chantier, environ .+ gagnées sur (Métal|Cristal|Deut\.) \d+, /, c.why);
  });

  t('ENH-227 : des mines courtes ne paient pas la montée', () => {
    const g = app(s => { BASE(s); Object.assign(s.planets[1].b, { robot: 10, nanite: 2, metal: 8, crystal: 6, deut: 4, solar: 12 }); });
    assert.equal(g.naniteRentable(g.S.planets[1]), null);
    assert.ok(!nan(g), choix(g).map(x => x.k).join(', '));
  });

  t('ENH-227 : Montrealis en Nanites 1 reste poussée, par la règle du retard', () => {
    const g = app(s => { SAGUENAIA(s); s.planets[1].b.nanite = 1; });
    const c = nan(g);
    assert.ok(c);
    assert.match(c.why, /Nanites 1 ici, 4 ailleurs/, c.why);
    // une seule carte au Conseil pour la même usine
    const cs = g.constats().filter(x => x.pid === 'colo' && /^INST_NANITES_(LAGGING|PAYBACK)$/.test(x.regle));
    assert.deepEqual(cs.map(x => x.regle), ['INST_NANITES_LAGGING']);
  });

  t('ENH-227 : le conseil chiffre la montée et le gain', () => {
    const c = app(SAGUENAIA).constats().find(x => x.regle === 'INST_NANITES_PAYBACK' && x.pid === 'colo');
    assert.ok(c, 'le conseil sort');
    assert.match(c.why, /Nanites 3 : .+ de chantier, environ .+ gagnées sur /, c.why);
  });

  t('ENH-227 : la règle s\'éteint dans Règles du moteur', () => {
    const g = app(s => { SAGUENAIA(s); s.settings.regles = { INST_NANITES_PAYBACK: { on: false } }; });
    assert.ok(!nan(g));
    assert.ok(!g.constats().some(x => x.regle === 'INST_NANITES_PAYBACK'));
  });

  t('ENH-227 : facteurGain et horizon se règlent', () => {
    const exigeant = app(s => { SAGUENAIA(s); s.settings.regles = { INST_NANITES_PAYBACK: { p: { facteurGain: 1000 } } }; });
    assert.ok(!nan(exigeant), 'un gain mille fois la montée n\'est pas atteint');
    const g = app(s => { SAGUENAIA(s); s.settings.regles = { INST_NANITES_PAYBACK: { p: { horizon: 1 } } }; });
    const r = g.naniteRentable(g.S.planets[1]) || { mines: [] };
    assert.ok(r.mines.length <= 1, 'un seul niveau compté');
  });

  t('ENH-227 : un niveau de mine déjà en construction ne compte pas', () => {
    const g = app(s => { SAGUENAIA(s);
      s.timers = [{ id: 'm', kind: 'b', k: 'metal', pid: 'colo', lvl: 29, end: SOIR + 3600e3, done: false }]; });
    const r = g.naniteRentable(g.S.planets[1]);
    assert.ok(r && !r.mines.some(m => m.k === 'metal' && m.lvl === 29), JSON.stringify(r && r.mines));
  });
};
