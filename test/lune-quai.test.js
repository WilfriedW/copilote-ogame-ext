/* ENH-636, lot 1 : une planète vue par une phalange ennemie gare sa flotte
   sur sa lune. Restent au sol le kit d'expédition, les grands transporteurs
   en réserve et ceux d'un transport prévu dans l'heure. Un retour qui se pose
   sur la planète est signalé. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 20, 14, 0, 0).getTime(), H = 3600e3;
  const W = ['S', 'missionsQuai', 'quaiAGarer', 'retourVu', 'constatsDe', 'flotteCible', 'fleetUrl'];
  const api = ennemi => ({
    at: { universe: MIDI, players: MIDI }, scores: {}, server: { systems: 499, donutSystem: 1 },
    players: { moi: ['Moi', '', ''], 500: ['Valerio', '', ''] },
    planets: ennemi ? [['1:139:7', '500', '1', 'Base', 'Lune', 8000]] : [['1:400:7', '500', '1', 'Base', 'Lune', 8000]]
  });
  const charge = (o = {}) => {
    const s = fixtureState();
    s.me = 'moi'; s.host = 's284-fr.ogame.gameforge.com'; s.tech.astro = 0;
    s.settings.expoRes = 20;
    s.settings.regles = { LUNE_QUAI: { on: true } }; // ENH-680 : en option, ces vérifications la gardent
    const p = s.planets[0];
    p.ships = { bs: 50, lc: 100, pr: 2 }; p.shipsAt = MIDI - H;
    if (o.lune !== false) p.lune = Object.assign({ gid: '9001', nom: 'Lune', b: {}, ships: { rp: 5 }, shipsAt: MIDI - H }, o.luneStock ? { stock: o.luneStock } : {});
    if (o.astro != null) { s.tech.astro = o.astro; s.tech.combustion = 6; s.tech.impulse = 6; s.tech.hyperdrive = 6; p.ships = { lc: 600, pr: 2, pf: 1, bc: 1 }; }
    if (o.ships) p.ships = o.ships;
    if (o.deut != null) p.stock.d = o.deut;
    if (o.moves) s.moves = o.moves;
    s.planets.forEach(q => { q.stock.at = MIDI; });
    return loadApp(s, MIDI, W, api(o.ennemi !== false));
  };

  t('ENH-636 : planète vue avec une lune, la flotte sans mission part sur la lune', () => {
    const g = charge();
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.deepEqual(c.ships, { bs: 50, lc: 80, pr: 2 }, 'les 20 GT de réserve restent');
    assert.equal(c.mission, 4);
    assert.equal(c.destLune, true);
    assert.match(c.why, /Valerio/);
    assert.match(g.fleetUrl(c), /[?&]type=3(&|$)/);
  });

  t('ENH-636 : un transport du plan dans l\'heure garde ses transporteurs au sol', () => {
    const g = charge();
    const plan = { sessions: [{ T: MIDI + 10 * 60e3, acts: [{ kind: 'transfer', p: 0, ships: { lc: 30 } }] },
      { T: MIDI + 3 * H, acts: [{ kind: 'transfer', p: 0, ships: { lc: 40 } }] }] };
    const c = g.missionsQuai(plan, MIDI).find(m => m.id === 'quai:mere');
    assert.equal(c.ships.lc, 50, '30 restent pour le transport de 14 h 10, celui de 17 h ne compte pas');
  });

  t('ENH-636 : sans lune ou non vue, rien ne change', () => {
    const sans = charge({ lune: false });
    assert.equal(sans.missionsQuai(undefined, MIDI).length, 0);
    const nonVue = charge({ ennemi: false });
    assert.equal(nonVue.missionsQuai(undefined, MIDI).length, 0);
    assert.equal(nonVue.quaiAGarer(nonVue.S.planets[0], MIDI), null);
  });

  t('ENH-636 : un retour qui se pose sur la planète vue est signalé, pas celui de la lune', () => {
    const vol = o => Object.assign({ camp: 'own', hostile: false, ret: true, mission: 15, origin: '1:142:8', dest: '1:142:16' }, o);
    const g = charge({ moves: [vol({ arrival: (MIDI + H) / 1000, ships: { lc: 9 } }), vol({ arrival: (MIDI + 30 * 60e3) / 1000, originLune: true, ships: { lc: 4 } })] });
    const r = g.missionsQuai(undefined, MIDI).find(m => /^retour-vu:mere/.test(m.id));
    assert.ok(r, 'retour signalé');
    assert.match(r.why, /9 grands transporteurs/);
  });

  t('ENH-636 : la flotte de la lune reste celle de sa planète dans la flotte cible', () => {
    const g = charge();
    const a = g.flotteCible(MIDI).actuels.get('mere');
    assert.equal(a.rp, 5);
    assert.equal(a.bs, 50);
  });

  /* ENH-660 : la flotte garée part en expédition de la lune, et une lune ne
     produit pas de deutérium : le Stationner emporte le carburant des
     prochaines expéditions, sans vol de plus (choix de Wilfried, 2026-12-20). */
  t('ENH-660 : le garage emporte le deut des expéditions depuis la lune', () => {
    const g = charge({ astro: 9, deut: 5e6 });
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.ok(Array.isArray(c.res) && c.res[2] > 0, 'du deut dans les soutes : ' + JSON.stringify(c.res));
    assert.equal(c.res[0] + c.res[1], 0, 'ni métal ni cristal');
    assert.match(g.fleetUrl(c), /[?&]cpcharge=0-0-\d+/);
    assert.match(c.how.join(' '), /expéditions/);
  });

  t('ENH-660 : une lune qui a déjà son carburant ne reçoit rien de plus', () => {
    const g = charge({ astro: 9, deut: 5e6, luneStock: { m: 0, c: 0, d: 5e6, at: MIDI } });
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.ok(!c.res || !c.res[2], 'rien à porter : ' + JSON.stringify(c.res));
  });

  t('ENH-660 : le deut porté ne dépasse pas ce que la planète a', () => {
    const g = charge({ astro: 9, deut: 40 });
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.ok(!c.res || c.res[2] <= 40, 'borné au stock : ' + JSON.stringify(c.res));
  });

  /* Garage de D 92 11 (2026-12-21) : la carte proposait « 1 SE · 1 REC ».
     Le recycleur, Wilfried le garde sur la planète : c'est lui qui ralentit
     la mise à l'abri du soir (ENH-617). Et deux vaisseaux ne valent ni un
     vol ni une carte « Important ». */
  t('Garage : le vaisseau le plus lent, qui ralentit la nuit, reste sur la planète', () => {
    const g = charge({ ships: { bs: 50, lc: 100, rec: 3, pr: 2 } });
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.equal(c.ships.rec, 2, 'un recycleur reste au sol : ' + JSON.stringify(c.ships));
    assert.equal(c.ships.bs, 50);
  });

  t('Garage : un seul recycleur ne monte pas sur la lune', () => {
    const g = charge({ ships: { bs: 50, lc: 100, rec: 1 } });
    const c = g.missionsQuai(undefined, MIDI).find(m => m.id === 'quai:mere');
    assert.ok(c, 'carte de garage');
    assert.ok(!c.ships.rec, 'le recycleur reste : ' + JSON.stringify(c.ships));
  });

  t('Garage : un reste minuscule ne fait pas de carte', () => {
    const g = charge({ ships: { pf: 1, rec: 2, lc: 20 } });
    assert.equal(g.missionsQuai(undefined, MIDI).filter(m => m.id === 'quai:mere').length, 0,
      '1 éclaireur et 1 recycleur ne valent pas un vol');
    assert.equal(g.quaiAGarer(g.S.planets[0], MIDI), null);
  });
};
