/* ENH-642 : l'escorte favorite du joueur. Réglage personnel, coupé par
   défaut : la sonde, les éclaireurs, le gros vaisseau et le remplissage de
   combat sont remplacés par l'escorte, les soutes restent calculées comme
   avant. Ce qui manque au sol se dit, rien n'est retiré au-dessus du plafond.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 20, 14, 0, 0).getTime();
  const WANT = ['expoFleet', 'expoFret', 'expoFind', 'expoPts', 'EXPO_MARGE', 'EXPO_XP', 'fleetTarget', 'escorteActive', 'S'];
  const ESCORTE = { bs: 50, bc: 25, rp: 25, pf: 25, pr: 25 };
  const charge = (ships, escorte) => {
    const s = fixtureState();
    s.settings.top1 = 5e9; s.settings.eco = 8; s.settings.cls = 'collector'; s.settings.expoFret = 500;
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    if (escorte !== undefined) s.settings.expoEscorte = escorte;
    s.planets[0].ships = ships;
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };
  const TOUT = { bs: 60, bc: 30, rp: 30, pf: 30, pr: 30, lf: 500, hf: 200, cr: 100, ds: 10, lc: 5000, sc: 100 };
  const sansSoute = ships => Object.fromEntries(Object.entries(ships).filter(([k]) => !['lc', 'sc'].includes(k)));

  t('ENH-642 : escorte coupée, la flotte est celle du copilote', () => {
    const a = charge(TOUT), b = charge(TOUT, { actif: false, ships: ESCORTE });
    const fa = a.expoFleet(a.S.planets[0].ships, a.S.planets[0]);
    const fb = b.expoFleet(b.S.planets[0].ships, b.S.planets[0]);
    assert.deepEqual(fb.ships, fa.ships);
    assert.equal(fb.escorte, undefined);
    assert.equal(b.escorteActive(), null);
  });

  t('ENH-642 : escorte activée et tout au sol, exactement l\'escorte plus les soutes', () => {
    const g = charge(TOUT, { actif: true, ships: ESCORTE });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.deepEqual(sansSoute(f.ships), ESCORTE);
    assert.equal(f.fret, Math.min(g.expoFret(), g.expoFind(true), 40e6));
    assert.ok(f.cargo >= f.fret, f.cargo + ' de soute pour ' + f.fret);
    assert.deepEqual(f.escorte.manque, {});
    assert.deepEqual(f.escorte.ajoutes, []);
  });

  t('ENH-642 : 30 VB au sol, la flotte part avec 30 et dit que 20 manquent', () => {
    const g = charge(Object.assign({}, TOUT, { bs: 30 }), { actif: true, ships: ESCORTE });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.ships.bs, 30);
    assert.deepEqual(f.escorte.manque, { bs: 20 });
    assert.ok(f.ships.lc > 0, 'les soutes partent quand même');
  });

  t('ENH-642 : une escorte sans éclaireur ni sonde en reçoit un de chaque, signalé', () => {
    const g = charge(TOUT, { actif: true, ships: { bs: 10 } });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.ships.pf, 1);
    assert.equal(f.ships.pr, 1);
    assert.deepEqual(f.escorte.ajoutes.sort(), ['pf', 'pr']);
    assert.ok(!f.ships.lf && !f.ships.ds, 'pas de remplissage de combat : ' + JSON.stringify(f.ships));
  });

  t('ENH-642 : au-dessus du plafond, rien n\'est retiré et c\'est signalé', () => {
    const g = charge(Object.assign({}, TOUT, { bs: 200 }), { actif: true, ships: { bs: 200, pf: 1, pr: 1 } });
    const f = g.expoFleet(g.S.planets[0].ships, g.S.planets[0]);
    assert.equal(f.ships.bs, 200);
    assert.ok(200 * g.EXPO_XP.bs > g.expoPts() * g.EXPO_MARGE, 'le cas dépasse vraiment');
    assert.ok(f.escorte.auDessus > 0, JSON.stringify(f.escorte));
    // le classement ne l'écarte pas : le joueur reste maître
    assert.equal(f.depasse, 0);
  });

  t('ENH-642 : le kit de la flotte cible vaut l\'escorte plus ses soutes, le ferrailleur ne la vend pas', () => {
    // 100 VB passent le plafond : les soutes du kit se comptent comme sans escorte
    const g = charge(TOUT, { actif: true, ships: { bs: 100, pf: 2, pr: 2 } });
    const r = g.fleetTarget({ planets: [{ id: 'm', ships: { lc: 3000, pr: 2, pf: 2, bs: 250 }, prod: 1, besoin: 0, reserve: 0 }],
      nKits: 2, cls: 'collector', mineur: { nExpos: 0, margeEclaireurs: 0 } });
    const t0 = r.par.m;
    assert.equal(t0.kits.filter(Boolean).length, 2);
    t0.kits.forEach(k => { assert.equal(k.ships.bs, 100, JSON.stringify(k.ships)); assert.ok(k.ships.lc > 0); });
    // 250 VB, deux kits de 100 au-dessus du plafond : seuls les 50 de trop partent au ferrailleur
    assert.equal(t0.ferrailleur.bs || 0, 50, JSON.stringify(t0.ferrailleur));
  });
};
