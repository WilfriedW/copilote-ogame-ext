/* ENH-432 : les lunes relues par la vue Empire (étape 3 du relevé fiable).
   Le jeu ouvre cette vue par `page=standalone&component=empire&planetType=1`
   et passe à `createImperiumHtml` une entrée de type 3 par lune. Les valeurs
   ci-dessous viennent de la page enregistrée par Wilfried le 2026-12-09
   (s284-fr), réduite. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR }) => {
  const lune = {
    production: { hourly: { 0: 0, 1: 0, 2: 0 } }, name: 'Lune', type: 3, id: 33671991, planetID: 33657643,
    coordinates: '[1:88:4]', energyTooltip: "<span class='overmark'>0</span> / 0", energy: "<span class='overmark'>0</span>",
    metal: 81200, crystal: 284560, deuterium: 85551,
    14: 7, 21: 6, 41: 5, 42: 3, 43: 0, 22: 0, 202: 4, 203: 0, 407: 1, 124: 14, 108: 13
  };
  const script = planetes => `$(document).ready(function() {\n  createImperiumHtml("#mainWrapper", "#loading", ${JSON.stringify({ planets: planetes })}, 1 );\n});`;
  const worker = () => {
    const noop = () => {};
    const ev = { addListener: noop };
    const chrome = { runtime: { onMessage: ev, onInstalled: ev, onStartup: ev, getManifest: () => ({ version: '0' }) },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}) }, onChanged: ev },
      alarms: { create: noop, clear: noop, onAlarm: ev }, action: { setBadgeText: noop, setBadgeBackgroundColor: noop, onClicked: ev },
      notifications: { create: noop, clear: noop, getAll: noop, onClicked: ev, onButtonClicked: ev },
      tabs: { onUpdated: ev, onActivated: ev, onRemoved: ev, query: noop, update: noop, create: noop },
      sidePanel: { setOptions: noop, setPanelBehavior: () => ({ catch: noop }) }, scripting: { executeScript: noop }, windows: { update: noop } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\n'
      + fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8') + '\nreturn { fondEmpire, ogEmpire, pageLue, pageDe };';
    return new Function('chrome', 'importScripts', 'fetch', src)(chrome, noop, async () => ({ ok: false }));
  };

  t('ENH-432 : la vue Empire des lunes range installations, stock et flotte de chaque lune', () => {
    const { fondEmpire, ogEmpire } = worker();
    const game = { planets: { 33657643: { b: { robot: 12 } } }, moons: { 33671991: { b: { lunarBase: 4 }, name: 'Lune', bAt: 1 } }, tech: { astro: 9 } };
    fondEmpire(game, { at: 700, empire: ogEmpire(script([lune])) });
    const m = game.moons['33671991'];
    assert.equal(m.b.lunarBase, 5, 'le niveau lu remplace l\'ancien');
    assert.equal(m.b.phalanx, 3);
    assert.equal(m.b.robot, 7);
    assert.equal(m.b.shipyard, 6);
    assert.equal(m.b.jumpGate, 0);
    assert.equal(m.bAt, 700);
    assert.equal(m.name, 'Lune', 'le reste est gardé');
    assert.deepEqual(m.stock, { m: 81200, c: 284560, d: 85551, at: 700 });
    assert.deepEqual(m.ships, { sc: 4, lc: 0 });
    assert.equal(m.shipsAt, 700);
    assert.equal(game.planets['33671991'], undefined, 'une lune n\'est pas une planète');
    assert.equal(game.planets['33657643'].b.robot, 12, 'sa planète n\'est pas touchée');
    assert.equal(game.tech.astro, 9, 'les recherches se lisent sur la vue des planètes');
  });

  t('ENH-432 : la vue des lunes se note à part, et seulement si elle a rendu des lunes', () => {
    const { ogEmpire, pageLue, pageDe } = worker();
    const lunes = ogEmpire(script([lune]));
    assert.equal(pageDe({ page: 'empire', empire: lunes }), 'empirelunes');
    assert.equal(pageDe({ page: 'empire', empire: ogEmpire(script([{ ...lune, type: 1 }])) }), 'empire');
    assert.equal(pageDe({ page: 'empire', empire: null }), 'empire');
    assert.equal(pageDe({ page: 'supplies' }), 'supplies');
    assert.equal(pageLue({ planetId: '1', page: 'empirelunes', empire: lunes }), true);
    assert.equal(pageLue({ planetId: '1', page: 'empirelunes', empire: null }), false);
    const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.match(bg, /page: pageDe\(s\)/, 'le merge range la page sous ce nom');
  });

  const charge = (mod, h) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); p.def = 0; });
    if (mod) mod(s);
    if (h) s.__minuteries = h;
    const g = loadApp(s, SOIR, ['S', 'releveEtapes', 'RELEVE_NUIT', 'faitLeReleve', 'applyGame', 'releveARelire'], null, true);
    g.scans = () => g.sent().filter(m => m.type === 'scan');
    return g;
  };

  t('ENH-432 : le relevé passe par la vue des lunes juste après la page Empire, s\'il y a une lune', () => {
    const g = charge(s => { s.planets[1].lune = { gid: '201', nom: 'Lune', b: {}, bLu: 0 }; });
    const e = g.releveEtapes();
    assert.deepEqual(e.slice(0, 2).map(x => x.page), ['empire', 'empirelunes']);
    assert.equal(e[1].global, true);
    assert.match(e[1].url, /page=standalone&component=empire&cp=101&planetType=1$/);
    assert.equal(e.filter(x => x.page === 'empirelunes').length, 1);
    assert.ok(!(e[1].secours || []).length, 'pas d\'ancien parcours pour les lunes');
    const sans = charge().releveEtapes();
    assert.equal(sans.filter(x => x.page === 'empirelunes').length, 0, 'sans lune, pas d\'arrêt');
  });

  ta('ENH-432 : la vue des lunes compte lue même notée sous l\'identifiant d\'une lune', async () => {
    /* Sur la page enregistrée par Wilfried, la vue des lunes se nomme par la
       lune (33671991), pas par la planète de l'adresse : une page globale se
       juge sur sa lecture, d'où qu'elle soit. */
    const liste = [];
    const h = { set: (fn, ms) => { liste.push({ fn, ms, on: true }); return liste.length; },
      clear: id => { if (liste[id - 1]) liste[id - 1].on = false; } };
    const attend = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
    const g = charge(s => { s.planets[1].lune = { gid: '201', nom: 'Lune', b: {}, bLu: 0 }; }, h);
    const fin = g.faitLeReleve(['empire', 'empirelunes']);
    const lu = lus => g.applyGame({ planets: {}, timers: [], moves: [], lus });
    lu({ '101|empire': SOIR }); await attend();
    assert.match(g.scans()[1].url, /planetType=1/);
    lu({ '101|empire': SOIR, '201|empirelunes': SOIR }); await attend();
    lu({ '101|empire': SOIR, '201|empirelunes': SOIR, '101|overview': SOIR }); await attend();
    const r = await Promise.race([fin.then(() => 'fini'), attend().then(() => 'bloqué')]);
    assert.equal(r, 'fini');
    assert.deepEqual(g.S.releveBilan.manque, [], 'rien ne manque');
  });
};
