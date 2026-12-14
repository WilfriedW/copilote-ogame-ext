/* ISS-203 : une flotte qui se pose compte au sol dès son arrivée, sans
   attendre qu'une page relise sa planète. Sans cela, elle disparaissait des
   comptes entre son arrivée et la relecture, et chaque page ouverte rebattait
   toutes les cartes de flotte. Lancé par test/run.js. */
module.exports = ({ t, ta, assert, fc, MIDI, chargeWorker }) => {
  const H = 3600e3;
  /** Un vol lu dans le jeu, l'heure en secondes comme le relevé l'écrit. */
  const vol = (o) => Object.assign({ camp: 'own', hostile: false, ret: false }, o, { arrival: o.at / 1000 });

  t('ISS-203 : la flotte posée depuis le relevé de sa planète compte au sol', () => {
    const g = fc(s => {
      s.planets.forEach(p => { p.shipsAt = MIDI - 2 * H; });
      s.moves = [
        // un retour d'expédition posé après le relevé : il compte
        vol({ mission: 15, ret: true, origin: '1:150:8', dest: '1:150:16', ships: { lc: 40, pr: 1 }, at: MIDI - H }),
        // un Stationner posé sur sa cible : il compte, à la cible
        vol({ mission: 4, origin: '1:142:8', dest: '1:150:8', ships: { sc: 7 }, at: MIDI - 30 * 60e3 }),
        // un Transport à l'aller ne se pose pas : son retour suivra
        vol({ mission: 3, origin: '1:142:8', dest: '1:150:8', ships: { lc: 99 }, at: MIDI - 20 * 60e3 }),
        // encore en vol : ce n'est pas au sol
        vol({ mission: 15, ret: true, origin: '1:150:8', dest: '1:150:16', ships: { lc: 500 }, at: MIDI + H }),
        // posé avant le relevé : le relevé le porte déjà
        vol({ mission: 15, ret: true, origin: '1:150:8', dest: '1:150:16', ships: { lc: 300 }, at: MIDI - 3 * H }),
        // hostile : jamais à moi
        vol({ mission: 1, origin: '5:5:5', dest: '1:150:8', ships: { lc: 1000 }, at: MIDI - H, camp: 'hostile', hostile: true })
      ];
      // le même retour, passé dans `arrived` par le service worker : compté une fois
      s.arrived = [vol({ mission: 15, ret: true, origin: '1:150:8', dest: '1:150:16', ships: { lc: 40, pr: 1 }, at: MIDI - H, cargo: [1, 0, 0] })];
    });
    const gasp = g.S.planets.find(p => p.id === 'gasp');
    assert.deepEqual(g.posesDepuisReleve(gasp, MIDI), { lc: 40, pr: 1, sc: 7 });
    assert.equal(g.flotteAuSol(gasp, MIDI).lc, 25 + 40, 'relevé + posé');
    assert.equal(g.aQuai(gasp, MIDI).sc, 7);
    assert.deepEqual(g.posesDepuisReleve(g.S.planets.find(p => p.id === 'pout'), MIDI), {}, 'rien ne se pose au départ d\'un aller');
    // une copie de planète (la journée simulée) porte déjà sa flotte : rien ne s'y ajoute deux fois
    assert.deepEqual(g.posesDepuisReleve(Object.assign({}, gasp), MIDI), {});
    // relue après l'arrivée, la planète porte tout dans son relevé
    gasp.shipsAt = MIDI - 60e3;
    assert.deepEqual(g.posesDepuisReleve(gasp, MIDI), {});
  });

  t('ISS-581 : un vol que la liste des vols a perdu avant son arrivée ne se pose pas', () => {
    /* Une mise à l'abri rappelée, ou une expédition dont le retour a changé :
       la liste complète des vols, relue avant l'heure prévue, ne le montrait
       plus. L'heure passée, il ne compte pas au sol. */
    const g = fc(s => {
      s.planets.forEach(p => { p.shipsAt = MIDI - 3 * H; });
      s.listeVue = MIDI - H;
      s.moves = [];
      s.arrived = [
        // vu pour la dernière fois avant la liste qui l'a perdu : il ne s'est pas posé
        vol({ mission: 4, origin: '1:142:8', dest: '1:150:8', ships: { lc: 447, sc: 2461 }, at: MIDI - 30 * 60e3, lu: MIDI - 2 * H }),
        // vu par cette liste-là : posé
        vol({ mission: 15, ret: true, origin: '1:150:8', dest: '1:150:16', ships: { pr: 2 }, at: MIDI - 20 * 60e3, lu: MIDI - H })
      ];
    });
    const gasp = g.S.planets.find(p => p.id === 'gasp');
    assert.deepEqual(g.posesDepuisReleve(gasp, MIDI), { pr: 2 });
  });

  t('ISS-581 : la page Flotte sans aucun vaisseau le dit dans son relevé', () => {
    const { runPage } = require('./page');
    const vide = runPage({ search: '?page=ingame&component=fleetdispatch', scripts: ['var shipsOnPlanet = [];'] });
    const d = vide.envois().find(m => m.type === 'snapshot').data;
    assert.equal(d.flotteVide, true, 'aucun vaisseau : la page le dit');
    assert.deepEqual(d.ships, {});
    const averti = runPage({ search: '?page=ingame&component=fleetdispatch', avertissementFlotte: true });
    assert.equal(averti.envois().find(m => m.type === 'snapshot').data.flotteVide, true, 'ou son avertissement');
    const pleine = runPage({ search: '?page=ingame&component=fleetdispatch', tiles: [203], niveaux: { 203: 110 },
      scripts: ['var shipsOnPlanet = [{"id":203,"number":110}];'] });
    assert.ok(!pleine.envois().find(m => m.type === 'snapshot').data.flotteVide, 'des vaisseaux : rien à vider');
    const ailleurs = runPage({ search: '?page=ingame&component=supplies', scripts: ['var shipsOnPlanet = [];'] });
    assert.ok(!ailleurs.envois().find(m => m.type === 'snapshot').data.flotteVide, 'hors de la page Flotte : rien');
  });

  ta('ISS-581 : la page Flotte lue « aucun vaisseau » vide le compte de la planète et de la lune', async () => {
    const H2 = 3600;
    let stock = { game: { planets: { 101: { b: {}, ships: { sc: 2461, lc: 447 }, shipsAt: 1 } }, moons: { 901: { b: {}, ships: { lc: 5 }, shipsAt: 1 } }, tech: {} } };
    const w = chargeWorker({ get: async () => JSON.parse(JSON.stringify(stock)), set: async o => { stock = { ...stock, ...o }; } });
    const at = Date.now();
    await w.merge({ planetId: '101', planetType: 'planet', page: 'fleetdispatch', ships: {}, flotteVide: true, at, planets: [{ id: '101' }] });
    assert.deepEqual(stock.game.planets[101].ships, {}, 'la page fait foi : plus de vaisseaux');
    assert.equal(stock.game.planets[101].shipsAt, at);
    await w.merge({ planetId: '901', planetType: 'moon', page: 'fleetdispatch', ships: {}, flotteVide: true, at: at + H2, planets: [] });
    assert.deepEqual(stock.game.moons[901].ships, {});
    // une page sans vaisseaux lus qui ne dit rien : le compte reste
    await w.merge({ planetId: '101', planetType: 'planet', page: 'supplies', ships: {}, at: at + 2 * H2, planets: [{ id: '101' }] });
    assert.equal(stock.game.planets[101].shipsAt, at);
  });

  t('ISS-203 : une flotte qui se pose ne rebat pas les cartes Rééquilibrer', () => {
    /* Gaspesion, en manque de soute, reçoit un Stationner de 30 GT. En vol, la
       flotte cible le compte déjà là-bas ; posé, il doit y rester compté
       jusqu'à la relecture, sans quoi le manque grossit et toutes les cartes
       qui la servent changent. */
    const arrivee = MIDI + 10 * 60e3;
    const etat = s => {
      s.planets.forEach(p => { p.shipsAt = MIDI - H; });
      s.moves = [vol({ mission: 4, origin: '1:142:8', dest: '1:150:8', ships: { lc: 30 }, at: arrivee })];
    };
    const cartes = now => fc(etat, now).reequilibreCartes(now).map(m => [m.id, m.ships]);
    const avant = cartes(arrivee - 1000), apres = cartes(arrivee + 1000);
    assert.ok(avant.length, 'il y a des cartes à comparer');
    assert.deepEqual(apres, avant, 'les mêmes cartes, aux mêmes vaisseaux, de part et d\'autre de l\'arrivée');
  });

  t('ISS-203 : les cartes de la journée voient la flotte posée', () => {
    const g = fc(s => {
      s.planets.forEach(p => { p.shipsAt = MIDI - H; });
      s.moves = [vol({ mission: 4, origin: '1:142:8', dest: '1:160:8', ships: { lc: 30 }, at: MIDI - 60e3 })];
    });
    const erab = g.S.planets.find(p => p.id === 'erab');
    assert.equal(g.cargoCap(erab), 40 * g.shipStats('lc').cargoEff, 'la soute de la mise à l\'abri compte les 30 GT posés');
    assert.equal(g.pickCargo(erab, 1e12).ships.lc, 40);
  });

  t('ISS-203 : le service worker garde une flotte arrivée, même sans cargaison lue', () => {
    const w = chargeWorker(), now = Date.now();
    const g = { moves: [{ mission: 15, ret: true, origin: '1:1:1', dest: '1:1:16', camp: 'own', arrival: now / 1000 - 60, ships: { lc: 5 } }] };
    w.fusionneMouvements(g, { moves: [] }, now);
    assert.equal(g.arrived.length, 1, 'ses vaisseaux sont au sol : le panneau doit encore les compter');
  });
};
