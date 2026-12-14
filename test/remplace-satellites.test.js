/* ENH-352 : choix de Wilfried, remplacer des satellites refusés n'est plus la
   priorité tant que l'énergie tient avec eux. Le plan ne pose plus la
   centrale ; une carte Conseil la propose le soir, avant le coucher (un raid
   les emporterait), ou quand la planète a des ressources en trop et paie le
   niveau suivant. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  // coucher à 23 h dans le décor : 22 h 30 est le soir, 14 h ne l'est pas
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const APREM = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const WANT = ['S', 'simulateDay', 'production', 'remplacementSats', 'satsReglages', 'satsRemplaceCartes', 'dailyMissions'];
  /* Le cas de M 79 8 : 88 satellites, l'énergie tient avec eux ; sans eux il
     manquerait 1 200. */
  const charge = (opts = {}) => {
    const at = opts.at || SOIR, s = fixtureState();
    s.planets.forEach(p => { p.stock.at = at; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = opts.sats == null ? 88 : opts.sats;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6,
      terra: 5, lab: 1, smetal: 14, scrystal: 14, sdeut: 14 });
    p.cases = { pris: 150, max: 220 }; p.stock = Object.assign({ m: 5e6, c: 5e6, d: 2e6 }, opts.stock, { at });
    if (opts.modifier) opts.modifier(s);
    const g = loadApp(s, at, WANT, undefined, undefined, undefined, opts.rules);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = sans().eCons - 1200 - sans().eProd;
    return g;
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.satellites = Object.assign({}, r.satellites, over);
    return r;
  };
  const bilan = g => { const pr = g.production(g.S.planets[1]); return pr.eProd - pr.eCons; };
  const batis = g => g.simulateDay().sessions[0].acts.filter(a => a.kind === 'b' && a.p === 1);
  const remplace = g => g.satsRemplaceCartes(g.S.planets[1].stock.at);

  t('ENH-352 : énergie positive avec les satellites, le plan ne pose plus la centrale de remplacement', () => {
    const g = charge();
    assert.ok(bilan(g) > 0, 'le décor tient avec les satellites : ' + bilan(g));
    assert.ok(g.remplacementSats(g.S.planets[1]), 'sans eux, il manquerait de l\'énergie');
    const b = batis(g);
    assert.ok(!b.some(a => /^Remplace les/.test(a.why || '')), b.map(a => a.what + ' : ' + a.why).join(' | '));
  });

  t('ENH-352 : énergie négative même avec les satellites, la centrale reste dans le plan', () => {
    const g = charge({ sats: 10 });
    assert.ok(bilan(g) < 0, 'le décor manque d\'énergie : ' + bilan(g));
    assert.ok(batis(g).some(a => /^Remplace les 10 satellites/.test(a.why || '')), batis(g).map(a => a.what).join(', '));
    assert.deepEqual(remplace(g), [], 'pas de carte en double : le plan la pose déjà');
  });

  t('ENH-352 : le soir avant le coucher, une carte Conseil propose le remplacement', () => {
    const c = remplace(charge());
    assert.equal(c.length, 1, JSON.stringify(c));
    assert.equal(c[0].id, 'sats-remplace:' + charge().S.planets[1].id);
    assert.equal(c[0].sev, 'info');
    assert.match(c[0].what, /^Remplacer les 88 satellites solaires : Centrale électrique de fusion 14/);
    assert.match(c[0].why, /^La nuit approche : un raid emporterait les 88 satellites/);
    assert.match(c[0].why, /Ton énergie tient avec eux/);
    assert.ok(charge().dailyMissions().some(m => m.id === c[0].id), 'la carte entre dans les missions du jour');
  });

  t('ENH-352 : l\'après-midi, sans ressources en trop, pas de carte', () => {
    assert.deepEqual(remplace(charge({ at: APREM })), []);
  });

  t('ENH-352 : l\'après-midi, une ressource au plafond qui paie le niveau suivant fait sortir la carte', () => {
    const g = charge({ at: APREM });
    const cap = g.production(g.S.planets[1]).cap;
    const h = charge({ at: APREM, stock: { m: cap[0], c: 5e6, d: 2e6 } });
    const c = remplace(h);
    assert.equal(c.length, 1, JSON.stringify(c));
    assert.match(c[0].why, /^Tu as du métal en trop ici/);
    // au plafond mais trop pauvre en deut pour payer : rien
    assert.deepEqual(remplace(charge({ at: APREM, stock: { m: cap[0], c: 5e6, d: 0 } })), []);
  });

  t('ENH-352 : la fenêtre du soir se règle dans rules.json', () => {
    assert.equal(charge().satsReglages().soirH, 3);
    const t20 = new Date(2026, 10, 8, 19, 30, 0).getTime();
    assert.deepEqual(remplace(charge({ at: t20 })), [], '19 h 30 : hors des 3 h');
    assert.equal(remplace(charge({ at: t20, rules: regles({ soirH: 4 }) })).length, 1, '19 h 30 : dans les 4 h');
    assert.equal(charge({ rules: regles({ soirH: 'x' }) }).satsReglages().soirH, 3);
  });

  /* ISS-583 : signalé par Wilfried, la carte tombait le soir sur une planète
     qui ne paie pas la centrale (« Payable dans 17h35 ») : un conseil qu'on ne
     peut pas suivre. Le soir ne suffit plus, le niveau suivant doit se payer. */
  t('ISS-583 : le soir, la centrale pas payable ici, pas de carte', () => {
    assert.deepEqual(remplace(charge({ stock: { m: 1e6, c: 5e6, d: 2e6 } })).map(c => c.what), []);
  });

  /* Et payable avec le stock gardé pour la cible de la planète ne compte pas :
     la livraison d'une cible ne doit pas partir dans la centrale. */
  t('ISS-583 : le stock gardé pour la cible de la planète ne paie pas la centrale', () => {
    const cible = s => { s.prio = [{ kind: 'b', pid: s.planets[1].id, k: 'terra', lvl: 6 }]; };
    assert.deepEqual(remplace(charge({ modifier: cible })).map(c => c.what), []);
    // témoin : une cible ailleurs ne retient rien ici
    const ailleurs = s => { s.prio = [{ kind: 'b', pid: s.planets[0].id, k: 'terra', lvl: 6 }]; };
    assert.equal(remplace(charge({ modifier: ailleurs })).length, 1);
  });

  t('ENH-352 : satellites autorisés, pas de carte de remplacement', () => {
    assert.deepEqual(remplace(charge({ modifier: s => { s.settings.sats = true; } })), []);
  });
};
