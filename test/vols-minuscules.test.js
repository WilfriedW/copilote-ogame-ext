/* ISS-441 : un vol de vaisseaux doit valoir un clic et un emplacement de
   flotte. Le vécu : « Rééquilibrer · Stationner 1 sonde » vers une colonie
   neuve, en Important, alors qu'une sonde se construit sur place et que le
   joueur n'espionne plus (ENH-393). Lancé par test/run.js. */
module.exports = ({ t, assert, fc, MIDI, nue }) => {
  t('ISS-441 : aucune carte ne déplace une sonde, elles restent où elles sont', () => {
    /* Poutinia a 3 sondes, Gaspesion et Erablis aucune : le kit noyau en
       réclamait une pour chacune. */
    const g = fc();
    const r = g.flotteCible(MIDI);
    for (const id of ['gasp', 'erab']) assert.ok(!r.par[id].noyau.manque.includes('1 Sonde'), id + ' ne réclame plus de sonde');
    const cartes = g.reequilibreCartes(MIDI, r);
    assert.ok(cartes.length, 'le scénario garde ses cartes de soute');
    assert.ok(!cartes.some(m => m.ships.pr), 'une sonde part : ' + cartes.map(m => m.what).join(' | '));
  });

  t('ISS-441 : un déplacement de transporteurs sous le minimum de convoi ne sort pas', () => {
    /* 17 GT vers Erablis, environ 530 k de soute : sous un minimum de 2 M, la
       carte n'en vaut pas la peine ; les 148 GT vers Gaspesion, si. */
    const base = fc().reequilibreCartes(MIDI);
    const soute = m => m.ships.lc || m.ships.sc;
    assert.ok(base.some(m => m.dstId === 'erab' && soute(m)), 'sans plancher, Erablis reçoit des transporteurs');
    const g = fc(s => { s.settings.convoiMin = 2e6; });
    const cartes = g.reequilibreCartes(MIDI);
    assert.ok(!cartes.some(m => m.dstId === 'erab' && soute(m)), 'la petite soute vers Erablis sort encore : ' + cartes.map(m => m.what).join(' | '));
    assert.ok(cartes.some(m => m.dstId === 'gasp' && soute(m)), 'la grosse soute vers Gaspesion reste');
  });

  t('ISS-441 : une carte qui ne complète que le kit noyau est un conseil, pas une urgence', () => {
    /* Soute partout en ordre ; seul Poutinia a des Faucheurs. */
    const g = fc(s => { s.planets.forEach(p => { p.ships.lc = 5000; }); s.planets[0].ships.rp = 3; });
    const cartes = g.reequilibreCartes(MIDI);
    assert.ok(cartes.length, 'le gros vaisseau manquant a sa carte');
    for (const m of cartes) {
      assert.deepEqual(Object.keys(m.ships), ['rp'], m.what);
      assert.equal(m.sev, 'info', m.what);
    }
    /* Une soute sous le seuil reste Important. */
    assert.ok(fc().reequilibreCartes(MIDI).some(m => m.sev === 'warn'));
  });

  t('ISS-441 : ramener la soute pour un reste sous le minimum de mise à l\'abri ne sort pas', () => {
    assert.ok(nue().dailyMissions().some(x => /^cargo-split/.test(x.id)), 'le cas de base a sa carte');
    /* Caribou lève presque tout seule : il ne lui manque que 5 000 de soute, sous le plancher de 10 000 d'une mise à l'abri. */
    const g = nue(s => { s.planets[0].ships = { pr: 4, lc: 60 }; });
    const cap = g.cargoCap(g.S.planets[0]);
    const g2 = nue(s => { s.planets[0].ships = { pr: 4, lc: 60 }; s.planets[0].stock = { m: 9e5, c: 4e5, d: cap + 5000 - 1.3e6, at: s.planets[0].stock.at }; });
    const trou = g2.cargoGaps().find(x => x.p.name === 'Caribou');
    assert.ok(trou && trou.manque > 0 && trou.manque <= 5000, 'il reste un petit trou : ' + JSON.stringify(trou && trou.manque));
    assert.ok(!g2.dailyMissions().some(x => /^cargo-split/.test(x.id)), 'une carte ramène des transporteurs pour ' + trou.manque);
  });
};
