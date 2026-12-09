/* La cible du joueur avant le reste (choix de Wilfried, 2026-12-09) : l'ordre
   des chantiers vient de rules.json (cible, mines, énergie, plafond, hangar),
   un convoi livre au-dessus du hangar au lieu de le faire monter, le hangar
   qui n'est pas plein se monte le soir, et « Pas avant ma cible » repousse un
   chantier de la planète. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'simulateDay', 'pickBuildings', 'production', 'stockNow', 'levelCost', 'B', 'pasAvantDe', 'previsionnel'];
  const JOUR = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const charge = (mod, now) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = now || SOIR; });
    if (mod) mod(s);
    return loadApp(s, now || SOIR, W);
  };
  const cands = (g, now, i) => { const p = g.S.planets[i || 0]; return g.pickBuildings(Object.assign({}, p, { st: g.stockNow(p) }), { T: now || SOIR, iv: 1.5, goals: [] }); };

  /* Trois débordements de métal fermés dans la semaine, plein dans quatre heures. */
  const presquePlein = now => s => {
    s.planets[0].b.solar = 30; s.planets[0].b.smetal = 2;
    s.__win = { __surplusLog: Array.from({ length: 3 }, (_, i) => ({ pid: 'mere', k: 0, d: now - (i + 1) * 864e5, f: now - (i + 1) * 864e5 + 36e5 })) };
  };
  t('la cible passe devant le secours d\'énergie quand elle est payable', () => {
    const g = charge(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10 }]; s.planets[0].b.solar = 1; });
    const a = g.simulateDay().sessions[0].acts.find(x => x.kind === 'b' && x.p === 0);
    assert.equal(a && a.k, 'lab', 'la cible d\'abord : ' + (a && a.what));
  });

  t('les mines passent devant le hangar', () => {
    const g = charge(s => { presquePlein(SOIR)(s); }), p = g.S.planets[0], pr = g.production(p);
    p.stock.m = pr.cap[0] - pr.m * 4;
    const l = cands(g).map(c => c.k), m = l.findIndex(k => ['metal', 'crystal', 'deut'].includes(k)), h = l.indexOf('smetal');
    assert.ok(m >= 0 && h > m, 'une mine, puis le hangar : ' + l.join(', '));
  });

  t('le profil range les familles : un raideur qui coche Stockage voit le hangar avant la mine', () => {
    const rangs = profil => {
      const g = charge(s => { presquePlein(SOIR)(s); if (profil) s.profil = profil; }), p = g.S.planets[0], pr = g.production(p);
      p.stock.m = pr.cap[0] - pr.m * 4;
      const l = cands(g).map(c => c.k);
      return { m: l.findIndex(k => ['metal', 'crystal', 'deut'].includes(k)), h: l.indexOf('smetal'), l };
    };
    const r = rangs({ style: 'raideur', classe: '', activite: 'actif', focus: ['stock'], set: true });
    assert.ok(r.h >= 0 && r.m > r.h, 'hangar puis mine : ' + r.l.join(', '));
    const m = rangs({ style: 'mineur', classe: '', activite: 'actif', focus: ['infra', 'recherche', 'expo'], set: true });
    assert.ok(m.m >= 0 && m.h > m.m, 'le mineur : mine puis hangar : ' + m.l.join(', '));
  });

  t('l\'ordre des familles se lit dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.deepEqual(r.ordreChantiers, ['cible', 'besoin', 'mine', 'energie', 'installation', 'plafond', 'hangar']);
  });

  /* Nanites 1 coûte 1 M de métal, plus que le hangar de la mère : la colonie a
     des transporteurs, un convoi peut venir. */
  const nanites = colo => s => {
    s.prio = [{ kind: 'b', pid: 'mere', k: 'nanite', lvl: 1 }];
    s.planets[0].b.robot = 10; s.tech.computer = 10;
    if (colo) { s.planets[1].ships = { lc: 40, sc: 10 }; Object.assign(s.planets[1].stock, { m: 3e6, c: 2e6, d: 5e5 }); }
  };

  t('un convoi possible : la cible reste le pas, pas de hangar', () => {
    const p = charge(nanites(true)).simulateDay();
    const tout = p.sessions.flatMap(x => x.acts.concat(x.waits));
    assert.ok(!tout.some(a => a.p === 0 && a.k === 'smetal' && /priorité/.test(a.why || '')), 'pas de hangar pour la cible : '
      + tout.filter(a => a.k === 'smetal').map(a => a.what + ' | ' + a.why).join(' / '));
    assert.ok(p.sessions[0].goals.some(x => x.key === 'prio:mere:nanite1'), 'elle épargne pour Nanites 1 : ' + p.sessions[0].goals.map(x => x.key).join(', '));
    assert.ok(tout.some(a => a.kind === 'transfer' && (a.pour || []).includes('prio:mere:nanite1')), 'un convoi part pour elle');
  });

  t('aucun convoi possible : le hangar reste le pas', () => {
    const p = charge(nanites(false)).simulateDay();
    assert.ok(p.sessions.flatMap(x => x.acts.concat(x.waits)).some(a => a.k === 'smetal'), 'le hangar de métal est demandé');
  });

  t('un hangar pas encore plein se monte le soir, pas l\'après-midi', () => {
    const remplit = now => {
      const g = charge(s => { presquePlein(now)(s); }, now), p = g.S.planets[0], pr = g.production(p);
      g.S.planets[0].stock.m = pr.cap[0] - pr.m * 4;
      return cands(g, now).some(c => c.k === 'smetal');
    };
    assert.ok(remplit(SOIR), 'le soir, le hangar sort');
    assert.ok(!remplit(JOUR), 'l\'après-midi, non');
  });

  t('« Pas avant ma cible » écarte le chantier tant que la cible n\'est pas atteinte', () => {
    const sans = charge(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10 }]; s.planets[0].b.solar = 30; });
    const k = cands(sans).map(c => c.k).find(x => x !== 'lab');
    assert.ok(k, 'un autre chantier est proposé');
    const avec = charge(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10 }]; s.planets[0].b.solar = 30; s.pasAvant = { mere: [k] }; });
    assert.ok(!cands(avec).some(c => c.k === k), k + ' repoussé');
    const finie = charge(s => { s.pasAvant = { mere: [k] }; });
    assert.equal(finie.pasAvantDe(finie.S.planets[0]).size, 0, 'sans cible, rien n\'est retenu');
  });

  t('« Pas avant ma cible » ne retient pas le secours d\'énergie', () => {
    const g = charge(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'lab', lvl: 10 }]; s.planets[0].b.solar = 1; s.pasAvant = { mere: ['solar'] }; });
    assert.ok(cands(g).some(c => c.k === 'solar'), 'la centrale reste');
  });
};
