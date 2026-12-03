/* ENH-356 : des satellites posés le temps que la centrale se construise, puis
   revendus au ferrailleur. Le cas de Wilfried (2026-12-03) : une planète à
   −1 561 d'énergie, 40 d'énergie par satellite, des mines bridées et une
   centrale qui attend ses ressources. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const W = ['S', 'conseilLignes', 'simulateDay', 'conseilUrl', 'conseilAFaire', 'energyOptions', 'production', 'goulotDeut', 'constats'];
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    const x = r.regles.find(y => y.id === 'RES_ENERGY_SATS_TEMP');
    if (x) Object.assign(x.parametres, over);
    return r;
  };
  /** La mère : de grosses mines, 100 °C, l'énergie à −1 561 ; peu de stock. */
  const charge = (opts = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.host = 's1-fr.ogame.gameforge.com'; s.planets[0].gid = '101';
    const p = s.planets[0];
    p.tmax = 100;
    Object.assign(p.b, { metal: 25, crystal: 22, deut: 22, solar: 24, fusion: 0, shipyard: 8, robot: 10, nanite: 1, smetal: 14, scrystal: 14, sdeut: 14 });
    p.stock = Object.assign({ m: 200000, c: 200000, d: 60000 }, opts.stock, { at: SOIR });
    if (opts.mod) opts.mod(s);
    const g = loadApp(s, SOIR, W, undefined, undefined, undefined, opts.rules);
    const q = g.S.planets[0];
    q.eAdj = 0; q.eAdj = -1561 - g.production(q).eBal;
    return g;
  };
  const lignes = g => g.conseilLignes(g.simulateDay()).filter(l => l.pid === g.S.planets[0].id);
  const temp = g => lignes(g).find(l => l.regle === 'RES_ENERGY_SATS_TEMP');

  t('ENH-356 : énergie à −1 561, la carte chiffre les satellites temporaires', () => {
    const g = charge();
    const lot = g.energyOptions(g.S.planets[0]).find(o => o.kind === 'sats');
    assert.ok(lot && !lot.prete, 'préalable : satellites refusés par défaut');
    const l = temp(g);
    assert.ok(l, 'la carte sort : ' + JSON.stringify(lignes(g).map(x => x.regle)));
    const n = lot.n;
    assert.ok(n >= 30 && n <= 45, 'une quarantaine de satellites : ' + n);
    assert.equal(l.what, `${n} satellites temporaires sur Planète mère`);
    assert.equal(l.action, `${n} satellites solaires`);
    assert.deepEqual(l.cost, [0, 2000 * n, 500 * n], 'le prix du lot');
    const num = x => x.toLocaleString('fr-FR').replace(/\s/g, '[\\s\\u202f]');
    assert.match(l.why, new RegExp(`revendus au ferrailleur \\(35 %\\), ils rendent ${num(Math.floor(700 * n))} de cristal et ${num(Math.floor(175 * n))} de deutérium`), l.why);
    assert.match(l.why, new RegExp(`tu perds ${num(2000 * n - Math.floor(700 * n))} de cristal`), l.why);
    assert.match(l.why, /passent de \d+ % à 100 %, soit [\d\s ]+ de métal.* de plus par heure/, l.why);
    assert.match(l.why, /remboursés en \d+h/, l.why);
    assert.match(l.why, /sera prête au plus tôt dans/, l.why);
    assert.match(l.why, /mise à l'abri.*débris/, 'le risque est dit : ' + l.why);
    assert.equal(g.conseilUrl(l), `https://s1-fr.ogame.gameforge.com/game/index.php?page=ingame&component=shipyard&cp=101&openTech=212&cpnombre=${n}`);
    assert.ok(g.conseilAFaire(l), 'payable : la ligne compte');
  });

  t('ENH-356 : pas encore payable, la carte reste mais ne compte pas', () => {
    const g = charge({ stock: { c: 1000 } });
    const l = temp(g);
    assert.ok(l, 'la carte sort');
    assert.ok(!g.conseilAFaire(l), 'hors compte');
  });

  t('ENH-356 : la centrale prête avant le remboursement, pas de satellites', () => {
    /* Assez de ressources pour la centrale, et des nanites qui la bâtissent
       en quelques minutes. */
    const g = charge({ stock: { m: 50e6, c: 50e6, d: 50e6 }, mod: s => { s.planets[0].b.nanite = 7; } });
    assert.ok(g.production(g.S.planets[0]).factor < 1, 'préalable : l\'énergie manque');
    assert.equal(temp(g), undefined);
  });

  t('ENH-356 : satellites autorisés et solution de la carte d\'énergie, elle les dit seule', () => {
    const g = charge({ mod: s => { s.settings.sats = true; } });
    const e = lignes(g).find(l => l.regle === 'RES_ENERGY_NEGATIVE');
    assert.match(e.action, /satellites/, 'préalable : la carte d\'énergie nomme les satellites : ' + e.action);
    // avant le plan, qui les lance et servirait la carte
    assert.ok(!g.constats().some(c => c.regle === 'RES_ENERGY_SATS_TEMP'));
  });

  t('ENH-356 : le remboursement plafonné par la règle (remboursementMaxH)', () => {
    assert.ok(temp(charge({ rules: regles({ remboursementMaxH: 48 }) })), 'préalable');
    assert.equal(temp(charge({ rules: regles({ remboursementMaxH: 0.1 }) })), undefined);
  });

  t('ENH-356 : sous le goulot deut, le deutérium des satellites est comparé à la centrale', () => {
    const g = charge({ mod: s => { s.tech.irn = 5; s.prio = [{ kind: 't', k: 'irn', lvl: 6 }]; s.planets.forEach((p, i) => { p.stock.d = 100; if (i) Object.assign(p.stock, { m: 50e6, c: 50e6 }); }); } });
    assert.ok(g.goulotDeut(), 'préalable : le deutérium retient les priorités');
    const l = temp(g);
    assert.ok(l, 'la carte sort');
    assert.match(l.why, /Le deutérium retient tes priorités : ils en coûtent [\d\s ]+, dont [\d\s ]+ perdus à la revente, Centrale (solaire \d+ n'en demande pas|de fusion \d+ en demande [\d\s ]+ et brûle)/, l.why);
  });

  t('ENH-356 : sans goulot deut, pas de phrase sur le deutérium', () => {
    const g = charge();
    assert.ok(!g.goulotDeut(), 'préalable');
    assert.ok(!/retient tes priorités/.test(temp(g).why));
  });
};
