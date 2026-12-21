/* ISS-672 : un boosteur d'énergie de la boutique s'éteint en quelques jours.
   Ses foreuses se remboursent avant sa fin, une mine n'y prend qu'une centrale
   de retard, et une carte dit de baisser les foreuses quand il s'arrête. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, runPage }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime(), J = 86400e3;
  const lis = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const { boosteurEnergie, ogEmpire } = new Function(lis('ids.js') + '\nreturn { boosteurEnergie, ogEmpire };')();
  /* La forme exacte de `equipment_html`, relevée sur une page Empire de s284-fr. */
  const objet = (nom, effet, reste) => `<li>\n<div class="r_common">\n<div style="background: url(/x.png)"\n class="item_img ui-draggable tooltipHTML"\n title="${nom}|&lt;span class=&quot;restTime&quot; style=&quot;display:block;&quot;&gt;Temps restant : 21h 33m 4s&lt;/span&gt;&lt;br /&gt;\n&amp;#43;${effet}&lt;br /&gt;\nDurée\xa0: 1s"\n>\n<div class="item_img_box">\n<span class="hidden" data-total-duration="604800">${reste}</span>\n</div></div></div></li>`;
  const DEUT = objet('Booster de deutérium en platine', '40% de production par synthétiseur de deutérium sur une planète', 9884);
  const ENERGIE = objet('Boosteurs d`énergie en bronze', '20\xa0% de production d&amp;#96;énergie en plus sur une planète', 77584);

  t('ISS-672 : le boosteur d\'énergie se lit parmi les objets, avec son reste à courir', () => {
    assert.deepEqual(boosteurEnergie(`<ul>${ENERGIE}</ul>`), { pct: 20, reste: 77584, duree: 604800 });
    assert.deepEqual(boosteurEnergie(`<ul>${DEUT}${ENERGIE}</ul>`), { pct: 20, reste: 77584, duree: 604800 });
    assert.deepEqual(boosteurEnergie(`<ul>${ENERGIE}${DEUT}</ul>`), { pct: 20, reste: 77584, duree: 604800 });
    assert.equal(boosteurEnergie(DEUT), null, 'un boosteur de deutérium ne fait pas d\'énergie');
    assert.equal(boosteurEnergie('Aucun objet équipé.'), null);
    assert.equal(boosteurEnergie(undefined), null);
    const sansSecondes = ENERGIE.replace(/<span class="hidden"[\s\S]*?<\/span>/, '');
    assert.equal(boosteurEnergie(sansSecondes).reste, 21 * 3600 + 33 * 60 + 4, 'à défaut, le texte de l\'infobulle');
    assert.equal(boosteurEnergie(sansSecondes.replace(/Temps restant[^&]*/, '')), null, 'sans fin lisible, rien');
  });

  const fond = () => {
    const noop = () => {}, ev = { addListener: noop };
    const chrome = { runtime: { onMessage: ev, onInstalled: ev, onStartup: ev, getManifest: () => ({ version: '0' }) },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}) }, onChanged: ev },
      alarms: { create: noop, clear: noop, onAlarm: ev }, action: { setBadgeText: noop, setBadgeBackgroundColor: noop, onClicked: ev },
      notifications: { create: noop, clear: noop, getAll: noop, onClicked: ev, onButtonClicked: ev },
      tabs: { onUpdated: ev, onActivated: ev, onRemoved: ev, query: noop, update: noop, create: noop },
      sidePanel: { setOptions: noop, setPanelBehavior: () => ({ catch: noop }) }, scripting: { executeScript: noop }, windows: { update: noop } };
    return new Function('chrome', 'importScripts', 'fetch', lis('ids.js') + '\n' + lis('background.js') + '\nreturn { fondEmpire };')(chrome, noop, async () => ({ ok: false })).fondEmpire;
  };
  const empire = html => ogEmpire(`createImperiumHtml("#a", "#b", ${JSON.stringify({ planets: [{ id: 101, type: 1, energyTooltip: '<span>1.000</span> / 3.000', equipment_html: html }], groups: {} })}, 0 );`);

  t('ISS-672 : la page Empire garde la fin du boosteur, et l\'efface quand il n\'y en a plus', () => {
    const fondEmpire = fond(), game = { planets: {} }, b = () => game.planets['101'].boostE;
    fondEmpire(game, { at: SOIR, empire: empire(DEUT + ENERGIE) });
    const fin = SOIR + 77584e3;
    assert.deepEqual(b(), { pct: 20, fin, debut: fin - 7 * J, at: SOIR });
    fondEmpire(game, { at: SOIR + 36e5, empire: empire(ENERGIE) });
    assert.equal(b().fin, fin, 'page restée ouverte : la fin ne recule pas');
    fondEmpire(game, { at: SOIR + 36e5, empire: empire(ENERGIE.replace('77584', String(77584 + 604800))) });
    assert.equal(b().fin, SOIR + 36e5 + 77584e3 + 7 * J, 'un prolongement compte');
    fondEmpire(game, { at: SOIR + 72e5, empire: empire('Aucun objet équipé.') });
    assert.deepEqual(b(), { pct: 0, fin: 0, debut: 0, at: SOIR + 72e5 });
  });

  t('ISS-672 : la Vue d\'ensemble lit la barre d\'objets, une autre page non', () => {
    const lu = component => runPage({ search: '?page=ingame&component=' + component, buffBar: ENERGIE })
      .envois().find(m => m.type === 'snapshot').data.boostE;
    assert.deepEqual(lu('overview'), { pct: 20, reste: 77584, duree: 604800 });
    assert.equal(lu('supplies'), null);
  });

  const WANT = ['S', 'rankUpgrades', 'production', 'simulateDay', 'remplacementSats', 'applyGame', 'commandeUrl', 'mineSurBoost', 'foreusesFin', 'finBoosteurCartes', 'constats'];
  const charge = (now, modifier) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach(p => { p.stock.at = now; });
    s.settings.cls = 'collector'; s.settings.eco = 8; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    s.tech.combustion = 6; s.tech.armour = 4; s.tech.laser = 4;
    const p = s.planets[1]; p.gid = '101'; p.tmax = 20; p.sats = 0; p.crawlers = 0;
    Object.assign(p.b, { metal: 34, crystal: 32, deut: 30, solar: 30, fusion: 13, robot: 10, nanite: 1, shipyard: 6 });
    p.stock = { m: 9e7, c: 9e7, d: 9e7, at: now };
    if (modifier) modifier(s);
    return loadApp(s, now, WANT);
  };
  /* Ce que le jeu montre : `net` d'énergie libre sans boosteur, plus le boosteur. */
  const relu = (g, net, boostE, energyAt) => {
    const p = g.S.planets[1];
    const boost = boostE && boostE.pct ? Math.floor((Math.floor(20 * 30 * Math.pow(1.1, 30)) + Math.floor(30 * 13 * Math.pow(1.05 + .12, 13))) * boostE.pct / 100) : 0;
    g.applyGame({ meta: { host: 's1-fr.ogame.gameforge.com' }, timers: [], moves: [],
      planets: { 101: { name: p.name, coords: p.coords, b: { metal: 34 }, energy: net + boost, energyAt, boostE } } });
    return { g, p: g.S.planets.find(x => x.gid === '101'), boost };
  };
  const actif = { pct: 60, fin: SOIR + 6 * J, debut: SOIR - J, at: SOIR };
  const cartes = g => { const i = g.S.planets.findIndex(x => x.gid === '101');
    return g.simulateDay().sessions.flatMap(x => x.acts).filter(a => a.p === i && a.ships && a.ships.crawl); };

  const foreuses = x => x.g.rankUpgrades(x.p).find(u => u.key === 'crawl');
  const finDans = h => ({ pct: 60, fin: SOIR + h * 36e5, debut: SOIR - J, at: SOIR });
  const rang = x => x.g.S.planets.indexOf(x.p);

  t('ISS-672 : pendant le boosteur, des foreuses sur son énergie, qui se remboursent avant sa fin', () => {
    const x = relu(charge(SOIR), 100, actif, SOIR), pr = x.g.production(x.p);
    assert.ok(x.boost > 5000, 'préalable : un gros boosteur, ' + x.boost);
    assert.equal(pr.eBal, 100 + x.boost, "l'énergie affichée reste celle du jeu");
    const f = foreuses(x);
    assert.ok(f && f.boost === actif.fin, 'des foreuses sur le boosteur');
    assert.equal(f.n, Math.floor(f.eLibre / 50));
    assert.ok(f.eLibre < 100 + x.boost, 'la réserve des prochaines mines reste');
    assert.ok(f.payback < 6 * 24 * .8, 'remboursées avant la fin : ' + f.payback);
    const c = cartes(x.g)[0];
    assert.ok(c, 'une carte');
    assert.match(c.why, /boosteur d'énergie s'arrête .*se remboursent avant/, c.why);
    assert.match(x.g.commandeUrl(c), /openTech=217&cpnombre=\d+&cpgarde=\d+&cpe=50/);
    assert.ok(!foreuses(relu(charge(SOIR), 100, undefined, SOIR)), "sans boosteur, l'énergie n'en porte aucune");
  });

  t('ISS-672 : trop près de la fin, plus de foreuses ; seules restent celles que la planète porte', () => {
    const f0 = foreuses(relu(charge(SOIR), 100, actif, SOIR)), p = f0.payback + f0.time / 3600;
    assert.ok(foreuses(relu(charge(SOIR), 100, finDans(p / .8 + 2), SOIR)), 'juste assez de temps');
    assert.ok(!foreuses(relu(charge(SOIR), 100, finDans(p / .8 - 2), SOIR)), 'plus assez');
    const a = relu(charge(SOIR), 5000, undefined, SOIR), b = relu(charge(SOIR), 5000, finDans(5), SOIR);
    const fa = foreuses(a), fb = foreuses(b);
    assert.ok(fa && fb && !fb.boost, 'des foreuses permanentes');
    assert.equal(fb.n, fa.n, 'le même nombre sans compter le boosteur');
    assert.equal(fb.garde, fa.garde + b.boost, 'et la page garde son énergie');
  });

  t('ISS-672 : les foreuses du boosteur ne réclament pas de centrale', () => {
    const x = relu(charge(SOIR), 100, actif, SOIR), avant = x.g.rankUpgrades(x.p).filter(u => u.key !== 'crawl');
    x.p.crawlers += foreuses(x).n;
    assert.deepEqual(x.g.rankUpgrades(x.p).filter(u => u.key !== 'crawl').map(u => [u.key, u.lvl, u.extraSolar]),
      avant.map(u => [u.key, u.lvl, u.extraSolar]));
  });

  /* Des mines bon marché : la centrale se paie en quelques heures. */
  const petites = s => { Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 16, solar: 22, fusion: 0 }); };
  const reluPetites = (boostE, over) => {
    const g = charge(SOIR, s => { petites(s); if (over) over(s); }), p = g.S.planets[1];
    const net = 20, boost = boostE ? Math.floor(Math.floor(20 * 22 * Math.pow(1.1, 22)) * boostE.pct / 100) : 0;
    g.applyGame({ meta: { host: 's1-fr.ogame.gameforge.com' }, timers: [], moves: [],
      planets: { 101: { name: p.name, coords: p.coords, b: { metal: 20 }, energy: net + boost, energyAt: SOIR, boostE } } });
    return { g, p: g.S.planets.find(x => x.gid === '101') };
  };
  t('ISS-672 : le boosteur porte une mine, une seule centrale de retard', () => {
    const x = reluPetites(actif), u = x.g.rankUpgrades(x.p).find(u => u.key === 'metal');
    assert.equal(u.extraSolar, 1, 'préalable : sans boosteur, la centrale passe d\'abord');
    assert.deepEqual(x.g.mineSurBoost(x.p, u), { solar: 23, fin: actif.fin });
    assert.equal(x.g.mineSurBoost(x.p, Object.assign({}, u, { extraSolar: 2 })), null, 'deux centrales de retard : non');
    const court = reluPetites(finDans(1));
    assert.equal(court.g.mineSurBoost(court.p, u), null, 'pas le temps de la payer avant la fin');
    const rien = reluPetites(undefined);
    assert.equal(rien.g.mineSurBoost(rien.p, u), null);
    const bat = y => y.g.simulateDay().sessions.flatMap(z => z.acts).find(a => a.kind === 'b' && a.p === rang(y) && /^(Mine|Synth|Centrale)/.test(a.what));
    assert.match(bat(x).why, /boosteur d'énergie porte cette mine.*Centrale électrique solaire 23, avant sa fin/, bat(x).what + ' : ' + bat(x).why);
    assert.match(bat(rien).what, /^Centrale électrique solaire/, 'sans boosteur, la centrale');
  });

  t('ISS-672 : à la fin du boosteur, une carte dit à combien baisser les foreuses', () => {
    const lire = (now, fin) => {
      const g = charge(now, s => { s.planets[1].crawlers = 20; });
      const x = relu(g, 100, Object.assign({}, actif, { fin }), SOIR);
      x.p.crawlers = 120; // cent foreuses construites sur le boosteur
      return x;
    };
    const carte = x => x.g.finBoosteurCartes(x.now)[0];
    const loin = Object.assign(lire(SOIR, SOIR + 3 * J), { now: SOIR });
    assert.equal(loin.p.foreusesAvant, 20, 'celles d\'avant sont notées');
    assert.equal(carte(loin), undefined, 'trois jours avant : rien');
    const f = loin.g.foreusesFin(loin.p);
    assert.equal(f.manque, 4900, '100 de libre, 5 000 de plus à fournir');
    assert.equal(f.pct, 10, '1 100 / 6 000 : 10 %, le pas du jeu en dessous');
    const pres = Object.assign(lire(SOIR, SOIR + 6 * 36e5), { now: SOIR });
    assert.match(carte(pres).what, /Baisser les foreuses à 10 %/);
    assert.match(carte(pres).url, /component=resourcesettings&cp=101/);
    const T = SOIR + 6 * J, fini = Object.assign(lire(T, SOIR + 5 * J), { now: T });
    assert.match(carte(fini).why, /est fini : il manque/);
    const secours = x => x.g.simulateDay().sessions.flatMap(z => z.acts.concat(z.waits || []))
      .some(a => a.p === rang(x) && /^Centrale électrique solaire/.test(a.what) && !/Énergie pour/.test(a.why || ''));
    assert.ok(!secours(fini), 'pas de centrale de secours pour des foreuses');
    const sansNote = Object.assign(lire(T, SOIR + 5 * J), { now: T });
    delete sansNote.p.foreusesAvant;
    assert.ok(secours(sansNote), 'préalable : un vrai manque, lui, la demande');
    const alerte = x => x.g.constats().some(c => c.regle === 'RES_ENERGY_NEGATIVE' && c.pid === x.p.id);
    assert.ok(alerte(sansNote), 'préalable : un vrai manque alerte');
    assert.ok(!alerte(fini), 'des foreuses à baisser, non');
    // Réglage baissé, page relue : l'énergie tient, la carte s'en va.
    const p = fini.p;
    fini.g.applyGame({ meta: { host: 's1-fr.ogame.gameforge.com' }, timers: [], moves: [],
      planets: { 101: { name: p.name, coords: p.coords, crawlers: 120, energy: 500, energyAt: T, boostE: { pct: 0, fin: 0, debut: 0, at: T } } } });
    assert.equal(carte(fini), undefined);
    assert.equal(p.foreusesAvant, undefined);
  });

  t('ISS-672 : boosteur fini, son énergie disparaît sans nouvelle lecture', () => {
    const { g, p } = relu(charge(SOIR + 6 * J + 1000), 100, actif, SOIR);
    assert.equal(g.production(p).eBal, 100, 'ni comptée, ni restée dans l\'écart calé');
  });

  t('ISS-672 : des objets relus il y a trop longtemps ne permettent plus de foreuse', () => {
    const vieux = { pct: 0, fin: 0, debut: 0, at: SOIR - 3 * 36e5 };
    const { g, p } = relu(charge(SOIR), 60000, vieux, SOIR);
    assert.ok(!g.rankUpgrades(p).some(u => u.key === 'crawl'));
    const frais = relu(charge(SOIR), 60000, Object.assign({}, vieux, { at: SOIR - 36e5 }), SOIR);
    assert.ok(frais.g.rankUpgrades(frais.p).some(u => u.key === 'crawl'));
  });

  t('ISS-672 : la centrale qui remplace les satellites ne compte pas sur le boosteur', () => {
    const sats = s => { s.planets[1].sats = 60; };
    const a = relu(charge(SOIR, sats), 100, undefined, SOIR), b = relu(charge(SOIR, sats), 100, undefined, SOIR);
    b.p.boostE = actif;
    assert.ok(a.g.remplacementSats(a.p), 'préalable : il en faut une');
    assert.deepEqual(b.g.remplacementSats(b.p), a.g.remplacementSats(a.p));
  });
};
