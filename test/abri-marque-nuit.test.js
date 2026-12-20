/* ISS-654 : en mode nuit forcé à 22 h 16, la mise à l'abri de la planète la plus
   riche (25 M de métal) n'apparaissait plus. Deux causes, vues sur la
   sauvegarde du joueur :
   - la flotte de la nuit d'avant, encore en vol au matin, avait posé un
     « Fait » vers 10 h ; tenu 24 h dans la même journée, il éteignait la
     carte de ce soir ;
   - un convoi de journée (Transporter) parti vers la même planète que la
     mise à l'abri passait pour elle.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR, REVEIL }) => {
  const dodo = s => { s.planets[1].coords = '1:260:6'; s.planets[0].ships = { lc: 30, sc: 6 }; s.day.night = true; };
  const nuitDe = g => g.dailyMissions().find(m => m.id === 'night');
  const vol = (g, n, mission, arrivee) => [{ mission, ret: false, arrival: arrivee / 1000, origin: g.S.planets[n.p].coords, dest: n.dest }];

  t('mise à l\'abri : un « Fait » du matin ne vaut pas pour la nuit qui vient', () => {
    const g = app(dodo);
    const n = nuitDe(g);
    assert.ok(n, 'le décor : une mise à l\'abri est proposée');
    g.S.daily.done[n.id] = SOIR - 12 * 3600e3;
    assert.ok(!g.missionDone(n), 'la marque de 10 h 30 appartient à la nuit d\'avant');
    g.S.daily.done[n.id] = SOIR - 20 * 60e3;
    assert.ok(g.missionDone(n), 'un « Fait » posé ce soir tient');
  });

  t('mise à l\'abri : un convoi de journée vers la même planète ne la remplace pas', () => {
    const g = app(dodo);
    const n = nuitDe(g);
    assert.equal(n.mission, 4, 'le décor : la mise à l\'abri part en Stationner');
    g.S.moves = vol(g, n, 3, SOIR + 20 * 60e3);
    assert.ok(!g.missionDone(n), 'un Transporter qui se pose dans vingt minutes ne protège rien cette nuit');
    g.S.moves = vol(g, n, 4, SOIR + 15 * 60e3);
    assert.ok(!g.missionDone(n), 'un Stationner posé avant le coucher non plus');
    g.S.moves = vol(g, n, 4, REVEIL + 600e3);
    assert.ok(g.missionDone(n), 'la flotte en l\'air jusqu\'au réveil, c\'est la mise à l\'abri faite');
  });
};
