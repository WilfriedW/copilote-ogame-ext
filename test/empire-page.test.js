/* ENH-412 : la page Empire du jeu, ouverte par le joueur, relève toutes les
   planètes d'un coup. Le jeu passe à `createImperiumHtml` un objet que la
   page enregistrée par Wilfried le 2026-12-08 (s284-fr) a montré ; l'objet
   ci-dessous en garde la forme, réduit, avec des valeurs inventées.
   Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, runPage }) => {
  const planete = (id, o) => Object.assign({
    production: { hourly: { 0: 100, 1: 50, 2: 20 } }, name: 'P ' + id, type: 1, id,
    coordinates: '[1:1:1]', energyTooltip: "<span class='undermark'>12.743</span> / 15.041",
    energy: "<span class='undermark'>+2.298</span>",
    metal: 817087, metal_html: "<span class=''>817.087</span>", crystal: 4533728, deuterium: 409681,
    1: 27, '1_html': "<a onclick='doUpgrade(1, 1, 1, 0, 0)'>27</a>", 14: 11, 21: 11, 22: 13,
    202: 1015, 203: 789, 212: 3, 217: 23, 401: 1924, 402: 748, 502: 20,
    11101: 45, 12101: 0, 108: 13, 124: 14
  }, o);
  const script = planetes => `var empireUrl = "x";\n$(document).ready(function() {\n  createImperiumHtml("#mainWrapper", "#loading", ${JSON.stringify({ planets: planetes, translations: { a: '{ "}' }, groups: {} })}, 0 );\n  initEmpire();\n});`;
  const ids = () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\nreturn { ogEmpire, OG_BUILD };';
    return new Function(src)();
  };

  t('ENH-412 : ogEmpire lit stock, niveaux et énergie de chaque planète', () => {
    const { ogEmpire } = ids();
    const e = ogEmpire('function createImperiumHtml(a, b, c){ return 1; }\n' + script([planete(33659673), planete(33671522, { metal: 5 })]));
    assert.equal(e.planets.length, 2);
    const [p] = e.planets;
    assert.equal(p.id, '33659673');
    assert.deepEqual(p.stock, { m: 817087, c: 4533728, d: 409681 });
    assert.equal(p.energy, 2298, 'produite moins consommée');
    assert.equal(p.levels[1], 27);
    assert.equal(p.levels[203], 789);
    assert.equal(p.levels[11101], 45);
    assert.equal(p.levels['1_html'], undefined, 'le HTML qui accompagne les valeurs reste dehors');
    assert.equal(e.planets[1].stock.m, 5);
  });

  t('ENH-412 : ogEmpire ne lit rien hors de l\'appel du jeu', () => {
    const { ogEmpire } = ids();
    assert.equal(ogEmpire(''), null);
    assert.equal(ogEmpire('function createImperiumHtml(a,b,c){ x }'), null);
    assert.equal(ogEmpire('createImperiumHtml("#a", "#b", {"planets":[{"id":1'), null, 'objet tronqué');
  });

  t('ENH-412 : la page Empire publie son relevé, les autres pages non', () => {
    const r = runPage({ search: '?page=standalone&component=empire', scripts: ['var a = 1;', script([planete(33659673)])] });
    const snap = r.envois().find(m => m.type === 'snapshot').data;
    assert.equal(snap.empire.planets.length, 1);
    assert.equal(snap.empire.planets[0].stock.c, 4533728);
    const autre = runPage({ search: '?page=ingame&component=research', scripts: [script([planete(1)])] });
    assert.equal(autre.envois().find(m => m.type === 'snapshot').data.empire, null);
  });

  t('ENH-412 : le service worker range la page Empire comme un relevé de chaque planète', () => {
    const noop = () => {};
    const ev = { addListener: noop };
    const chrome = { runtime: { onMessage: ev, onInstalled: ev, onStartup: ev, getManifest: () => ({ version: '0' }) },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}) }, onChanged: ev },
      alarms: { create: noop, clear: noop, onAlarm: ev }, action: { setBadgeText: noop, setBadgeBackgroundColor: noop, onClicked: ev },
      notifications: { create: noop, clear: noop, getAll: noop, onClicked: ev, onButtonClicked: ev },
      tabs: { onUpdated: ev, onActivated: ev, onRemoved: ev, query: noop, update: noop, create: noop },
      sidePanel: { setOptions: noop, setPanelBehavior: () => ({ catch: noop }) }, scripting: { executeScript: noop }, windows: { update: noop } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\n'
      + fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8') + '\nreturn { fondEmpire, ogEmpire };';
    const { fondEmpire, ogEmpire } = new Function('chrome', 'importScripts', 'fetch', src)(chrome, noop, async () => ({ ok: false }));
    const game = { planets: { 33659673: { b: { robot: 9 }, name: 'M 79 8', lf: { 11102: { lvl: 40, cost: [1, 2, 3] } }, stock: { m: 1, c: 1, d: 1, at: 1 } } }, tech: { energy: 12 } };
    const lune = planete(99, { type: 3 });
    fondEmpire(game, { at: 500, empire: ogEmpire(script([planete(33659673, { 11102: 44 }), lune])) });
    const p = game.planets['33659673'];
    assert.deepEqual(p.stock, { m: 817087, c: 4533728, d: 409681, at: 500 }, 'stock daté du chargement de la page');
    assert.equal(p.b.metal, 27);
    assert.equal(p.b.robot, 11, 'le niveau lu remplace l\'ancien');
    assert.equal(p.b.smetal, 13);
    assert.equal(p.name, 'M 79 8', 'le reste est gardé');
    assert.deepEqual(p.ships, { sc: 1015, lc: 789 });
    assert.equal(p.shipsAt, 500);
    assert.equal(p.sats, 3);
    assert.equal(p.crawlers, 23);
    assert.equal(p.def, 1924 + 748, 'missiles hors défense');
    assert.deepEqual(p.defs, { rl: 1924, ll: 748 });
    assert.equal(p.energy, 2298);
    assert.deepEqual(p.lf[11102], { lvl: 44, cost: [1, 2, 3] }, 'le niveau, sans perdre le prix déjà lu');
    assert.equal(p.lf[11101].lvl, 45);
    assert.equal(p.lf[12101], undefined, 'une case à zéro d\'une autre espèce n\'est pas créée');
    assert.equal(game.tech.computer, 13);
    assert.equal(game.tech.astro, 14);
    assert.equal(game.tech.energy, 12, 'une recherche absente de la page est gardée');
    assert.equal(game.planets['99'], undefined, 'une lune n\'est pas une planète');
    const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.match(bg, /fondLune\(game, s\);\n  fondEmpire\(game, s\);/, 'le merge l\'appelle');
  });
};
