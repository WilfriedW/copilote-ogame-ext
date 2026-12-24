/* ENH-301 : les foreuses ne prennent que l'énergie sûre (sans les satellites,
   même autorisés) qui reste une fois réservée celle des prochains niveaux de
   mine. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const WANT = ['S', 'rankUpgrades', 'production', 'foreusesReglages', 'simulateDay', 'crawlerMax', 'commandeUrl', 'foreusesEnergieLueMaxH', 'utilesSurPlace'];
  const MINES = ['metal', 'crystal', 'deut'];
  /* Poutinia Prime de l'issue : 130 satellites autorisés, et environ +1 120
     d'énergie sans eux (`net` règle cette marge). */
  const charge = (net, modifier, rules) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.cls = 'collector'; s.settings.sats = true; s.tech.energy = 12; s.day.focus = 'eco';
    s.tech.combustion = 6; s.tech.armour = 4; s.tech.laser = 4;
    const p = s.planets[1]; p.tmax = 148; p.sats = 130; p.crawlers = 0;
    Object.assign(p.b, { metal: 30, crystal: 28, deut: 24, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6 });
    if (modifier) modifier(s);
    const g = loadApp(s, SOIR, WANT, undefined, undefined, undefined, rules);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = sans().eCons + net - sans().eProd;
    return g;
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.foreuses = Object.assign({}, r.foreuses, over);
    return r;
  };
  // L'énergie des N mines les mieux classées : la réserve que les foreuses laissent.
  const reserve = (g, n) => g.rankUpgrades(g.S.planets[1]).filter(u => MINES.includes(u.key)).slice(0, n)
    .reduce((a, u) => a + u.eCons, 0);
  const foreuse = g => g.rankUpgrades(g.S.planets[1]).find(u => u.key === 'crawl');

  t('ENH-301 : cas Poutinia, plus de foreuses sur l\'énergie des satellites, une mine passe devant', () => {
    const g = charge(1120);
    const q = g.S.planets[1], tout = g.production(q);
    assert.ok(tout.eProd - tout.eCons > 4000, 'préalable : les satellites donnent une large marge apparente');
    const r = g.rankUpgrades(q);
    assert.ok(!r.some(u => u.key === 'crawl'), 'aucune foreuse : 1 120 ne couvre pas la réserve des mines');
    assert.ok(MINES.includes(r[0].key), 'une mine en tête : ' + r[0].key);
    const cartes = g.simulateDay().sessions.flatMap(x => x.acts).filter(a => a.p === 1 && a.ships && a.ships.crawl);
    assert.deepEqual(cartes, [], 'pas de carte de foreuses');
  });

  t('ENH-301 : sans l\'énergie sûre (rules.json), les satellites les justifiaient', () => {
    assert.ok(foreuse(charge(1120, null, regles({ energieSure: false }))), 'c\'était la carte des 64 foreuses');
  });

  t('ENH-301 : les foreuses se dimensionnent sur l\'énergie sûre au-delà de la réserve des mines', () => {
    const g0 = charge(1120), res = reserve(g0, 2);
    assert.ok(res > 0, 'la réserve des deux prochaines mines');
    const g = charge(res + 1100);
    const f = foreuse(g);
    assert.ok(f, 'une marge sûre de 1 100 au-delà de la réserve');
    assert.equal(f.eLibre, 1100);
    assert.equal(f.n, 22, '1 100 d\'énergie, 50 par foreuse');
  });

  t('ENH-301 : la réserve suit reserveMinesN, et la surcharge double le prix d\'une foreuse', () => {
    const res = reserve(charge(1120), 2);
    assert.equal(foreuse(charge(res + 1100, null, regles({ reserveMinesN: 0 }))).n, Math.floor((res + 1100) / 50),
      'sans réserve, toute la marge sûre');
    assert.equal(foreuse(charge(res + 1100, s => { s.planets[1].overload = true; })).n, 11, '100 par foreuse en surcharge');
    assert.equal(charge(0, null, regles({ reserveMinesN: 'x' })).foreusesReglages().reserveMinesN, 2);
    assert.deepEqual(charge(0).foreusesReglages(), { reserveMinesN: 2, energieSure: true });
  });

  t('ENH-301 : la carte des foreuses dit d\'où vient leur énergie', () => {
    // Mines chères et grosse marge sûre : les foreuses passent devant.
    const g = charge(60000, s => { Object.assign(s.planets[1].b, { metal: 34, crystal: 32, deut: 30 });
      s.planets[1].stock = { m: 9e7, c: 9e7, d: 9e7, at: SOIR }; });
    assert.equal(g.rankUpgrades(g.S.planets[1])[0].key, 'crawl', 'préalable : les foreuses en tête');
    const c = g.simulateDay().sessions.flatMap(x => x.acts).find(a => a.p === 1 && a.ships && a.ships.crawl);
    assert.ok(c, 'une carte de foreuses');
    assert.match(c.why, /d'énergie sûre en trop, hors réserve des mines et hors satellites/, c.why);
  });

  /* ISS-650 : une énergie relue il y a longtemps (calage d'avant une montée
     de forme de vie) ne justifie plus de foreuse ; et la carte dit à la page
     ce que la planète garde, pour qu'elle borne sur l'énergie du jeu. */
  t('ISS-650 : énergie relue depuis plus de energieLueMaxH heures, pas de foreuse', () => {
    const res = reserve(charge(1120), 2);
    const g = charge(res + 1100);
    assert.equal(g.foreusesEnergieLueMaxH(), 2, 'deux heures dans rules.json');
    g.S.planets[1].energyAt = SOIR - 30 * 60e3;
    assert.ok(foreuse(g), 'relue il y a 30 min : la carte sort');
    g.S.planets[1].energyAt = SOIR - 3 * 36e5;
    assert.ok(!foreuse(g), 'relue il y a 3 h : plus de foreuse');
    const cartes = g.simulateDay().sessions.flatMap(x => x.acts).filter(a => a.p === 1 && a.ships && a.ships.crawl);
    assert.deepEqual(cartes, [], 'ni de carte');
  });

  t('ISS-650 : la carte de foreuses porte la garde d\'énergie jusqu\'au lien de la page', () => {
    const g = charge(60000, s => { Object.assign(s.planets[1].b, { metal: 34, crystal: 32, deut: 30 });
      s.planets[1].stock = { m: 9e7, c: 9e7, d: 9e7, at: SOIR }; s.planets[1].gid = '33701'; s.host = 's1-fr.ogame.gameforge.com'; });
    const q = g.S.planets[1], f = foreuse(g);
    const sats = g.production(q).eProd - g.production(Object.assign({}, q, { sats: 0 })).eProd;
    assert.ok(sats > 0 && f.garde >= sats, `la garde compte l'énergie des satellites : ${f.garde} ≥ ${sats}`);
    assert.equal(f.parE, 50);
    const c = g.simulateDay().sessions.flatMap(x => x.acts).find(a => a.p === 1 && a.ships && a.ships.crawl);
    assert.ok(c, 'une carte de foreuses');
    const url = g.commandeUrl(c) || '';
    assert.match(url, /openTech=217&cpnombre=\d+&cpgarde=\d+&cpe=50/, url);
  });

  /* ISS-712 : Iris (1:90:13) à −255 d'énergie, carte « Construire 33
     foreuses · Dépenser · deutérium ». Le deutérium au plafond reprenait des
     foreuses qu'une session plus tardive du plan lançait, sur l'énergie de
     ce moment-là. */
  const planFuturesForeuses = n => ({ sessions: [{ acts: [], waits: [] },
    { acts: [{ kind: 'shipbuild', ships: { crawl: n }, p: 1, what: `Construire ${n} foreuses`, cost: [2000 * n, 2000 * n, 1000 * n] }], waits: [] }] });
  const foreusesDepense = (g, n) => g.utilesSurPlace(g.S.planets[1], planFuturesForeuses(n), [9e9, 9e9, 9e9], 2)
    .filter(c => c.ships && c.ships.crawl);

  t('ISS-712 : énergie négative maintenant, les foreuses d\'une session plus tardive ne se proposent pas pour vider le deutérium', () => {
    const g = charge(-255);
    assert.ok(!foreuse(g), 'préalable : aucune foreuse sur l\'énergie de maintenant');
    assert.deepEqual(foreusesDepense(g, 33), []);
  });

  t('ISS-712 : avec de l\'énergie maintenant, au plus ce qu\'elle paie, garde comprise', () => {
    const res = reserve(charge(1120), 2);
    const g = charge(res + 1100), f = foreuse(g);
    assert.equal(f.n, 22, 'préalable : 22 foreuses sur l\'énergie de maintenant');
    const d = foreusesDepense(g, 33);
    assert.equal(d.length, 1);
    assert.equal(d[0].ships.crawl, 22, '22, pas les 33 du plan');
    assert.deepEqual(d[0].cost, [44000, 44000, 22000]);
    assert.equal(d[0].garde, f.garde);
    assert.equal(d[0].parE, 50);
  });
};
