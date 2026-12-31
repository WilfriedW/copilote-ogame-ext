/* ENH-598 : en mode mineur, une carte par planète dont les vaisseaux en trop
   valent la vente. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['ferrailleCartes', 'flotteCible', 'dailyMissions', 'ferrailleMin', 'S'];
  const charge = (modifier, regles) => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer'; s.host = 's1-fr.ogame.gameforge.com';
    s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3 };
    s.planets[1].ships = { bc: 30, cr: 20000 };
    s.planets.forEach((p, i) => { p.gid = String(101 + i); });
    // ISS-759 : la vente doit tenir dans les entrepôts ; la colonie en reçoit de grands et vides.
    const c = s.planets[1]; c.b.smetal = 20; c.b.scrystal = 20; c.b.sdeut = 20; c.stock = { m: 0, c: 0, d: 0 };
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    let r;
    if (regles) { r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8')); r.modeMineur = Object.assign({}, r.modeMineur, regles); }
    return loadApp(s, MIDI, WANT, undefined, undefined, undefined, r);
  };
  const cartes = g => g.ferrailleCartes(MIDI, g.flotteCible(MIDI));

  t('ENH-598 : rules.json fixe le minimum d\'une vente', () => {
    assert.equal(charge().ferrailleMin(), 500000);
  });

  t('ENH-598 : la planète qui a des vaisseaux en trop a sa carte Ferrailleur', () => {
    const c = cartes(charge());
    assert.equal(c.length, 1, JSON.stringify(c.map(x => x.id)));
    assert.equal(c[0].id, 'ferraille:' + charge().S.planets[1].id);
    assert.match(c[0].what, /^Vendre [\d\s\u202f]+ vaisseaux en trop au ferrailleur$/);
    assert.match(c[0].faits[0], /^À vendre : [\d\s\u202f]+ croiseurs$/);
    assert.match(c[0].url, /component=trader.*&action=scrap$/);
    assert.ok(c[0].how.some(h => /La vente reste ton clic/.test(h)));
  });

  t('ENH-598 : la carte passe dans les missions du jour', () => {
    assert.ok(charge().dailyMissions().some(m => /^ferraille:/.test(m.id)));
  });

  t('ENH-598 : pas de carte hors mode mineur, ni sous le minimum', () => {
    assert.deepEqual(cartes(charge(s => { s.profil.flotteExpo = false; })), []);
    assert.deepEqual(cartes(charge(null, { ferrailleMin: 1e12 })), []);
  });
};
