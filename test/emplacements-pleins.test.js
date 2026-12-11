/* ISS-481 : à 15/15 emplacements de flotte, Maintenant proposait encore des
   envois (Rééquilibrer · Stationner, « Envoyer du cristal » d'un plafond) que
   le jeu refuse. Ils attendent qu'une flotte rentre, puis reviennent.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, fcEmpire, MIDI, SOIR, lu, REGLES_REEQ_JOUR }) => {
  const W = ['S', 'fleetSlots', 'emplacementsPleins', 'simulateDay', 'aFaire', 'surplusListe', 'surplusCarte', 'dailyMissions', 'VIEWS', 'REFRESH', 'RESUMES', 'formatTime'];
  const retour = (k, min) => ({ mission: 3, ret: true, camp: 'own', origin: '1:142:8', dest: '1:150:8',
    arrival: Math.floor((MIDI + min * 60e3) / 1000), id: 'r' + k });
  const empire = mod => {
    const s = fixtureState();
    fcEmpire(s);
    s.syncAt = MIDI;
    if (mod) mod(s);
    s.planets.forEach(p => { p.stock.at = MIDI; });
    return loadApp(s, MIDI, W, undefined, undefined, undefined, REGLES_REEQ_JOUR);
  };
  const PLEIN = s => { s.slots = { fleet: [15, 15], expo: [0, 3], at: MIDI - 5 * 60e3 }; };
  const vues = g => {
    g.VIEWS.today(); g.REFRESH.today();
    const h = lu(g.html().tdNow || ''), part = k => (h.split(`data-mvue="${k}"`)[1] || '').split('data-mvue=')[0];
    return { afaire: part('afaire'), attente: part('attente') };
  };

  t('ISS-481 : la liste des vols fait monter un compteur lu trop bas', () => {
    // Lu 4/15 sur la page Flotte ; depuis, onze découvertes et transports
    // partis d'ailleurs : la liste des vols montre quinze flottes.
    const g = empire(s => { s.slots = { fleet: [4, 15], expo: [0, 3], at: MIDI - 30 * 60e3 }; s.listeVue = MIDI - 60e3;
      s.moves = Array.from({ length: 15 }, (_, k) => [Object.assign(retour(k, 20 + k), { ret: false, arrival: Math.floor((MIDI + (10 + k) * 60e3) / 1000) }), retour(k, 40 + k)]).flat(); });
    assert.deepEqual(g.fleetSlots(), [15, 15]);
    assert.equal(g.emplacementsPleins(MIDI).libre, MIDI + 40 * 60e3, 'la place se libère au premier retour');
  });

  t('ISS-481 : un aller sans retour (Stationner) prend une place, une flotte en deux rangées n\'en prend qu\'une', () => {
    const g = empire(s => { s.slots = { fleet: [0, 15], expo: [0, 3], at: MIDI - 30 * 60e3 }; s.listeVue = MIDI - 60e3;
      s.moves = [Object.assign(retour(1, 10), { ret: false }), retour(1, 30), Object.assign(retour(2, 15), { ret: false, mission: 4 })]; });
    assert.deepEqual(g.fleetSlots(), [2, 15]);
  });

  t('ISS-481 : emplacements pleins, Rééquilibrer passe de À faire à En attente, avec l\'heure du retour', () => {
    const libre = vues(empire());
    assert.ok(/Rééquilibrer/.test(libre.afaire), 'préalable : une carte Rééquilibrer à faire');
    const g = empire(s => { PLEIN(s); s.moves = [retour(1, 25), retour(2, 50)]; });
    const v = vues(g);
    assert.ok(!/Rééquilibrer/.test(v.afaire), 'à 15/15, plus d\'envoi dans À faire');
    assert.ok(/Emplacement de flotte<\/span> Rééquilibrer/.test(v.attente), 'la carte attend : ' + v.attente.slice(0, 300));
    assert.ok(v.attente.includes('libre à ' + g.formatTime(MIDI + 25 * 60e3)), 'avec l\'heure du premier retour');
    assert.ok(/15\/15 emplacements de flotte sont pris/.test(v.attente));
  });

  t('ISS-481 : un plafond garde son envoi en attente, sans compter, avec l\'heure où une place se libère', () => {
    const CRISTAL = s => { s.settings.convoiMin = 0; s.planets[0].stock = { m: 5e5, c: 0, d: 2e5, at: MIDI }; s.planets[1].stock = { m: 0, c: 9e9, d: 0, at: MIDI }; };
    const base = empire(CRISTAL), x0 = base.aFaire(base.simulateDay()).surplus.find(x => x.p.id === 'gasp' && x.k === 1);
    assert.ok(x0 && x0.solutions.some(s => s.type === 'transfert'), 'préalable : un envoi de cristal proposé');
    const g = empire(s => { CRISTAL(s); PLEIN(s); s.moves = [retour(1, 25)]; });
    const x = g.aFaire(g.simulateDay()).surplus.find(y => y.p.id === 'gasp' && y.k === 1);
    assert.ok(!x.solutions.some(s => s.type === 'transfert'), 'plus d\'envoi parmi les remèdes');
    assert.ok(x.volsEnAttente && x.volsEnAttente.length, 'l\'envoi attend');
    const carte = lu(g.surplusCarte(x));
    assert.ok(!/Rien à faire maintenant/.test(carte), 'la carte ne dit pas « rien à faire »');
    assert.ok(carte.includes('place libre à ' + g.formatTime(MIDI + 25 * 60e3)), carte);
  });
};
