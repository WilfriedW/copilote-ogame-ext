/* ISS-759 : la carte « Vendre N vaisseaux en trop au ferrailleur » proposait
   un lot qui rendait une ressource déjà au plafond, et le jeu refusait la
   vente. Le lot conseillé tient maintenant dans la place libre des entrepôts,
   et le conseil publié à la page Ferrailleur aussi. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['ferrailleCartes', 'flotteCible', 'ferrailleData', 'tientAuFerrailleur', 'S'];
  /** Comme ENH-598, avec des entrepôts de métal et de cristal assez grands sur la colonie. */
  const charge = modifier => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer'; s.host = 's1-fr.ogame.gameforge.com';
    s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3 };
    s.planets[1].ships = { cr: 20000, hf: 20000 };
    s.planets.forEach((p, i) => { p.gid = String(101 + i); });
    const c = s.planets[1]; c.b.smetal = 20; c.b.scrystal = 20; c.b.sdeut = 0;
    c.stock = { m: 0, c: 0, d: 0 };
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };
  const carte = g => g.ferrailleCartes(MIDI, g.flotteCible(MIDI)).find(c => c.id === 'ferraille:colo');
  const deutPlein = s => { s.planets[1].stock.d = 10000; };

  t('ISS-759 : témoin, avec de la place partout la carte vend aussi des croiseurs', () => {
    const c = carte(charge(s => { s.planets[1].b.sdeut = 14; }));
    assert.ok(c && c.vend.cr > 0, JSON.stringify(c && c.vend));
  });

  t('ISS-759 : deutérium au plafond, la carte ne vend que des vaisseaux sans deutérium', () => {
    const c = carte(charge(deutPlein));
    assert.ok(c, 'il reste des chasseurs lourds à vendre');
    assert.deepEqual(Object.keys(c.vend), ['hf'], JSON.stringify(c.vend));
    assert.ok(c.faits.some(f => /croiseurs attendent de la place en deutérium/.test(f)), JSON.stringify(c.faits));
  });

  t('ISS-759 : deutérium et cristal au plafond, pas de carte', () => {
    assert.equal(carte(charge(s => { deutPlein(s); s.planets[1].b.scrystal = 0; s.planets[1].stock.c = 10000; })), undefined);
  });

  t('ISS-759 : une place libre partielle réduit le lot au maximum qui tient', () => {
    const g = charge();
    // un croiseur rend 7 000 · 2 450 · 700 au taux de 35 %
    const r = g.tientAuFerrailleur({ cr: 100 }, [1e9, 1e9, 7000], 0.35);
    assert.deepEqual(r.ships, { cr: 10 });
    assert.deepEqual(r.reste, { cr: 90 });
    assert.equal(r.bloque, 2);
    const deux = g.tientAuFerrailleur({ cr: 100, hf: 50 }, [1e9, 1e9, 7000], 0.35);
    assert.deepEqual(deux.ships, { hf: 50, cr: 10 }, 'les vaisseaux sans deutérium d\'abord');
  });

  t('ISS-759 : « Remplir le conseil » reçoit une vente qui tient', () => {
    const d = charge(deutPlein).ferrailleData([], MIDI);
    const v = d.vente['102'] || {};
    assert.ok(v['205'] > 0, JSON.stringify(v));
    assert.equal(v['206'], undefined, 'pas de croiseur : il rendrait du deutérium');
  });
};
