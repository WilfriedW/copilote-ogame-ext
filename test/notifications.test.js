/* Les notifications revues : seule une fin qui appelle un geste du joueur
   sonne et reste affichée jusqu'au clic ; une information (un transport
   rentré, un chantier suivi d'un autre) se tait. Une attaque entrante sonne
   une fois, à sa détection. Lancé par test/run.js. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const lire = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** `finDemandeAction`, lue dans ids.js comme le worker et le panneau la lisent. */
const ids = () => new Function(lire('ids.js') + '\nreturn { finDemandeAction };')();

/**
 * Le service worker, ids.js compris, sur un navigateur factice qui retient
 * ses écouteurs, ses notifications et son stockage.
 */
function worker(local) {
  const ecoute = {}, notifs = [];
  const ev = nom => ({ addListener: f => { (ecoute[nom] = ecoute[nom] || []).push(f); } });
  const noop = () => {};
  const get = async k => {
    const cles = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k || {});
    return Object.fromEntries(cles.filter(c => c in local).map(c => [c, local[c]]));
  };
  const chrome = {
    runtime: { onMessage: ev('message'), onInstalled: ev('installed'), onStartup: ev('startup'), getManifest: () => ({ version: '2.9.0' }), id: 'x' },
    storage: { local: { get, set: async o => { Object.assign(local, o); }, remove: async () => {} }, session: { get: async () => ({}), set: async () => {}, remove: async () => {} }, onChanged: ev('changed') },
    alarms: { create: noop, clear: noop, onAlarm: ev('alarm') },
    action: { setBadgeText: noop, setBadgeBackgroundColor: noop, enable: () => ({ catch: noop }), disable: () => ({ catch: noop }), onClicked: ev('action') },
    notifications: { create: (id, o) => notifs.push({ id, ...o }), clear: noop, getAll: noop, onClicked: ev('notifClic'), onButtonClicked: ev('bouton') },
    tabs: { onUpdated: ev('tu'), onActivated: ev('ta'), onRemoved: ev('tr'), query: noop, update: noop, create: noop, get: noop },
    sidePanel: { setOptions: () => ({ catch: noop }), setPanelBehavior: () => ({ catch: noop }) },
    scripting: { executeScript: async () => [] }, windows: { update: noop }
  };
  const src = lire('ids.js') + '\n' + lire('background.js') + '\nreturn { attaquesNeuves, sonneAttaques };';
  const w = new Function('chrome', 'importScripts', 'fetch', src)(chrome, () => {}, async () => ({ ok: false }));
  /** Fait sonner l'alarme d'un minuteur, comme Chrome à son heure. */
  w.alarme = async nom => { for (const f of ecoute.alarm || []) await f({ name: nom }); };
  w.notifs = notifs;
  return w;
}
const cleTm = t => `tm|${t.techId || t.type}|${t.planetId || 'g'}|${t.end}`;

