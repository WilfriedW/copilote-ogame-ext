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
    const p = s.planets[0];
    p.ships = { bs: 50, lc: 100, pr: 2 }; p.shipsAt = MIDI - H;
    if (o.lune !== false) p.lune = { gid: '9001', nom: 'Lune', b: {}, ships: { rp: 5 }, shipsAt: MIDI - H };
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
};
