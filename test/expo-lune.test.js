/* ENH-638 : une planète vue par une phalange ennemie lance ses expéditions
   depuis sa lune ; le retour s'y pose, invisible. Lune vide : départ de la
   planète, avec l'avertissement (choix de Wilfried). Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 11, 20, 14, 0, 0).getTime(), H = 3600e3;
  const W = ['S', 'expoPropose', 'expoJournal', 'kitsReserves'];
  const api = ennemi => ({
    at: { universe: MIDI, players: MIDI }, scores: {}, server: { systems: 499, donutSystem: 1 },
    players: { moi: ['Moi', '', ''], 500: ['Valerio', '', ''] },
    planets: [[ennemi ? '1:139:7' : '1:400:7', '500', '1', 'Base', 'Lune', 8000]]
  });
  const charge = (o = {}) => {
    const s = fixtureState();
    s.me = 'moi'; s.host = 's284-fr.ogame.gameforge.com';
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6; s.tech.combustion = 6;
    s.settings.top1 = 5e9;
    s.settings.regles = { LUNE_QUAI: { on: true } }; // ENH-680 : en option, ces vérifications la gardent
    const p = s.planets[0];
    p.ships = o.planete || { lc: 300, pr: 1, pf: 1 }; p.shipsAt = MIDI - H;
    p.lune = { gid: '9001', nom: 'Lune', b: {}, ships: o.luneVide ? { pr: 1 } : o.lune || { lc: 250, pr: 1, pf: 1 }, shipsAt: MIDI - H, stock: { m: 0, c: 0, d: o.deutLune != null ? o.deutLune : 5e6, at: MIDI - H } };
    s.planets[1].ships = {};
    s.planets.forEach(q => { q.stock.at = MIDI; q.stock.d = 5e6; });
    return loadApp(s, MIDI, W, api(o.ennemi !== false));
  };

  t('ENH-638 : planète vue avec une flotte sur la lune, l\'expédition part de la lune', () => {
    const g = charge();
    const [x] = g.expoPropose(MIDI, 1);
    assert.ok(x, 'une expédition');
    assert.equal(x.lune, true);
    assert.ok(x.f.ships.lc <= 250, 'les transporteurs de la lune : ' + JSON.stringify(x.f.ships));
    assert.equal(x.vue, null);
    assert.equal(g.kitsReserves(MIDI).has('mere'), false, 'aucun kit gardé sur la planète');
  });

  t('ENH-638 : non vue, l\'expédition part de la planète comme avant', () => {
    const g = charge({ ennemi: false });
    const [x] = g.expoPropose(MIDI, 1);
    assert.equal(x.lune, false);
    assert.equal(x.vue, null);
  });

  t('ENH-638 : lune vide, départ de la planète avec l\'avertissement de phalange', () => {
    const g = charge({ luneVide: true });
    const [x] = g.expoPropose(MIDI, 1);
    assert.equal(x.lune, false);
    assert.ok(x.vue && x.vue.vue, 'la carte sait que le retour se verra');
  });

  t('ENH-638 : une expédition partie de la lune est rangée comme telle dans le journal', () => {
    const g = charge();
    g.S.expoLog = [];
    g.expoJournal([{ mission: 15, ret: false, camp: 'own', origin: '1:142:8', originLune: true, dest: '1:142:16', arrival: (MIDI + H) / 1000, ships: { lc: 10 } }], MIDI, 0);
    assert.ok(g.S.expoLog.length >= 1, 'entrée créée');
    assert.equal(g.S.expoLog[0].lune, true);
  });

  /* ISS-658 : la flotte garée sur la lune y reste une fois la phalange partie.
     Ignorée hors phalange, elle laissait partir une expédition à moitié vide
     d'une autre planète (7 865 points sur 25 000, 2026-12-20). */
  t('ISS-658 : non vue, planète presque vide et lune pleine, l\'expédition part de la lune', () => {
    const g = charge({ ennemi: false, planete: { lc: 5, pr: 1 }, lune: { lc: 600, pr: 1, pf: 1, bc: 1 } });
    const [x] = g.expoPropose(MIDI, 1);
    assert.ok(x, 'une expédition');
    assert.equal(x.lune, true, 'départ de la lune : ' + JSON.stringify(x.f.ships));
    assert.ok(x.f.ships.lc > 5, 'les transporteurs de la lune');
  });

  t('ISS-658 : non vue, planète sans transporteur, la lune compose l\'expédition', () => {
    const g = charge({ ennemi: false, planete: {}, lune: { lc: 600, pr: 1, pf: 1 } });
    const [x] = g.expoPropose(MIDI, 1);
    assert.ok(x, 'une expédition depuis la lune');
    assert.equal(x.lune, true);
  });

  t('ISS-658 : vue, lune sans deutérium, l\'expédition part de la planète qui le paie', () => {
    const g = charge({ deutLune: 0 });
    const [x] = g.expoPropose(MIDI, 1);
    assert.ok(x, 'une expédition');
    assert.equal(x.lune, false, 'la lune ne paie pas le carburant');
    assert.ok(x.deut, 'carburant en caisse');
    assert.ok(x.vue && x.vue.vue, 'la carte dit que le retour se verra');
  });
};
