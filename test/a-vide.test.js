/* ISS-174 : un envoi à vide lancé ne se repropose pas, et ses transporteurs
   arrivent là où ils vont. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, lu }) => {
  const W = ['simulateDay', 'S', 'actHtml', 'stationnersEnRoute'];
  /* La colonie déborde sans transporteur : la mère, qui en a, doit d'abord
     lui en envoyer à vide. */
  const auHub = s => { s.settings.convoiMin = 0; s.planets[1].stock = { m: 60000, c: 40000, d: 5000, at: JOUR }; s.planets[1].ships = {}; s.planets[0].ships = { lc: 40, sc: 5 }; };
  const charge = (...mods) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    auHub(s);
    mods.forEach(m => m(s));
    return loadApp(s, JOUR, W);
  };
  const aVide = se => se.acts.filter(a => a.kind === 'transfer' && a.mission === 4 && a.dest === '1:142:6');
  const depuisColonie = se => se.acts.filter(a => a.kind === 'transfer' && a.p === 1);
  /* Le minuteur tel que « Lancé » le pose sur la carte à vide. */
  const lance = (end, ships) => s => { s.timers = [{ id: 'av', manual: true, at: JOUR, end, done: false, kind: 'x', k: 'fleet', ships, pid: 'mere', dest: '1:142:6', mission: 4, label: 'Arrivée du rapatriement' }]; };

  t('ISS-174 : la fixture propose bien d\'abord un envoi à vide', () => {
    const g = charge();
    assert.equal(aVide(g.simulateDay().sessions[0]).length, 1);
  });

  t('ISS-174 : « Lancé » porte la destination et la mission de la carte', () => {
    const g = charge(), a = aVide(g.simulateDay().sessions[0])[0];
    const m = /data-launch='([^']*)'/.exec(g.actHtml(a, true));
    assert.ok(m, 'le bouton Lancé');
    const d = JSON.parse(lu(m[1]));
    assert.equal(d.dest, '1:142:6');
    assert.equal(d.mission, 4);
  });

  t('ISS-174 : après Lancé, l\'envoi à vide ne revient pas, et la colonie charge à l\'arrivée', () => {
    const g = charge(lance(JOUR + 1200e3, { lc: 3 }));
    const ss = g.simulateDay().sessions;
    assert.equal(aVide(ss[0]).length, 0, 'plus de carte à vide : ' + ss[0].acts.map(a => a.what).join(' | '));
    assert.ok(ss.some(se => se.T > JOUR + 1200e3 && depuisColonie(se).length), 'la colonie envoie avec les transporteurs arrivés');
  });

  t('ISS-174 : les transporteurs d\'un Stationner lancé ne reviennent pas au départ', () => {
    /* La mère envoie ses trois seuls GT : elle n'en a plus pour une expédition,
       même une fois le vol arrivé. */
    const g = charge(s => { s.planets[0].ships = { lc: 3 }; }, lance(JOUR + 1200e3, { lc: 3 }));
    const ss = g.simulateDay().sessions;
    const expo = ss.flatMap(se => se.acts).filter(a => a.kind === 'expo' && a.p === 0 && (a.ships.lc || 0) > 0);
    assert.equal(expo.length, 0, expo.map(a => a.what).join(' | '));
  });

  t('ISS-174 : un Stationner lu dans le jeu vaut le Lancé', () => {
    const g = charge(s => { s.moves = [{ mission: 4, ret: false, camp: 'own', origin: '1:142:8', dest: '1:142:6', arrival: JOUR / 1000 + 1200, cargo: [0, 0, 0], ships: { lc: 3 } }]; });
    const ss = g.simulateDay().sessions;
    assert.equal(aVide(ss[0]).length, 0, 'plus de carte à vide : ' + ss[0].acts.map(a => a.what).join(' | '));
    assert.ok(ss.some(se => se.T > JOUR + 1200e3 && depuisColonie(se).length), 'la colonie envoie avec les transporteurs arrivés');
  });

  t('ISS-174 : le Lancé et le mouvement du même vol ne comptent qu\'une fois', () => {
    const g = charge();
    const tm = { kind: 'x', k: 'fleet', manual: true, done: false, mission: 4, dest: '1:142:6', end: JOUR + 1200e3, ships: { lc: 3 } };
    const mv = { mission: 4, ret: false, dest: '1:142:6', arrival: JOUR / 1000 + 1210, ships: { lc: 3 } };
    const l = g.stationnersEnRoute([tm], [mv], JOUR);
    assert.equal(l.length, 1, JSON.stringify(l));
    assert.equal(l[0].at, (JOUR / 1000 + 1210) * 1000, 'le mouvement lu donne l\'heure');
    assert.equal(g.stationnersEnRoute([tm], [Object.assign({}, mv, { arrival: JOUR / 1000 + 3600 })], JOUR).length, 2, 'une heure d\'écart : deux vols');
    assert.equal(g.stationnersEnRoute([], [Object.assign({}, mv, { ships: { lf: 50 } })], JOUR).length, 0, 'des chasseurs ne sont pas des transporteurs');
  });
};
