/* ENH-239, 3e partie : la carte de retour d'expédition du mode mineur.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['retourTrouvesCartes', 'flotteCible', 'dailyMissions', 'S'];
  /* Une expédition partie de la planète mère, rentrée il y a une heure avec
     `trouves` en plus de ce qu'elle emportait. */
  const retour = (trouves, il_y_a) => {
    const envoi = { lc: 200, pr: 1, pf: 1, ds: 1 }, ret = Object.assign({}, envoi);
    for (const [k, n] of Object.entries(trouves)) ret[k] = (ret[k] || 0) + n;
    const r = MIDI - (il_y_a || 3600e3);
    return { cle: '1:142:8>1:142:16@' + r, sys: '1:142', de: '1:142:8', dest: '1:142:16', aller: r - 4 * 3600e3, at: r,
      envoi: { ships: envoi, at: r - 4 * 3600e3, src: 'aller' }, retour: { at: r, ships: ret, cargo: [0, 0, 0], lu: r, final: true },
      evenement: 'vaisseaux', trouves: Object.assign({}, trouves) };
  };
  const charge = (modifier) => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer';
    s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3 };
    s.planets[1].ships = {};
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    if (modifier) modifier(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, WANT);
  };
  const cartes = g => g.retourTrouvesCartes(MIDI, g.flotteCible(MIDI));

  t('ENH-239 : une expédition qui ramène des vaisseaux annonce leur partage', () => {
    // 40 croiseurs trouvés, déjà au sol ; le surplus de croiseurs est plus grand que ce que 2 jours absorbent
    const g = charge(s => { s.planets[0].ships.cr = 40 + 20000; s.expoLog = [retour({ cr: 40 })]; });
    const c = cartes(g);
    assert.equal(c.length, 1);
    assert.match(c[0].what, /^Expédition depuis Planète mère : 40 vaisseaux trouvés \(40 CR\)$/);
    assert.match(c[0].why, /^Mode mineur : dont 40 sont à vendre au ferrailleur \(environ [^)]+ en équivalent métal\)\.$/, c[0].why);
    assert.ok(c[0].how.some(x => /jamais d'antimatière/i.test(x)));
  });

  t('ENH-239 : le partage passe au remplissage quand le ferrailleur n\'en reçoit pas', () => {
    // peu de croiseurs : tout tient dans le remplissage des 2 prochains jours
    const g = charge(s => { s.planets[0].ships.cr = 40; s.expoLog = [retour({ cr: 40 })]; });
    const c = cartes(g);
    assert.match(c[0].why, /^Mode mineur : dont 40 serviront de remplissage aux prochaines expéditions\.$/, c[0].why);
  });

  t('ENH-239 : un éclaireur trouvé qui comble la marge rejoint la flotte utile', () => {
    // 3 Éclaireurs au départ, 5 emplacements : il en manque, celui trouvé est gardé
    const g = charge(s => { s.planets[0].ships.pf = 4; s.planets[0].ships.cr = 30000; s.expoLog = [retour({ pf: 1, cr: 10 })]; });
    const c = cartes(g);
    assert.match(c[0].why, /dont 10 sont à vendre au ferrailleur \([^)]+\) et 1 rejoint ta flotte utile\./, c[0].why);
  });

  t('ENH-239 : pas de carte hors mode mineur, ni pour un retour de plus d\'un jour', () => {
    const off = charge(s => { s.profil.flotteExpo = false; s.planets[0].ships.cr = 40; s.expoLog = [retour({ cr: 40 })]; });
    assert.deepEqual(cartes(off), []);
    const vieux = charge(s => { s.planets[0].ships.cr = 40; s.expoLog = [retour({ cr: 40 }, 25 * 3600e3)]; });
    assert.deepEqual(cartes(vieux), []);
  });

  t('ENH-239 : la carte passe dans les missions du jour', () => {
    const g = charge(s => { s.planets[0].ships.cr = 40; s.expoLog = [retour({ cr: 40 })]; });
    assert.ok(g.dailyMissions().some(m => /^expo-trouves:/.test(m.id)));
  });
};
