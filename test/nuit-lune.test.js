/* ENH-637 : une planète vue par une phalange ennemie met sa flotte à l'abri
   depuis sa lune. Une carte fait d'abord monter flotte et stock sur la lune ;
   la destination évite la phalange (autre lune, puis planète non vue), sinon
   un aller rappelé revient se poser sur la lune au réveil. Lancé par
   test/run.js. */
module.exports = ({ t, assert, app, SOIR, REVEIL }) => {
  const api = ennemis => ({
    at: { universe: SOIR, players: SOIR }, scores: {}, server: { systems: 499, donutSystem: 1 },
    players: { moi: ['Moi', '', ''], 500: ['Valerio', '', ''] },
    planets: ennemis.map((c, i) => [c, '500', String(i + 1), 'Base', 'Lune', 8000])
  });
  const decor = (o = {}) => s => {
    s.me = 'moi'; s.settings.fleet = 4; s.host = 's284-fr.ogame.gameforge.com';
    s.settings.regles = { LUNE_QUAI: { on: true } }; // ENH-680 : en option, ces vérifications la gardent
    s.planets[1].coords = '1:160:6';
    s.planets[0].ships = { lc: 300, rec: 1 };
    s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
    if (o.lune !== false) s.planets[0].lune = { gid: '9001', nom: 'Lune', b: {}, ships: { bs: 20 }, shipsAt: SOIR - 3600e3 };
    if (o.luneColo) s.planets[1].lune = { gid: '9002', nom: 'Lune', b: {}, ships: {} };
  };
  const charge = (o, ennemis = ['1:130:7']) => app(decor(o), SOIR, api(ennemis));

  t('ENH-637 : planète vue avec lune, la mise à l\'abri part de la lune vers une planète non vue', () => {
    const g = charge();
    const fs = g.fleetsavePlan(SOIR);
    assert.ok(fs && fs.lune, 'départ de la lune');
    assert.equal(fs.lune.gid, '9001');
    assert.equal(fs.dest, '1:160:6');
    assert.equal(fs.lune.arriveeVue, null);
    assert.equal(fs.ships.bs, 20, 'la flotte de la lune part aussi');
    assert.deepEqual(fs.lune.monte, { lc: 300, rec: 1 }, 'ce qui monte d\'abord');
  });

  t('ENH-637 : la carte « Monter sur la lune » précède la carte de nuit, qui décolle de la lune', () => {
    const g = charge();
    const ms = g.dailyMissions();
    const i = ms.findIndex(m => m.id === 'nuit-lune:mere'), j = ms.findIndex(m => m.id === 'night');
    assert.ok(i >= 0 && j >= 0, ms.map(m => m.id).join(', '));
    assert.ok(i < j, 'monter d\'abord');
    assert.equal(ms[i].mission, 4);
    assert.equal(ms[i].destLune, true);
    assert.equal(ms[j].gid, '9001');
    assert.match(g.fleetUrl(ms[j]), /cp=9001/);
  });

  t('ENH-637 : une autre de mes lunes passe devant toute planète', () => {
    const g = charge({ luneColo: true });
    const fs = g.fleetsavePlan(SOIR);
    assert.equal(fs.lune.destLune, true);
  });

  t('ENH-637 : aucune destination cachée, un aller rappelé revient sur la lune au réveil', () => {
    const g = charge({}, ['1:130:7', '1:158:7']);
    const fs = g.fleetsavePlan(SOIR);
    assert.ok(fs.lune.arriveeVue && fs.lune.arriveeVue.length, 'l\'arrivée se verrait');
    const W = g.wakeTime(SOIR);
    assert.ok(fs.lune.rappel, 'rappel proposé');
    assert.ok(Math.abs(fs.lune.rappel - (SOIR + (W - SOIR) / 2)) < 1000);
  });

  t('ENH-637 : planète non vue ou sans lune, ENH-617 inchangé', () => {
    assert.equal(charge({}, ['1:400:7']).fleetsavePlan(SOIR).lune, undefined);
    assert.equal(charge({ lune: false }).fleetsavePlan(SOIR).lune, undefined);
  });
};
