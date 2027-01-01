/* ENH-761. La carte « 6,1 M métal → Lyra, pour Centrale électrique solaire 30 » pose ce
   chantier en priorité quand on l'ouvre, comme le bouton « Livrer » de la page
   du jeu (ENH-207) : pendant le vol, il dit pourquoi les ressources sont
   parties. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'commandeUrl', 'prioRecoit', 'livraisonsEnRoute', 'envoiPrepare', 'envoisSuivis', 'prios', 'priosLf', 'render', 'prioHtml'];
  const empire = modifier => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.b.solar = 22; p.gid = String(101 + i); });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[0].stock = { m: 400000, c: 300000, d: 50000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 50 });
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const transfert = g => g.simulateDay().sessions[0].acts.find(a => a.kind === 'transfer' && a.dest === '1:142:6');
  const lien = (g, a) => new URL(g.commandeUrl(a)).searchParams.get('cpprio');
  /** Ce que la page Flotte dépose, puis que le panneau accueille. */
  const ouvre = (g, a) => { const [gid, tech, lvl] = lien(g, a).split('-');
    g.prioRecoit([{ gid, tech: +tech, lvl: +lvl, at: SOIR, monte: true }]); };

  t('la carte d\'un convoi de file vide nomme son chantier dans le lien', () => {
    const g = empire(), a = transfert(g);
    assert.equal(a.titre, 'Remplir la file · Transporter');
    assert.equal(a.paie.p, 1, 'le chantier est sur la planète qui reçoit');
    assert.match(lien(g, a), new RegExp('^102-\\d+-' + a.paie.lvl + '$'));
  });

  t('ouverte, elle pose le chantier en priorité, et la livraison en route le nomme', () => {
    const g = empire(), a = transfert(g);
    ouvre(g, a);
    assert.deepEqual(g.prios().map(x => [x.kind, x.pid, x.k, x.lvl]), [['b', 'colo', a.paie.k, a.paie.lvl]]);
    // le même vol reste proposé tant qu'il n'est pas parti : la carte ne change pas sous la main
    const b = transfert(g);
    assert.ok(b && b.but === a.but, b && b.but);
    assert.deepEqual(b.res, a.res);
    g.envoiPrepare({ de: '1:142:8', dest: a.dest, mission: 3, ships: a.ships, charge: a.res }, SOIR);
    assert.equal(g.S.envois.length, 1, g.S.planets[0].coords);
    Object.assign(g.S.envois[0], { parti: SOIR, arrivee: SOIR + a.dur * 1000 });
    const l = g.livraisonsEnRoute(g.simulateDay(), SOIR + 1000);
    assert.equal(l.length, 1);
    assert.equal('Pour ' + l[0].chantier.what, a.but);
  });

  t('livré par deux planètes : la seconde carte reste après l\'ouverture de la première', () => {
    const g = empire(s => {
      const m = s.planets[0];
      s.planets.push(Object.assign(JSON.parse(JSON.stringify(m)), { id: 'tiers', name: 'Tierce', coords: '1:142:10', gid: '103' }));
      for (const p of [m, s.planets[2]]) Object.assign(p.b, { smetal: 8, scrystal: 8 });
      s.timers.push({ id: 'b3', kind: 'b', pid: 'tiers', k: 'metal', lvl: 15, end: SOIR + 3 * 3600e3 });
      m.stock = { m: 9000, c: 400000, d: 50000, at: SOIR };
      s.planets[2].stock = { m: 300000, c: 0, d: 50000, at: SOIR };
    });
    const vers = () => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'transfer' && a.dest === '1:142:6');
    const avant = vers();
    assert.equal(avant.length, 2, avant.map(a => a.what).join(' | '));
    ouvre(g, avant[0]);
    assert.deepEqual(vers().map(a => [a.p, a.but]), avant.map(a => [a.p, a.but]));
  });

  t('une cible déjà plus haute sur ce chantier n\'est pas baissée', () => {
    const g = empire(), a = transfert(g);
    g.S.prio = [{ kind: 'b', pid: 'colo', k: a.paie.k, lvl: a.paie.lvl + 3 }];
    ouvre(g, a);
    assert.equal(g.S.prio[0].lvl, a.paie.lvl + 3);
  });

  t('une case de forme de vie se pose aussi', () => {
    const g = empire(s => {
      s.timers.push({ id: 'b2', kind: 'b', pid: 'colo', k: 'metal', lvl: 21, end: SOIR + 3 * 3600e3 });
      s.planets[1].lf = { 11101: { lvl: 30, nom: 'Secteur résidentiel' }, 11102: { lvl: 30, state: 'short', eff: 0, nom: 'Ferme biosphérique', cost: [150000, 60000, 0], next: 31, secs: 3600 } };
    });
    const a = transfert(g);
    assert.equal(lien(g, a), '102-11102-31');
    ouvre(g, a);
    assert.deepEqual(g.priosLf().map(x => [x.pid, x.k, x.lvl]), [['colo', 11102, 31]]);
  });

  t('le secours d\'une planète bridée pose sa centrale', () => {
    const g = empire(s => { s.planets[1].b = Object.assign({}, fixtureState().planets[1].b, { crystal: 12 }); s.planets[0].stock = { m: 5e6, c: 3e6, d: 1e6, at: SOIR }; });
    const a = transfert(g);
    assert.equal(a.but, 'Pour sa centrale, énergie en déficit');
    assert.match(lien(g, a), /^102-(4|12)-\d+$/);
  });

  t('sans chantier, sans charge ou sans planète nommée par le jeu, le lien ne demande rien', () => {
    const g = empire(), a = transfert(g);
    assert.equal(lien(g, Object.assign({}, a, { paie: undefined })), null);
    assert.equal(lien(g, Object.assign({}, a, { res: [0, 0, 0] })), null);
    g.S.planets[1].gid = null;
    assert.equal(lien(g, a), null);
  });

  /* ENH-766 : Wilfried a vu une priorité partir au clic sur une carte d'envoi. */
  t('ouvrir une carte d\'envoi ne retire ni n\'abaisse aucune priorité déjà posée', () => {
    const solaire = (lvl, puis) => Object.assign({ kind: 'b', pid: 'colo', k: 'solar', lvl }, puis ? { puis } : {});
    for (const prio of [[solaire(23)], [solaire(25)], [solaire(22, 26)], [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }, solaire(24)], [{ kind: 't', k: 'astro', lvl: 9 }, solaire(24)]]) {
      const g = empire(s => { s.prio = JSON.parse(JSON.stringify(prio)); Object.assign(s.planets[0].stock, { m: 4e6, c: 3e6, d: 5e5 }); s.planets[0].ships.lc = 500; });
      const a = transfert(g);
      assert.ok(a, 'préalable : un envoi pour ' + JSON.stringify(prio));
      if (lien(g, a)) ouvre(g, a);
      g.envoiPrepare({ de: '1:142:8', dest: a.dest, mission: 3, ships: a.ships, charge: a.res }, SOIR);
      g.render();
      assert.deepEqual(g.S.prio, prio);
      // l'encart « Livrer » du jeu demande le niveau suivant : il n'efface pas le second palier
      g.prioRecoit([{ gid: '102', tech: 4, lvl: 23, at: SOIR, monte: true }]);
      assert.deepEqual(g.S.prio, prio);
    }
  });

  t('Tes priorités : l\'explication se lit derrière le ⓘ, la ligne ne garde que le nom et les boutons', () => {
    const g = empire(s => { s.prio = [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 9 }, { kind: 'b', pid: 'colo', k: 'solar', lvl: 24 }]; });
    const h = g.prioHtml(g.simulateDay()), lignes = h.split('<li').slice(1);
    assert.equal(lignes.length, 2);
    assert.match(lignes[1], /<span class="what">Solaire 24.*<\/span> <button class="i"[^>]*aria-controls="(\w+)".*<div class="why" id="\1" hidden><p>Elle attend son tour/);
    const id = x => /data-ui="([^"]+)"/.exec(x)[1];
    assert.notEqual(id(lignes[0]), id(lignes[1]), 'chaque ⓘ garde son propre état');
  });
};
