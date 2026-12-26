/* ISS-730 : « 2/5 · Prête maintenant » alors que cinq expéditions volaient. Un
   onglet du jeu resté ouvert republiait sa vieille liste des vols à chaque
   retour et effaçait les vraies. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, ta, assert, runPage, chargeWorker }) => {
  const S = 1000, MIN = 60 * S;
  /* Capture de Wilfried du 2026-12-26, 11:48:04 : secondes restantes. */
  const vols = [['1:90:13', '1:89:16', [2631, 3885]], ['1:79:8', '1:81:16', [2700, 3975]], ['1:79:8', '1:81:16', [2714, 3989]],
    ['1:79:8', '1:75:16', [320, 3920, 5236]], ['1:79:8', '1:75:16', [330, 3930, 5246]]];
  const rangees = now => vols.flatMap(([origin, dest, fins]) => fins.map((f, i) => ({ mission: 15, camp: 'own', hostile: false, origin, dest,
    ret: i === fins.length - 1, arrival: Math.floor(now / S) + f })));
  const minuteurs = moves => moves.filter(m => m.ret).map(m => ({ end: m.arrival, techId: null, type: 'fleet', label: "Retour d'expédition", mission: 15, planetId: null }));
  const service = game => {
    let stock = { game };
    const w = chargeWorker({ get: async () => JSON.parse(JSON.stringify(stock)), set: async o => { stock = { ...stock, ...o }; } });
    return { merge: w.merge, game: () => stock.game };
  };
  const page = o => Object.assign({ planetId: '101', planetType: 'planet', page: 'overview', planets: [{ id: '101' }], levels: {}, stock: {}, timers: [], moves: [], eventList: true }, o);
  const etat = (game, now) => {
    const s = fixtureState(); s.syncAt = now; s.tech.astro = 25; s.timers = []; s.moves = [];
    const g = loadApp(s, now, ['S', 'applyGame', 'expoEtat']);
    g.applyGame({ meta: {}, planets: {}, moves: game.moves, timers: game.timers, slots: game.slots, listeVue: game.listeVue, at: now });
    return g.expoEtat(now);
  };

  ta('ISS-730 : un vieil onglet n\'efface pas les cinq expéditions en vol', async () => {
    const now = Date.now(), moves = rangees(now), s = service({ planets: {}, moons: {}, tech: {} });
    await s.merge(page({ at: now - 2 * MIN, volsAt: now - 3 * MIN, moves, timers: minuteurs(moves), slots: { fleet: [8, 15], expo: [5, 5] }, slotsAt: now - 3 * MIN }));
    assert.equal(etat(s.game(), now).pris, 5, 'préalable : tout est lu');
    const vue = s.game().listeVue;
    await s.merge(page({ at: now, volsAt: now - 120 * MIN, slots: { fleet: [2, 15], expo: [2, 5] }, slotsAt: now - 120 * MIN }));
    const e = etat(s.game(), now);
    assert.equal(e.pris, 5, JSON.stringify(e));
    assert.equal(e.lancables, 0, 'rien à préparer');
    assert.equal(e.prochain, moves[1].arrival * S, 'le prochain retour est celui d\'Iris');
    assert.equal(s.game().listeVue, vue, 'la vieille liste ne passe pas pour une lecture');
    assert.deepEqual(s.game().slots.expo, [5, 5], 'ni son compteur');
  });

  ta('ISS-730 : une page plus récente fait toujours foi, vide comprise', async () => {
    const now = Date.now(), moves = rangees(now), s = service({ planets: {}, moons: {}, tech: {} });
    await s.merge(page({ at: now - 2 * MIN, volsAt: now - 3 * MIN, moves, slots: { expo: [5, 5] }, slotsAt: now - 3 * MIN }));
    await s.merge(page({ at: now, volsAt: now - MIN, slots: { expo: [0, 5] }, slotsAt: now - MIN }));
    assert.equal(s.game().moves.length, 0);
    assert.equal(s.game().listeVue, now);
    assert.deepEqual(s.game().slots, { expo: [0, 5], at: now - MIN });
  });

  ta('ISS-730 : un vieil onglet « aucune attaque » n\'efface pas une attaque lue depuis', async () => {
    const now = Date.now(), s = service({ planets: {}, moons: {}, tech: {} });
    const attaque = { mission: 1, camp: 'hostile', hostile: true, ret: false, origin: '5:5:5', dest: '1:79:8', arrival: Math.floor(now / S) + 900 };
    await s.merge(page({ at: now - MIN, volsAt: now - MIN, moves: [attaque], alerteJeu: true }));
    await s.merge(page({ at: now, volsAt: now - 60 * MIN, alerteJeu: false }));
    assert.equal(s.game().moves.length, 1);
  });

  const lus = p => p.envois().filter(m => m.type === 'snapshot').map(m => m.data);
  const rang = (id, dans, ret) => ({ id: 'eventRow-' + id, mission: 15, ret, origin: '1:79:8', dest: '1:75:16', arrival: Math.floor(Date.now() / S) + dans });

  t('ISS-730 : la liste date du chargement ; seule une rangée nouvelle la rajeunit', () => {
    const a = rang(1, 600, true), b = rang(2, 1200, true), ouverte = Math.round(performance.timeOrigin);
    const p = runPage({ search: '?page=ingame&component=overview', encart: '2 Missions: 2 propre', evenements: [a, b] });
    assert.equal(lus(p)[0].volsAt, ouverte, 'le chargement');
    p.battement(() => p.poseVols([b]));
    assert.equal(lus(p)[1].moves.length, 1, 'préalable : la page a changé');
    assert.equal(lus(p)[1].volsAt, ouverte, 'un vol rentré ne rajeunit pas la page');
    const avant = Date.now();
    p.battement(() => p.poseVols([b, rang(3, 1800, true)]));
    assert.ok(lus(p)[2].volsAt >= avant, 'un envoi, si');
  });

  t('ISS-730 : un encart vide sous « 8 Missions » n\'est pas une liste lue', () => {
    const o = { search: '?page=ingame&component=overview' };
    assert.equal(lus(runPage({ ...o, encart: '8 Missions: 8 propre Suivant: 5m' }))[0].eventList, false);
    assert.equal(lus(runPage({ ...o, encart: 'Plus de détails' }))[0].eventList, true, 'aucune mission annoncée : la liste est vraiment vide');
    assert.equal(lus(runPage({ ...o, encart: '1 Mission: 1 propre', evenements: [rang(1, -5, true)] }))[0].eventList, true, 'des rangées arrivées suffisent');
  });
};
