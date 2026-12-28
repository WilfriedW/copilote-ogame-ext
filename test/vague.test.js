/* ENH-750 : une recherche en priorité que l'empire met longtemps à réunir se livre en
   une seule vague : chaque planète garde sa part chez elle, puis tout part
   (demande de Wilfried, 2026-12-28, Astrophysique 18 sur Echo). Lancé par
   test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  const W = ['simulateDay', 'S', 'levelCost', 'T', 'production', 'vagueHeures', 'surplusListe', 'mse'];
  const regles = heures => { const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8')); if (heures !== undefined) r.vague = { heures }; return r; };
  /** La mère vise Astrophysique 12 (1,9 M métal, 3,8 M cristal, 1,9 M deut),
      des jours de production. Deux colonies jumelles peuvent la livrer. */
  const scene = ({ a, b, mere, heures, mod } = {}) => {
    const s = fixtureState();
    const m = s.planets[0], c = s.planets[1], e = JSON.parse(JSON.stringify(c));
    s.planets.push(Object.assign(e, { id: 'colo2', name: 'Colonie 2' }));
    Object.assign(m.b, { lab: 12, metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 14, scrystal: 14, sdeut: 12 });
    m.stock = Object.assign({ m: 2000000, c: 500000, d: 2000000 }, mere, { at: JOUR });
    m.ships = {};
    Object.assign(s.tech, { energy: 12, astro: 11, espionage: 8, impulse: 6, computer: 10 });
    s.prio = [{ kind: 't', k: 'astro', lvl: 12 }];
    [[c, '1002', '1:140:6', a], [e, '1003', '1:141:6', b]].forEach(([p, gid, coords, st]) => {
      Object.assign(p, { gid, coords, ships: { lc: 200 } });
      Object.assign(p.b, { metal: 22, crystal: 20, deut: 18, solar: 24, smetal: 14, scrystal: 14, sdeut: 10, shipyard: 2, robot: 10 });
      p.stock = Object.assign({ m: 300000, c: 800000, d: 100000 }, st, { at: JOUR });
    });
    m.gid = '1001';
    s.slots = { fleet: [0, 10], at: JOUR };
    if (mod) mod(s, m, c, e);
    return loadApp(s, JOUR, W, undefined, undefined, undefined, regles(heures));
  };
  const s0 = g => g.simulateDay().sessions[0];
  const vols = g => s0(g).acts.filter(x => x.kind === 'transfer' && /Astrophysique/.test(x.why));
  const PRET = { a: { c: 2500000 }, b: { c: 2500000 } };

  t('ENH-750 : rules.json la règle, 0 la coupe, une valeur illisible reprend 24 h', () => {
    assert.equal(regles().vague.heures, 24);
    assert.equal(scene().vagueHeures(), 24);
    assert.equal(scene({ heures: 0 }).vagueHeures(), Infinity);
    assert.equal(scene({ heures: 'x' }).vagueHeures(), 24);
  });

  t('ENH-750 : tant que le compte n\'y est pas, aucun convoi, chaque planète garde sa part', () => {
    const g = scene(), x = s0(g);
    assert.equal(vols(g).length, 0, JSON.stringify(vols(g).map(v => v.what)));
    assert.deepEqual(x.vague.map(v => v.p), [1, 2]);
    assert.ok(x.vague.every(v => v.res[1] > 0), 'du cristal de côté sur les deux');
    assert.match(x.prio.find(e => e.id.startsWith('t:')).convoi, /une seule vague/);
  });

  t('ENH-750 : coupée, le convoi part au fil de l\'eau comme avant', () => {
    assert.ok(vols(scene({ heures: 0 })).length > 0);
  });

  t('ENH-750 : une recherche courte à réunir part au fil de l\'eau', () => {
    const g = scene({ heures: 700 });
    assert.ok(vols(g).length > 0);
    assert.equal(s0(g).vague.length, 0);
  });

  t('ENH-750 : le compte y est, tout part à la même connexion, sans envoyer deux fois le même manque', () => {
    const g = scene(PRET), v = vols(g), cout = g.levelCost(g.T.astro, 12);
    assert.deepEqual(v.map(x => x.p).sort(), [1, 2]);
    const cristal = v.reduce((n, x) => n + x.res[1], 0), manque = cout[1] - 500000;
    assert.ok(cristal >= manque * .999, `cristal parti ${cristal}, manque ${manque}`);
    assert.ok(cristal <= manque + 1000000, `pas le double : ${cristal} pour ${manque}`);
    assert.ok(g.simulateDay().sessions.slice(0, 6).some(x => x.acts.some(a => a.kind === 't' && a.k === 'astro' && a.lvl === 12)), 'et la recherche se lance');
  });

  t('ENH-750 : un hangar presque plein envoie sa part avant, l\'autre planète attend', () => {
    const g = scene({ mod: (s, m, c) => { c.b.scrystal = 7; }, a: { c: 850000 } });
    assert.ok(850000 >= g.production(g.S.planets[1]).cap[1] * .9, 'préalable : hangar presque plein ' + g.production(g.S.planets[1]).cap[1]);
    const v = vols(g);
    assert.deepEqual(v.map(x => x.p), [1]);
    assert.ok(v[0].res[1] > 500000);
  });

  /* Le cristal gardé rendait payables des chantiers que la planète ne se
     serait pas offerts sur sa production : la recherche ne se réunissait
     jamais (Indigo, save du 2026-12-26). */
  t('ENH-750 : la part gardée ne finance pas les chantiers de la planète', () => {
    const g = scene({ a: { m: 9e6, c: 2500000 }, b: { c: 100000 } });
    const x = s0(g), garde = x.vague.find(v => v.p === 1);
    assert.ok(garde, 'la colonie garde sa part');
    const pr = g.production(g.S.planets[1]);
    const jour = g.simulateDay().sessions.flatMap(y => y.acts).filter(a => a.p === 1 && a.kind === 'b');
    for (const a of jour) assert.ok(a.cost[1] <= pr.c * 13 + 1, `${a.what} coûte ${a.cost[1]} de cristal, ${Math.round(pr.c)}/h`);
  });

  t('ENH-750 : une planète sans transporteur est servie par la flotte d\'une autre', () => {
    const g = scene(Object.assign({ mod: (s, m, c, e) => { c.ships = {}; e.ships = { lc: 600 }; } }, PRET));
    const v = vols(g).find(x => x.mission === 4);
    assert.ok(v && v.p === 2 && v.dest === '1:140:6', 'des transporteurs à vide vont charger : ' + JSON.stringify(vols(g).map(x => x.what)));
  });

  t('ENH-750 : un petit reste ne bloque pas la recherche, le dernier vol se complète', () => {
    const c = scene().levelCost(scene().T.astro, 12)[1];
    /* Le hangar de la mère est plein : elle ne produira pas les 2 000 qui manquent. */
    const g = scene(Object.assign({ mere: { c: c - 2000 }, mod: (s, m) => { m.b.scrystal = 6; } }, PRET));
    const v = vols(g);
    assert.equal(v.length, 1, JSON.stringify(v.map(x => x.what)));
    assert.ok(v[0].res[1] >= 2000);
  });

  t('ENH-750 : la part gardée n\'est pas « en trop » sur la planète qui la garde', () => {
    const g = scene({ mod: (s, m, c) => { c.b.smetal = 7; }, a: { m: 1000000, c: 700000, d: 500000 } }), p = g.simulateDay();
    const depenses = () => g.surplusListe(p).filter(x => x.c.pid === g.S.planets[1].id).flatMap(x => x.solutions).filter(y => y.type === 'depense');
    assert.ok(depenses().length, 'préalable : du métal en trop, à dépenser sur place');
    p.sessions[0].vague = [{ p: 1, key: 't:astro12', label: 'Astrophysique 12', res: [1000000, 0, 0] }];
    assert.equal(depenses().length, 0, 'tout le métal est promis à la vague');
  });
};
