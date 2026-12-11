/* ENH-391 : une priorité de forme de vie (la Raffinerie de cristaux 6 de Wilfried, le
   2026-12-07) épargne et se fait livrer comme une priorité de bâtiment : un
   convoi de palier part vers elle, même quand une priorité de bâtiment
   épargne ailleurs et coupe les convois « Remplir la file ».
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'prioHtml'];
  /** La colonie vise une case de forme de vie qu'elle mettrait des heures à
      payer seule ; la mère, riche, a des transporteurs, et sa file de
      bâtiments tourne avec une priorité Robots 7 qui épargne derrière. */
  const empire = (modifier) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 'b2', kind: 'b', pid: 'colo', k: 'metal', lvl: 21, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].gid = '102';
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    s.planets[1].lf = { 11101: { lvl: 30, nom: 'Secteur résidentiel' },
      11102: { lvl: 30, state: 'short', eff: 0, nom: 'Ferme biosphérique', cost: [150000, 60000, 0], next: 31, secs: 3600,
        seen: { 31: [150000, 60000, 0], 32: [180000, 72000, 0] } } };
    s.planets[0].stock = { m: 900000, c: 600000, d: 80000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 80 });
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    s.prio = [{ kind: 'b', pid: 'mere', k: 'robot', lvl: 7 }, { kind: 'lf', pid: 'colo', k: 11102, lvl: 31 }];
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W, null, false, null);
  };
  const palier = plan => plan.sessions[0].acts.filter(a => a.titre === 'Livrer le palier · Transporter' && a.dest === '1:142:6');

  t('Priorité de forme de vie : un convoi de palier la livre, même quand une priorité de bâtiment épargne ailleurs', () => {
    const g = empire(), plan = g.simulateDay(), a = palier(plan);
    assert.equal(a.length, 1, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.match(a[0].why, /De quoi monter Ferme biosphérique 30 → 31/);
    assert.match(g.prioHtml(plan), /Transport depuis .*Planète mère.* : de quoi monter Ferme biosphérique 30 → 31\./, 'Tes priorités le dit');
    assert.ok(a[0].res[0] > 0 && a[0].res[0] <= 150000, 'pas plus que le métal de la case');
  });

  t('Priorité de forme de vie : le niveau suivant vers le niveau visé, et la case se lance une fois livrée', () => {
    const plan = empire(s => { s.prio[1].lvl = 32; s.day.nightStart = 4; s.day.nightEnd = 5; }).simulateDay(), a = palier(plan);
    assert.equal(a.length, 1, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.match(a[0].why, /Ferme biosphérique 30 → 31, vers ta cible 32/);
    const lance = plan.sessions.some(se => se.acts.some(x => x.kind === 'lf' && x.p === 1 && x.id === 11102));
    assert.ok(lance, 'l\'épargne de la priorité ne bloque pas sa propre case');
  });

  t('Priorité de forme de vie : derrière une priorité de bâtiment de la même planète, elle attend son tour', () => {
    const plan = empire(s => { s.prio.unshift({ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }); }).simulateDay();
    assert.ok(!palier(plan).some(a => /Ferme biosphérique/.test(a.why)), 'pas de convoi pour la case');
    const e = plan.sessions[0].prio.find(x => x.id === 'lf:colo:11102');
    assert.match(e.etat, /attend son tour, derrière Usine de robots 9|attend son tour, derrière Robots 9/);
  });

  t('Priorité sans convoi : quand aucune planète n\'a de quoi donner, elle le dit', () => {
    const plan = empire(s => { s.planets[0].stock = { m: 30000, c: 10000, d: 80000, at: SOIR }; }).simulateDay();
    assert.equal(palier(plan).length, 0);
    const e = plan.sessions[0].prio.find(x => x.id === 'lf:colo:11102');
    assert.match(e.etat, /Pas de convoi : aucune planète n'a de quoi donner au-delà de ses propres chantiers\./);
  });
};
