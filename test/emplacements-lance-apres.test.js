/* ISS-633 : le joueur envoie sa flotte dans le jeu, la page se recharge (la liste des
   vols la montre déjà), puis il clique « Lancé » sur la carte. Le minuteur,
   plus récent que la lecture, était compté en plus de la flotte listée : 17/17
   affiché pour 16 flottes en vol, et plus aucune expédition proposée.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, MIDI }) => {
  const W = ['S', 'fleetSlots', 'emplacementsPleins', 'expoEtat'];
  const min = m => Math.floor((MIDI + m * 60e3) / 1000);
  // Quinze transports à moi, chacun en deux rangées (aller, retour).
  const transports = () => Array.from({ length: 15 }, (_, k) => [
    { mission: 3, ret: false, camp: 'own', origin: '1:142:6', dest: '1:150:8', arrival: min(10 + k), lu: MIDI - 2 * 60e3 },
    { mission: 3, ret: true, camp: 'own', origin: '1:142:6', dest: '1:150:8', arrival: min(40 + k), lu: MIDI - 2 * 60e3 }]).flat();
  // L'expédition envoyée depuis la mère, listée à MIDI − 2 min, retour à +118 min.
  const expo = () => [
    { mission: 15, ret: false, camp: 'own', origin: '1:142:8', dest: '1:142:16', arrival: min(58), lu: MIDI - 2 * 60e3 },
    { mission: 15, ret: true, camp: 'own', origin: '1:142:8', dest: '1:142:16', arrival: min(118), lu: MIDI - 2 * 60e3 }];
  // « Lancé » cliqué à MIDI − 1 min : sa durée prévue le fait finir à +120 min.
  const lance = { id: 'l1', kind: 'x', k: 'expo', manual: true, pid: 'mere', at: MIDI - 60e3, end: MIDI + 120 * 60e3, done: false };
  const app = mod => {
    const s = fixtureState();
    s.syncAt = MIDI;
    s.slots = { fleet: [16, 17], expo: [1, 3], at: MIDI - 2 * 60e3 };
    s.listeVue = MIDI - 2 * 60e3;
    s.moves = transports().concat(expo());
    s.timers = [{ ...lance }];
    if (mod) mod(s);
    return loadApp(s, MIDI, W);
  };

  t('Lancé cliqué après l\'envoi : la flotte déjà listée ne prend pas deux emplacements', () => {
    const g = app();
    assert.deepEqual(g.fleetSlots(), [16, 17], '16 flottes en vol, une place libre');
    assert.equal(g.emplacementsPleins(MIDI), null, 'une expédition peut partir');
  });

  t('Lancé cliqué après l\'envoi, liste des vols plus récente que la page Flotte : même compte', () => {
    const g = app(s => { s.slots = { fleet: [15, 17], expo: [0, 3], at: MIDI - 10 * 60e3 }; });
    assert.deepEqual(g.fleetSlots(), [16, 17], '16 flottes listées, le minuteur n\'en ajoute pas');
    assert.equal(g.expoEtat(MIDI).pris, 1, 'une expédition en vol, pas deux');
  });

  t('Lancé cliqué avant que la liste ne la montre : le minuteur compte', () => {
    const g = app(s => { s.moves = transports(); s.slots = { fleet: [15, 17], expo: [0, 3], at: MIDI - 2 * 60e3 }; });
    assert.deepEqual(g.fleetSlots(), [16, 17], 'la flotte lancée prend sa place');
  });

  t('Une autre flotte de la même planète, qui rentre bien plus tôt, n\'absorbe pas le minuteur', () => {
    const g = app(s => { s.moves = transports().concat(expo().map(m => ({ ...m, arrival: m.arrival - 90 * 60 }))); });
    assert.deepEqual(g.fleetSlots(), [17, 17], 'l\'expédition listée et celle qui vient de partir');
  });
};
