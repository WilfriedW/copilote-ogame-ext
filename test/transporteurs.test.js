/* ISS-695 : « Transporteurs à demeure » ne sort que si l'empire manque de
   soute (choix de Wilfried, 2026-12-22). Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, colonieSansFlotte }) => {
  const REGLES = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  const app = (mut, rules) => {
    const s = fixtureState(); colonieSansFlotte(s);
    s.planets[0].ships = {}; s.planets[1].b.shipyard = 2; s.syncAt = JOUR;
    if (mut) mut(s);
    return loadApp(s, JOUR, ['S', 'simulateDay', 'production', 'shipStats', 'souteDesConvois', 'transporteursReglages'], undefined, undefined, undefined, rules);
  };
  const cartes = g => g.simulateDay().sessions.flatMap(x => x.acts).filter(a => /Transporteurs à demeure/.test(a.why || ''));
  const vol = (s, plus) => Object.assign({ id: 'v1', mission: 3, ret: true, camp: 'own', hostile: false,
    origin: s.planets[1].coords, dest: s.planets[0].coords, arrival: JOUR / 1000 + 86400, ships: { lc: 20 }, cargo: [0, 0, 0] }, plus);

  t('ISS-695 : un empire sans transporteurs garde la carte', () => {
    assert.ok(cartes(app()).length, 'la colonie vide doit s\'équiper');
  });

  t('ISS-695 : les transporteurs posés ailleurs dans l\'empire la font taire', () => {
    assert.deepEqual(cartes(app(s => { s.planets[0].ships = { lc: 20 }; })).map(a => a.q), []);
  });

  t('ISS-695 : une colonie dont les transporteurs reviennent d\'un convoi n\'en construit pas', () => {
    assert.deepEqual(cartes(app(s => { s.moves = [vol(s)]; })).map(a => a.q), []);
  });

  t('ISS-695 : une flotte affichée à l\'aller et au retour ne compte qu\'une fois', () => {
    const g = app(s => { s.moves = [vol(s), vol(s, { id: 'v0', ret: false, arrival: JOUR / 1000 + 3600 })]; });
    assert.equal(g.souteDesConvois(JOUR), 20 * g.shipStats('lc').cargoEff);
  });

  t('ISS-695 : ni les expéditions ni la réserve de GT ne comptent comme soute de convoi', () => {
    assert.ok(cartes(app(s => { s.moves = [vol(s, { mission: 15 })]; })).length, 'expédition');
    assert.ok(cartes(app(s => { s.tech.astro = 0; s.planets[0].ships = { lc: 20 }; s.settings.expoRes = 20; })).length, 'réserve');
  });

  t('ISS-695 : un lot de transporteurs déjà lancé au chantier compte', () => {
    const lot = s => { s.timers = [{ id: 'l1', kind: 'x', k: 'shipyard', manual: true, pid: s.planets[0].id, ships: { lc: 20 }, start: JOUR, end: JOUR + 72 * 36e5, label: 'lot' }]; };
    assert.deepEqual(cartes(app(lot)).map(a => a.q), []);
  });

  t('ISS-695 : les lots d\'un même plan s\'arrêtent quand le compte y est', () => {
    /* Trois colonies vides, et un seul transporteur suffit à tout l'empire. */
    const r = REGLES(); r.transporteurs = { heuresProd: 0.4, lotMax: 10 };
    const g = app(s => {
      for (const n of [2, 3]) s.planets.push(Object.assign(JSON.parse(JSON.stringify(s.planets[1])), { id: 'colo' + n, name: 'Colonie ' + n, coords: '1:80:' + (5 + n) }));
    }, r);
    const lots = g.simulateDay().sessions[0].acts.filter(a => /Transporteurs à demeure/.test(a.why || ''));
    assert.equal(lots.length, 1, lots.map(a => a.q + ' ' + a.what).join(' / '));
  });

  t('ISS-695 : heures et taille de lot se lisent dans rules.json', () => {
    const r = REGLES(); r.transporteurs = { heuresProd: 0, lotMax: 3 };
    const g = app(null, r);
    assert.deepEqual(cartes(g).map(a => a.q), [], '0 h de production : rien à porter');
    assert.deepEqual(g.transporteursReglages(), { heuresProd: 0, lotMax: 3 });
    const faux = REGLES(); faux.transporteurs = { heuresProd: 'x', lotMax: -1 };
    assert.deepEqual(app(null, faux).transporteursReglages(), { heuresProd: 6, lotMax: 10 });
  });

  t('ISS-695 : le chantier spatial n\'est plus réclamé pour des transporteurs que l\'empire a déjà', () => {
    const bati = g => g.simulateDay().sessions.flatMap(x => x.acts.concat(x.waits || [])).filter(a => /ses propres transporteurs/.test(a.why || ''));
    const sans = s => { s.planets[1].b.shipyard = 0; };
    assert.ok(bati(app(sans)).length, 'préalable : réclamé quand l\'empire n\'a rien');
    assert.deepEqual(bati(app(s => { sans(s); s.planets[0].ships = { lc: 20 }; })).map(a => a.what), []);
  });
};