module.exports = ({ t, ta, assert, app, JOUR }) => {
  const E = 2e9;
  const transport = { end: E, techId: null, type: 'fleet', label: 'Retour (transport)', mission: 3, planetId: null };
  const expo = { end: E + 60, techId: null, type: 'fleet', label: "Retour d'expédition", mission: 15, planetId: null };
  const mine = { end: E, techId: '1', type: 'building', label: 'Mine de métal', planetId: '101' };

  t('notifications : un retour de transport est une information, un retour d’expédition une action', () => {
    const { finDemandeAction } = ids();
    assert.equal(finDemandeAction(transport, [transport]), false);
    assert.equal(finDemandeAction(expo, [expo]), true);
    for (const mission of [4, 6, 7, 8, 1, 18])
      assert.equal(finDemandeAction({ ...transport, mission }, []), false, 'mission ' + mission);
    // un minuteur stocké par une version d'avant n'a que son libellé
    assert.equal(finDemandeAction({ ...expo, mission: undefined }, []), true);
    assert.equal(finDemandeAction({ ...transport, mission: undefined }, []), false);
  });

  t('notifications : une fin de file sonne seulement si la file se vide', () => {
    const { finDemandeAction } = ids();
    assert.equal(finDemandeAction(mine, [mine]), true, 'file vidée : il faut relancer');
    const suite = { ...mine, techId: '2', end: E + 3600 };
    assert.equal(finDemandeAction(mine, [mine, suite]), false, 'un autre chantier suit dans la même file');
    assert.equal(finDemandeAction(suite, [mine, suite]), true, 'le dernier de la file, lui, sonne');
    assert.equal(finDemandeAction(mine, [mine, { ...suite, planetId: '102' }]), true, 'la file d’une autre planète ne compte pas');
    assert.equal(finDemandeAction(mine, [mine, { ...suite, type: 'research', planetId: null }]), true, 'une autre file ne compte pas');
    const rech = { end: E, techId: '113', type: 'research', planetId: null };
    assert.equal(finDemandeAction(rech, [rech, { ...rech, techId: '122', end: E + 99 }]), false, 'la recherche est une file de l’empire');
  });

  ta('notifications : le worker ne notifie pas une information', async () => {
    const local = { game: { planets: {}, timers: [transport, expo] }, muet: false };
    const w = worker(local);
    await w.alarme(cleTm(transport));
    assert.equal(w.notifs.length, 0, 'un transport rentré ne sonne plus');
    assert.ok(!(local.pendingAlerts || []).length, 'ni bandeau « Terminé », ni badge');
    await w.alarme(cleTm(expo));
    assert.equal(w.notifs.length, 1, 'l’expédition rentrée sonne');
    assert.equal(w.notifs[0].requireInteraction, true, 'et reste affichée jusqu’au clic');
    assert.equal(w.notifs[0].silent, false);
    assert.deepEqual(local.pendingAlerts, ["Retour d'expédition"]);
  });

  ta('notifications : le son coupé vaut aussi pour une action', async () => {
    const local = { game: { planets: {}, timers: [expo] }, muet: true };
    const w = worker(local);
    await w.alarme(cleTm(expo));
    assert.equal(w.notifs.length, 1);
    assert.equal(w.notifs[0].silent, true);
  });

  ta('notifications : une attaque entrante sonne une fois, à sa détection', async () => {
    const now = E * 1000;
    const att = { mission: 1, ret: false, hostile: true, camp: 'hostile', arrival: E + 900, origin: '1:2:3', dest: '4:5:6', destName: 'Erablis' };
    const local = { muet: false };
    const w = worker(local);
    await w.sonneAttaques([att, transport], now);
    assert.equal(w.notifs.length, 1);
    assert.match(w.notifs[0].title, /attaque/);
    assert.match(w.notifs[0].message, /Erablis/);
    assert.equal(w.notifs[0].requireInteraction, true);
    await w.sonneAttaques([att], now + 60e3);
    assert.equal(w.notifs.length, 1, 'le relevé suivant la revoit sans la ressonner');
    await w.sonneAttaques([], now + 120e3);
    await w.sonneAttaques([{ ...att, arrival: E + 5000 }], now + 180e3);
    assert.equal(w.notifs.length, 2, 'une nouvelle attaque sonne à son tour');
    assert.equal(w.attaquesNeuves([{ ...att, arrival: E - 10 }], [], now).neuves.length, 0, 'une attaque passée ne sonne pas');
  });

  t('notifications : le panneau sait quelle fin du jeu doit sonner', () => {
    const g = app(s => { s.planets[0].gid = '101'; s.planets[1].gid = '102'; }, JOUR);
    const fin = Math.round(JOUR / 1000) + 600;
    g.applyGame({ meta: { host: 's1.ogame.gameforge.com' }, planets: { '101': {}, '102': {} }, moves: [], at: JOUR,
      timers: [{ ...transport, end: fin }, { ...expo, end: fin + 60 }] });
    const parLabel = l => g.S.timers.find(x => x.game && x.label === l);
    assert.equal(parLabel('Retour (transport)').action, false);
    assert.equal(parLabel("Retour d'expédition").action, true);
  });
};
