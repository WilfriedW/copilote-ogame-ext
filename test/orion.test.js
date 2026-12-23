/* ENH-697 : les missions Orion. Les fiches rejouent la page « Scanner d'AI »
   relevée sur s284-fr le 2026-12-22 : une Livraison précieuse PvE et une
   Rencontre de pirates PvP. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');
const { runPage } = require('./page');

/** Un nœud qui comprend les sélecteurs du scanner : `tag.classe:not(.x) > .y`. */
function n(sel, contenu = [], attrs = {}) {
  const [tag, ...cl] = sel.split('.');
  const e = { tag, cl, attrs, dataset: attrs.dataset || {}, kids: Array.isArray(contenu) ? contenu : [], parent: null,
    get textContent() { return Array.isArray(contenu) ? e.kids.map(k => k.textContent).join(' ') : contenu; },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    classList: { contains: c => cl.includes(c) } };
  e.kids.forEach(k => { k.parent = e; });
  const simple = (x, s) => { const m = /^([\w-]*)((?:\.[\w-]+)*)(?::not\(\.([\w-]+)\))?$/.exec(s);
    if (!m) throw new Error('sélecteur non prévu : ' + s);
    return (!m[1] || x.tag === m[1]) && m[2].split('.').filter(Boolean).every(c => x.cl.includes(c)) && !(m[3] && x.cl.includes(m[3])); };
  const colle = (x, parts) => { const p = [...parts], s = p.pop(); if (!simple(x, s)) return false; if (!p.length) return true;
    if (p[p.length - 1] === '>') { p.pop(); return !!x.parent && colle(x.parent, p); }
    for (let y = x.parent; y; y = y.parent) if (colle(y, p)) return true; return false; };
  const tous = x => x.kids.flatMap(k => [k, ...tous(k)]);
  e.querySelectorAll = s => tous(e).filter(x => colle(x, s.split(/\s+/)));
  e.querySelector = s => e.querySelectorAll(s)[0] || null;
  return e;
}
const fiche = o => n('div.scannerResultCard', [
  n('div.scannerResultTitle', [n('span.scannerResultName', o.nom), n('span.scannerResultTypeIcon.' + (o.pvp ? 'pvp' : 'pve'), o.pvp ? 'PvP' : 'PvE')]),
  n('div.scannerResultTable', [
    n('div.scannerResultRow.header', ['Niveau', 'Objectif', 'Durée', 'Vagues', 'Distance', 'Type', 'Coûts de récompense'].map(t => n('span.cell', t))),
    n('div.scannerResultRow', [n('span.cell', o.niveau), n('span.cell', [n('a', '[' + o.cible + ']')]), n('span.cell', o.duree), n('span.cell', o.vagues), n('span.cell', '4.410'),
      n('span.cell', [n('span.scannerResultTypeIcon.' + (o.livraison ? 'delivery' : 'pvp'), 'x')]), n('span.cell.tooltip', o.cout, { 'data-tooltip-title': o.coutExact || o.cout })])]),
  n('div.scannerResultRewards', (o.gains || []).map(([k, v]) => n('span.rewardLine', [...(k ? [n('resource-icon.' + k)] : [n('technology-icon')]), n('span.rewardAmount', v)]))),
  n('button.discoverButton', 'Rechercher', o.prise ? { 'data-position-taken': '1' } : {})]);
const LIVRAISON = { nom: 'Livraison précieuse', niveau: '66', cible: '1:97:15', duree: '1h 52m', vagues: '2', livraison: true, cout: '31,7K', coutExact: '31.678',
  gains: [['metal', '≈86.086'], ['crystal', '≈37.878'], ['deuterium', '≈67.147']] };
const PIRATES = { nom: 'Rencontre intermédiaire de pirates', niveau: '80', cible: '1:83:3', duree: '0h 45m', vagues: '1', pvp: true, cout: '25.598', gains: [['', '14']] };
const icone = gain => n('div.menuImage.iascanner' + (gain ? '.iascanner_claimable' : ''));
const scanner = fiches => ({ menu: icone(false), lithium: n('span', '3.550.623', { dataset: { value: '3550623' } }), reservoir: n('span', '/ 3.785.544'), sansFlotte: n('div', '0'),
  places: n('span', '0', { dataset: { value: '0', capacity: '2' } }), coutScan: n('span', '11,3K', { 'data-tooltip-title': '11.267' }), liste: n('div'), fiches: fiches.map(fiche) });
const lu = (search, orion) => runPage({ search, orion }).envois().find(m => m.type === 'snapshot').data.orion;

