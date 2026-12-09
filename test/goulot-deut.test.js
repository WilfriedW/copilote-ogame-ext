/* ENH-352, 2e partie (choix de Wilfried : « Satellites + goulot deut ») :
   quand le deutérium retient les priorités du joueur, le synthétiseur passe
   devant, les satellites au sol comptent pour les mines, un chantier hors
   priorité qui coûte du deutérium recule, et le Marchand est proposé.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['S', 'simulateDay', 'production', 'goulot', 'goulotDeut', 'goulotReglages', 'besoinPriorites', 'besoinEmpire', 'dailyMissions', 'pickBuildings', 'levelCost', 'B'];
  /* Le cas de Wilfried : une recherche intergalactique en priorité, du métal
     et du cristal en masse, presque plus de deutérium ; 88 satellites refusés
     mais l'énergie tient avec eux. */
  const charge = (opts = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    s.tech.irn = 5; s.prio = opts.prio === undefined ? [{ kind: 't', k: 'irn', lvl: 6 }] : opts.prio;
    s.planets[0].stock = { m: 20e6, c: 20e6, d: 50000, at: SOIR };
    const p = s.planets[1]; p.tmax = 16; p.sats = 88;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6,
      terra: 5, lab: 1, smetal: 14, scrystal: 14, sdeut: 14 });
    p.cases = { pris: 150, max: 220 };
    p.stock = Object.assign({ m: 20e6, c: 20e6, d: 50000 }, opts.stock, { at: SOIR });
    const g = loadApp(s, SOIR, WANT, undefined, undefined, undefined, opts.rules);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = sans().eCons - 1200 - sans().eProd;
    return g;
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.goulot = Object.assign({}, r.goulot, over);
    return r;
  };
  const batis = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'b' && a.p === 1);
  const beaucoup = { prio: [{ kind: 't', k: 'irn', lvl: 6 }] };

  t('ENH-352 : le deutérium qui manque aux priorités est le goulot', () => {
    const g = charge();
    assert.deepEqual(g.besoinPriorites(), [7680000, 12800000, 5120000], 'Réseau de recherche intergalactique 6');
    const gl = g.goulot();
    assert.equal(gl && gl.k, 2, JSON.stringify(gl));
    assert.equal(gl.manque, 5120000 - 100000);
    assert.ok(g.goulotDeut());
    assert.equal(g.besoinEmpire()[2], 2, 'le deutérium prend la borne haute');
  });

  t('ENH-352 : sans priorité, ou avec le deutérium en stock, pas de goulot', () => {
    assert.equal(charge({ prio: [] }).goulot(), null);
    const g = charge({ stock: { d: 6e6 } });
    assert.equal(g.goulot(), null, JSON.stringify(g.goulot()));
    assert.ok(!g.goulotDeut());
  });

  t('ENH-352 : le seuil en heures se règle dans rules.json', () => {
    assert.equal(charge().goulotReglages().heuresMin, 6);
    assert.equal(charge({ rules: regles({ heuresMin: 100000 }) }).goulotReglages().heuresMin, 6, 'hors bornes');
    // un petit manque : sous 6 h de production, il ne bloque rien ; à 0 h, si
    const peu = { stock: { d: 5.05e6 } };
    assert.equal(charge(peu).goulot(), null, JSON.stringify(charge(peu).goulot()));
    assert.equal(charge(Object.assign({ rules: regles({ heuresMin: 0 }) }, peu)).goulot().k, 2);
  });

  t('ENH-352 : sous le goulot, le synthétiseur passe devant, satellites comptés', () => {
    const b = batis(charge(beaucoup));
    assert.equal(b[0] && b[0].what, 'Synthétiseur de deutérium 25', b.map(a => a.what + ' : ' + a.why).join(' | '));
    assert.match(b[0].why, /^Le deutérium retient tes priorités : il en manque 5,02 M, soit /);
    assert.ok(!b.some(a => /^Centrale électrique/.test(a.what)), b.map(a => a.what).join(', '));
  });

  t('ENH-352 : sans goulot, rien ne change pour le synthétiseur', () => {
    const b = batis(charge({ stock: { d: 6e6 } }));
    assert.ok(!b.some(a => /^Le deutérium retient/.test(a.why || '')), b.map(a => a.what + ' : ' + a.why).join(' | '));
  });

  t('ENH-352 : sous le goulot, un chantier hors priorité qui coûte du deutérium recule', () => {
    const cands = g => g.pickBuildings(Object.assign({}, g.S.planets[1], { st: [20e6, 20e6, 50000] }), { T: SOIR, iv: 2, goals: [] })
      .map(c => ({ k: c.k, d: g.levelCost(g.B[c.k], c.lvl)[2] }));
    const sous = cands(charge(beaucoup)), i = sous.findIndex(c => c.d > 0);
    assert.ok(i > 0, 'un chantier qui coûte du deutérium, derrière au moins un autre : ' + JSON.stringify(sous));
    assert.ok(sous.slice(i).every(c => c.d > 0), JSON.stringify(sous));
    // sans goulot, le classement garde son ordre : le labo d'abord, ici.
    // ENH-453 : les mines passent devant les installations par défaut ; le
    // décor range les installations d'abord pour garder le labo en tête.
    const r = regles(); r.ordreChantiers = ['cible', 'besoin', 'installation', 'mine', 'energie', 'plafond', 'hangar'];
    const sans = cands(charge({ stock: { d: 6e6 }, rules: r }));
    assert.ok(sans.length > 1 && sans[0].d > 0, JSON.stringify(sans));
  });

  t('ENH-352 : le Marchand propose du cristal contre du deutérium pour les priorités', () => {
    const g = charge();
    const m = g.dailyMissions().find(x => /^merchant:/.test(x.id));
    assert.ok(m, g.dailyMissions().map(x => x.id).join(', '));
    assert.match(m.what, /^Échanger du (métal|cristal) contre du deutérium pour tes priorités$/);
    assert.match(m.why, /^Le deutérium retient tes priorités : il en manque 5,02 M, soit /);
    assert.ok(!charge({ stock: { d: 6e6 } }).dailyMissions().some(x => /^merchant:/.test(x.id)), 'sans goulot, pas de carte');
  });
};
