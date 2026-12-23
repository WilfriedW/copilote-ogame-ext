/* ISS-699 : le vécu du 22/12 au soir. Atlas a 25 GT et 530 PT au sol ;
   « Ramener la soute » en envoyait 25 GT et 233 PT vers Echo, et « Avant la
   nuit » faisait décoller les mêmes 25 GT et les 530 PT vers Iris. Un vaisseau
   ne part qu'une fois : ce qu'une carte emporte se retire à la suivante.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const LE_SOIR = new Date(2026, 10, 8, 21, 46, 0).getTime();
  const WANT = ['S', 'dailyMissions', 'fleetsavePlan', 'flotteAuSol', 'pickCargo', 'shipStats', 'missionDone'];
  /** Atlas a de la soute en trop, Echo est pleine et sans transporteur. */
  function empire(mod, now = LE_SOIR) {
    const s = fixtureState(), base = s.planets[0];
    s.settings.fleet = 2;  // Atlas vers Echo se pose avant le coucher
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.day.nightStart = 22.75; s.day.nightEnd = 6;
    const pl = (id, name, coords, ships, m) => Object.assign({}, base, { id, name, coords, gid: undefined, ships, shipsAt: now, stock: { m, c: 0, d: 400000, at: now } });
    s.planets = [
      pl('atla', 'Atlas', '1:142:8', { lc: 25, sc: 530, pf: 1, bc: 1, rec: 2 }, 600000),
      pl('echo', 'Echo', '1:146:8', { pr: 5 }, 1500000),
      pl('iris', 'Iris', '1:144:8', { lc: 60, sc: 5, rec: 1 }, 100000)
    ];
    s.moves = []; s.arrived = []; s.listeVue = now;
    if (mod) mod(s);
    return loadApp(s, now, WANT);
  }
  const envois = (g, p) => g.dailyMissions().filter(m => m.mission && m.ships && g.S.planets[m.p] === p && !g.S.daily.no['m:' + m.id] && !g.missionDone(m));
  const nuitDe = (g, id) => g.dailyMissions().find(m => m.abri && g.S.planets[m.p].id === id);
  const soute = (g, de) => g.dailyMissions().find(m => /^cargo-split/.test(m.id) && g.S.planets[m.p].id === de);
  /** Aucune planète ne se voit demander plus de vaisseaux qu'elle n'en a au sol. */
  function pasDeDoublon(g) {
    for (const p of g.S.planets) {
      const pris = {}, sol = g.flotteAuSol(p), l = envois(g, p);
      for (const m of l) for (const [k, n] of Object.entries(m.ships)) pris[k] = (pris[k] || 0) + n;
      for (const [k, n] of Object.entries(pris)) assert.ok(n <= (sol[k] || 0), `${p.name} : ${n} ${k} demandés pour ${sol[k] || 0} au sol — ` + l.map(m => m.what).join(' | '));
    }
  }

  t('ISS-699 : « Ramener la soute » et la mise à l\'abri ne comptent pas les mêmes vaisseaux', () => {
    const g = empire(), r = soute(g, 'atla'), n = nuitDe(g, 'atla');
    assert.ok(r && n, 'les deux cartes sortent : ' + g.dailyMissions().map(m => m.what).join(' | '));
    pasDeDoublon(g);
    const sol = g.flotteAuSol(g.S.planets[0]);
    for (const k of ['lc', 'sc']) assert.equal((r.ships[k] || 0) + (n.ships[k] || 0), sol[k], k + ' : tout part, une seule fois');
    assert.equal(n.ships.rec, 2, 'le reste de la flotte part à l\'abri');
  });

  t('ISS-699 : trop tard pour arriver avant le coucher, la soute part avec la mise à l\'abri de sa planète', () => {
    // Le vécu : à 21 h 47, coucher à 22 h, la soute se posait sur Echo à 22 h 11.
    const g = empire(null, new Date(2026, 10, 8, 22, 40, 0).getTime()), n = nuitDe(g, 'atla');
    assert.ok(!soute(g, 'atla'), 'la carte tardive sort encore');
    assert.equal(n.ships.lc, 25); assert.equal(n.ships.sc, 530);
  });

  t('ISS-699 : ce qui reste à Atlas lève encore tout son stock, et la carte dit ce qui n\'est pas dans ce vol', () => {
    const g = empire(), n = nuitDe(g, 'atla');
    assert.ok(!n.how.some(h => /restent au sol faute de soute/.test(h)), n.how.join(' '));
    assert.ok(n.how.some(h => /Pas dans ce vol/.test(h) && /«\u00a0?\s?Non/.test(h)), n.how.join(' '));
  });

  t('ISS-699 : « Ramener la soute » refusée ou faite, toute la flotte repart à l\'abri', () => {
    const id = soute(empire(), 'atla').id;
    for (const [quoi, mod] of [['refusée', s => { s.daily.no = { ['m:' + id]: LE_SOIR }; }], ['faite', s => { s.daily.done = { [id]: LE_SOIR }; }]]) {
      const n = nuitDe(empire(mod), 'atla');
      assert.equal(n.ships.lc, 25, quoi); assert.equal(n.ships.sc, 530, quoi);
      assert.ok(!n.how.some(h => /Pas dans ce vol/.test(h)), quoi);
    }
  });

  t('ISS-699 : un donneur qui sert deux planètes ne prête pas deux fois les mêmes grands transporteurs', () => {
    const g = empire(s => {
      s.planets[0].ships = { lc: 25, sc: 900 };
      s.planets[1].stock.m = 700000;
      s.planets[2].ships = { pr: 1 }; s.planets[2].stock.m = 700000;
    });
    assert.equal(g.dailyMissions().filter(m => /^cargo-split/.test(m.id) && m.p === 0).length, 2, g.dailyMissions().map(m => m.what).join(' | '));
    pasDeDoublon(g);
  });

  t('ISS-699 : le ralentisseur prêté n\'est plus dans la mise à l\'abri du prêteur', () => {
    const g = empire(s => { s.planets[2].ships = { lc: 60 }; });
    const r = g.dailyMissions().find(m => /^ralentisseur/.test(m.id) && m.p === 0);
    assert.ok(r, 'Atlas prête un vaisseau lent : ' + g.dailyMissions().map(m => m.what).join(' | '));
    pasDeDoublon(g);
  });
};