module.exports = ({ t, assert }) => {
  const MIDI = new Date(2026, 10, 8, 12, 0, 0).getTime(), GID = '33657643';
  const A = { nom: 'Livraison précieuse', cible: '1:147:15', niveau: 66, minutes: 112, vagues: 2, livraison: true, pvp: false, cout: 31678, gains: [86086, 37878, 67147], autres: 0 };
  /** L'application à midi, scanner sur toutes les planètes, 100 GT chacune ; `o` complète le relevé Orion. */
  const charge = (o, mod, now = MIDI) => {
    const s = fixtureState();
    s.day.orion = true; // ENH-701 : en option, ces vérifications la gardent
    s.planets.forEach((p, i) => { p.stock.at = now; p.gid = String(101 + i); p.scan = 10; p.ships = { lc: 100 }; p.shipsAt = now; });
    s.host = 's1-fr.ogame.gameforge.com'; s.slots = { expo: [0, 2], fleet: [2, 7], at: now }; s.syncAt = now;
    s.orion = { gain: false, gainAt: now, at: now, gid: '101', lithium: 3550623, reservoir: 3785544, sansFlotte: 0, places: [0, 2], coutScan: 11267, anomalies: [A], ...o };
    if (mod) mod(s);
    return loadApp(s, now, ['S', 'dailyMissions', 'missionGo', 'noDecouvertesSain', 'noLabel', 'orionRecoit', 'orionNet', 'orionNombre', 'orionMinutes']);
  };
  const cartes = g => g.dailyMissions().filter(m => /^orion/.test(m.id)), ids = g => cartes(g).map(m => m.id);

  t('ENH-697 : nombres et durées de la page Orion', () => {
    const g = charge();
    assert.equal(g.orionNombre('≈86.086'), 86086); assert.equal(g.orionNombre('/ 3.785.544'), 3785544);
    assert.equal(g.orionNombre('1,5M'), 1500000); assert.equal(g.orionNombre('—'), null);
    assert.equal(g.orionMinutes('1h 52m'), 112); assert.equal(g.orionMinutes('1j 2h'), 1560); assert.equal(g.orionMinutes(''), null);
  });
  t('ENH-697 : l\'onglet Scanner se lit, fiches comprises', () => {
    const o = lu('?page=ingame&component=orion&tab=scanner', scanner([LIVRAISON, PIRATES, { ...LIVRAISON, prise: true }]));
    assert.equal(o.gain, false); assert.equal(o.lithium, 3550623); assert.equal(o.reservoir, 3785544); assert.equal(o.coutScan, 11267);
    assert.deepEqual([...o.places], [0, 2]); assert.equal(o.anomalies.length, 2, 'la position déjà prise est écartée');
    const [a, b] = o.anomalies;
    assert.deepEqual({ ...a, gains: [...a.gains] }, { nom: 'Livraison précieuse', cible: '1:97:15', niveau: 66, minutes: 112, vagues: 2, livraison: true, pvp: false, cout: 31678, gains: [86086, 37878, 67147], autres: 0 });
    assert.ok(b.pvp && !b.livraison && b.autres === 1, JSON.stringify(b));
  });
  t('ENH-697 : l\'Aperçu des missions donne les places, sans toucher aux anomalies', () => {
    const o = lu('?page=ingame&component=orion&tab=missions', { menu: icone(false), limite: n('span', 'Mission d`anomalie: 1 / 2 🛈'), sansFlotte: n('div', '1') });
    assert.deepEqual([...o.places], [1, 2]); assert.equal(o.sansFlotte, 1); assert.ok(!('anomalies' in o) && !('lithium' in o));
  });
  t('ENH-697 : toute page du jeu dit si une récompense attend, et rien de plus', () => {
    assert.deepEqual({ ...lu('?page=ingame&component=research', { ...scanner([LIVRAISON]), menu: icone(true) }) }, { gain: true });
    assert.equal(lu('?page=ingame&component=research', null), null, 'sans menu Orion, rien');
  });
  t('ENH-697 : le worker garde ce que l\'onglet affiché ne montre pas', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'background.js'), 'utf8');
    const fond = new Function('return ' + /function fondOrion[\s\S]*?\n}/.exec(src)[0])(), game = {};
    fond(game, { gain: false, lithium: 5, anomalies: [A] }, '9', 10);
    fond(game, { gain: true }, '7', 20); fond(game, null, '7', 30);
    assert.deepEqual(game.orion, { gain: true, lithium: 5, anomalies: [A], gainAt: 20, at: 10, gid: '9' });
  });
  t('ENH-697 : la livraison rentable sort, depuis la planète la plus proche, avec son net', () => {
    const g = charge(), [c, ...reste] = cartes(g);
    assert.equal(reste.length, 0); assert.equal(c.id, 'orion-mission:1:147:15');
    assert.equal(g.orionNet(A), Math.round(86086 + 37878 * 1.5 + 67147 * 3 - 31678 * 3));
    assert.ok(/component=orion&tab=scanner&cp=10\d$/.test(g.missionGo(c)), g.missionGo(c));
    assert.ok(/équivalent métal/.test(c.why) && /transporteurs seulement/.test(c.how.join(' ')));
  });
  t('ENH-697 : la planète la plus proche part, si elle a la soute', () => {
    const pres = s => { s.planets[1].coords = '1:146:4'; };
    assert.match(charge({}, pres).missionGo(cartes(charge({}, pres))[0]), /cp=102$/);
    assert.match(charge().missionGo(cartes(charge({}, s => { pres(s); s.planets[1].ships = { lc: 1 }; }))[0]), /cp=101$/, 'sans la soute, la suivante');
  });
  t('ENH-697 : ni PvP, ni combat, ni mission à perte, ni lithium manquant', () => {
    for (const d of [{ pvp: true }, { livraison: false }, { cout: 200000 }]) assert.deepEqual(ids(charge({ anomalies: [{ ...A, ...d }] })), ['orion-scan'], JSON.stringify(d));
    assert.deepEqual(ids(charge({ lithium: 20000 })), [], 'trop peu de lithium pour la mission comme pour un scan');
  });
  t('ENH-697 : sans scanner, sans soute, limite ou emplacements pleins : pas de carte', () => {
    assert.deepEqual(ids(charge({ gid: '' }, s => s.planets.forEach(p => { p.scan = 0; }))), []);
    assert.deepEqual(ids(charge({}, s => s.planets.forEach(p => { p.ships = { lc: 1 }; }))), []);
    assert.deepEqual(ids(charge({ places: [2, 2] })), []);
    assert.deepEqual(ids(charge({}, s => { s.slots.fleet = [7, 7]; })), []);
  });
  t('ENH-697 : une mission qui finirait la nuit attend', () => {
    const g = charge({ anomalies: [{ ...A, minutes: 60 }] }, s => { s.day.nightStart = 14; s.day.nightEnd = 20; });
    assert.deepEqual(ids(g), [], 'fin à 13 h, encaissement jusqu\'à 14 h, coucher à 14 h');
    assert.equal(ids(charge({ anomalies: [{ ...A, minutes: 60 }] }, s => { s.day.nightStart = 15; s.day.nightEnd = 20; })).length, 1);
  });
  t('ENH-697 : « Non » ne vaut que pour cette anomalie, et un temps', () => {
    const k = 'm:orion-mission:1:147:15', no = at => s => { s.daily.no = { [k]: at }; };
    assert.deepEqual(ids(charge({}, no(MIDI - 3600e3))), []);
    assert.deepEqual(ids(charge({ anomalies: [A, { ...A, cible: '1:150:4' }] }, no(MIDI - 3600e3))), ['orion-mission:1:150:4']);
    const g = charge({}, no(MIDI - 25 * 3600e3));
    assert.equal(ids(g).length, 1); g.noDecouvertesSain(MIDI); assert.ok(!(k in g.S.daily.no), 'le refus échu s\'oublie');
    assert.equal(g.noLabel(k, []), 'Mission Orion · 1:147:15');
  });
  t('ENH-697 : récompense et mission sans flotte passent devant', () => {
    assert.deepEqual(ids(charge({ gain: true }, s => { s.slots.fleet = [7, 7]; })), ['orion-gain'], 'encaisser ne prend pas d\'emplacement');
    const g = charge({ gain: true, sansFlotte: 1 });
    assert.deepEqual(ids(g), ['orion-gain', 'orion-envoi']);
    assert.ok(cartes(g).every(c => /tab=missions$/.test(g.missionGo(c)) && c.sev === 'warn'));
  });
  t('ENH-697 : jamais ouvert, le scanner ne fait aucune carte ; un relevé bancal ne casse rien', () => {
    assert.deepEqual(ids(charge({}, s => { delete s.orion; })), []);
    const g = charge();
    g.orionRecoit({ gain: 1, anomalies: [null, { cible: 'x', gains: [] }, { ...A, gains: ['a', 2, -1] }], places: ['0', '2'] });
    assert.deepEqual(g.S.orion.anomalies.map(a => [...a.gains]), [[0, 2, 0]]);
  });
  t('ENH-701 : sans l\'option, aucune carte Orion, récompense comprise', () => {
    for (const v of [undefined, false]) assert.deepEqual(ids(charge({ gain: true, sansFlotte: 1 }, s => { s.day.orion = v; })), [], String(v));
    assert.deepEqual(ids(charge({}, s => { delete s.day.orion; })), []);
    assert.deepEqual(ids(charge({ gain: true }, s => { s.day.orion = false; })), []);
  });
  t('ENH-701 : la bascule des Réglages est éteinte au départ et suit le choix', () => {
    const case_ = v => { const s = fixtureState(); if (v !== undefined) s.day.orion = v;
      const g = loadApp(s, MIDI, ['VIEWS', 'dayValue']); return /<input[^>]*data-day="orion"[^>]*>/.exec(g.VIEWS.settings())[0]; };
    assert.ok(!/checked/.test(case_())); assert.ok(/checked/.test(case_(true)));
    const g = loadApp(fixtureState(), MIDI, ['dayValue']); assert.equal(g.dayValue('orion', '1'), true); assert.equal(g.dayValue('orion', '0'), false);
  });
};
