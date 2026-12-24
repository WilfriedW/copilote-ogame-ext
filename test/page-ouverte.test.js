/* ISS-716 : une page du jeu restée ouverte republie son vieux compte de
   vaisseaux dès qu'elle bouge. Daté de la relecture, il effaçait la flotte
   rentrée entre-temps. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, ta, assert, runPage, chargeWorker }) => {
  const MIN = 60e3, T = new Date(2026, 11, 23, 8, 0, 0).getTime();
  const { ogDateSol } = new Function(fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { ogDateSol };')();
  const service = game => {
    let stock = { game };
    const w = chargeWorker({ get: async () => JSON.parse(JSON.stringify(stock)), set: async o => { stock = { ...stock, ...o }; } });
    return { merge: w.merge, game: () => stock.game };
  };

  t('ISS-716 : le compte vaut du chargement de la page, ou de son changement', () => {
    const a = ogDateSol(null, 'x', T, T + 2000);
    assert.equal(a.at, T, 'première lecture : le chargement');
    assert.equal(ogDateSol(a, 'x', T, T + 30 * MIN).at, T, 'relue sans changement : toujours le chargement');
    const b = ogDateSol(a, 'y', T, T + 30 * MIN);
    assert.equal(b.at, T + 30 * MIN, 'une vente dans la page : maintenant');
    assert.equal(ogDateSol(b, 'y', T, T + 40 * MIN).at, T + 30 * MIN);
    assert.equal(ogDateSol(null, 'x', undefined, T).at, T, 'chargement inconnu : maintenant');
  });

  t('ISS-716 : la page publie l\'heure dont datent ses vaisseaux', () => {
    const p = runPage({ search: '?page=ingame&component=fleetdispatch', solFlotte: true, tiles: [202, 203], niveaux: { 202: { nombre: 10 }, 203: { nombre: 30 } } });
    const lus = () => p.envois().filter(m => m.type === 'snapshot').map(m => m.data);
    assert.equal(lus()[0].solAt, Math.round(performance.timeOrigin), 'le chargement, pas la lecture');
    const avant = Date.now();
    p.battement(tuiles => { tuiles[1].querySelector('.amount[data-value]').dataset.value = '5'; });
    const d = lus()[1];
    assert.equal(d.ships[203], 5, 'préalable : la page a changé');
    assert.ok(d.solAt >= avant, 'le compte a changé : il date de maintenant');
  });

  ta('ISS-716 : une vieille page n\'écrase plus une lecture plus récente, planète et lune', async () => {
    const s = service({ planets: { 101: { b: {}, ships: { lc: 585 }, shipsAt: T, shipsPage: 'fleetdispatch', sats: 7 } }, moons: { 901: { b: {}, ships: { sc: 9 }, shipsAt: T } }, tech: {} });
    const page = (id, type, o) => Object.assign({ planetId: id, planetType: type, page: 'fleetdispatch', planets: [{ id: '101', lune: { id: '901' } }], at: T + 10 * MIN }, o);
    await s.merge(page('101', 'planet', { ships: { 203: 100, 212: 1 }, solAt: T - 5 * MIN }));
    await s.merge(page('101', 'planet', { ships: {}, flotteVide: true, solAt: T - 5 * MIN }));
    await s.merge(page('901', 'moon', { ships: { 202: 1 }, solAt: T - 5 * MIN }));
    await s.merge(page('901', 'moon', { ships: {}, flotteVide: true, solAt: T - 5 * MIN }));
    assert.deepEqual(s.game().planets[101].ships, { lc: 585 });
    assert.equal(s.game().planets[101].sats, 7);
    assert.equal(s.game().planets[101].shipsAt, T);
    assert.deepEqual(s.game().moons[901].ships, { sc: 9 });
    await s.merge(page('101', 'planet', { ships: { 203: 100 }, solAt: T + 9 * MIN }));
    assert.deepEqual(s.game().planets[101].ships, { lc: 100 }, 'une page plus récente fait foi');
    assert.equal(s.game().planets[101].shipsAt, T + 9 * MIN, 'datée du chargement, pas de la relecture');
  });

  ta('ISS-716 : une vieille page Empire non plus', async () => {
    const s = service({ planets: { 101: { b: {}, ships: { lc: 0 }, shipsAt: T }, 102: { b: {}, ships: { lc: 1 }, shipsAt: T - 60 * MIN } }, moons: { 901: { b: {}, ships: { sc: 9 }, shipsAt: T } }, tech: {} });
    const pl = (id, type, n) => ({ id, type, levels: { 203: n }, stock: {}, energy: null });
    await s.merge({ planetId: '101', planetType: 'planet', page: 'empire', at: T + MIN, solAt: T - 15 * MIN, planets: [{ id: '101', lune: { id: '901' } }, { id: '102' }],
      empire: { planets: [pl('101', 1, 54), pl('102', 1, 33), pl('901', 3, 4)] } });
    const g = s.game();
    assert.deepEqual(g.planets[101].ships, { lc: 0 }, 'lue après le chargement d\'Empire');
    assert.deepEqual(g.planets[102].ships, { lc: 33 }, 'lue avant : Empire fait foi');
    assert.equal(g.planets[102].shipsAt, T - 15 * MIN);
    assert.deepEqual(g.moons[901].ships, { sc: 9 });
  });

  const etat = o => {
    const s = fixtureState(), p = s.planets[0];
    s.host = 's284-fr.ogame.gameforge.com';
    p.ships = o.ships; p.shipsAt = o.at;
    Object.assign(s, o.s || {});
    return loadApp(s, T, ['S', 'applyGame', 'flotteAuSol', 'noteEcartFlotte']);
  };

  t('ISS-716 : l\'expédition rentrée reste au sol quand la vieille page est republiée', () => {
    const coords = fixtureState().planets[0].coords;
    const retour = { camp: 'own', hostile: false, ret: true, mission: 15, origin: coords, dest: '1:142:16', arrival: (T - 1000) / 1000, ships: { lc: 485, pf: 1, bc: 1, pr: 1 } };
    const g = etat({ ships: { lc: 100, pr: 107 }, at: T - 16 * MIN, s: { arrived: [retour] } });
    const q = g.S.planets[0];
    g.applyGame({ meta: { host: g.S.host }, timers: [], moves: [], arrived: [retour],
      planets: { 101: { name: q.name, coords, b: {}, ships: { lc: 100, pr: 107 }, shipsAt: T - 16 * MIN, shipsPage: 'fleetdispatch' } } });
    const p = g.S.planets.find(x => x.coords === coords);
    assert.equal(g.flotteAuSol(p, T + 60 * MIN).lc, 585);
    assert.equal((g.S.ecarts || []).length, 0, 'et rien au journal');
  });

  t('ISS-716 : une expédition préparée puis partie n\'est pas un écart, une seule fois et en entier', () => {
    const de = fixtureState().planets[0].coords, kit = { lc: 485, pf: 1, bc: 1, pr: 1 };
    const prep = (at, ships = kit, d = de) => ({ de: d, dest: '1:142:16', ships, at });
    const sol = { lc: 1500, pf: 8, bc: 6, pr: 12 }, apres = { lc: 1015, pf: 7, bc: 5, pr: 11 };
    const note = (expoPrep, lu = apres) => {
      const g = etat({ ships: { ...sol }, at: T - 5 * MIN, s: { expoPrep } });
      g.noteEcartFlotte(g.S.planets[0], lu, T, 'fleetdispatch');
      return g;
    };
    const g = note([prep(T - MIN)]);
    assert.equal((g.S.ecarts || []).length, 0, JSON.stringify(g.S.ecarts));
    g.noteEcartFlotte(g.S.planets[0], apres, T + 1, 'fleetdispatch');
    assert.equal(g.S.ecarts.length, 1, 'elle a déjà servi');
    assert.equal((note([prep(T - 2 * MIN), prep(T - MIN)], { lc: 530, pf: 6, bc: 4, pr: 10 }).S.ecarts || []).length, 0, 'deux départs, deux cartes');
    assert.deepEqual(note([prep(T - MIN)], { ...apres, lc: 1000 }).S.ecarts[0].estime, { lc: 1015 }, 'le reste de la baisse est noté');
    assert.deepEqual(note([prep(T - MIN)], { ...apres, lc: 1100 }).S.ecarts[0].estime, sol, 'une flotte retouchée dans le jeu reste un écart, en entier');
    assert.equal(note([prep(T - MIN, kit, '1:1:1')]).S.ecarts.length, 1, 'partie d\'une autre planète');
    assert.equal(note([prep(T - 180 * MIN)]).S.ecarts.length, 1, 'une vieille carte jamais envoyée n\'explique rien');
  });
};
