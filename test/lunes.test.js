/* ENH-184 : le copilote suit la lune d'une planète — lue dans la liste du jeu
   et sur ses pages, rattachée à sa planète, conseillée, et visée par les
   priorités. Lancé par test/run.js. */
const fs = require('fs');
const path = require('path');

module.exports = ({ t, assert, loadApp, fixtureState, runPage, lu, SOIR }) => {
  const W = ['S', 'applyGame', 'constats', 'constatsDe', 'conseilHtml', 'luneLien', 'luneNom', 'casesTuile', 'luneProchain',
    'luneCases', 'prioDrain', 'prioRecoit', 'prioDemandes', 'prioClean', 'prioHints', 'prioRetire', 'prioPose', 'prioLvl',
    'priosLune', 'prios', 'simulateDay', 'VIEWS', 'prioHtml', 'dailyMissions', 'missionGo', 'conseilLignes', 'reglePose', 'donorsOf'];
  const LUNE = '33700001';
  const HOST = 's1-fr.ogame.gameforge.com';
  /** Ce que le service worker garde : la mère porte une lune, `moons` ce que la page de lune a dit. */
  const releve = ({ cases = { pris: 0, max: 1 }, b = null, timers = [], stock = { m: 50000, c: 50000, d: 50000 }, sansLune = false } = {}) => ({
    meta: { host: HOST },
    order: ['1001', '1002'],
    planets: {
      1001: { name: 'Planète mère', coords: '1:142:8', b: {}, ...(sansLune ? {} : { lune: { id: LUNE, name: 'Lune', cases } }) },
      1002: { name: 'Colonie', coords: '1:142:6', b: {} }
    },
    moons: b ? { [LUNE]: { b, bAt: SOIR - 60e3, stock: { ...stock, at: SOIR - 60e3 } } } : {},
    timers, moves: []
  });
  const charge = (mod, prioAsk) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[0].gid = '1001'; s.planets[1].gid = '1002';
    if (mod) mod(s);
    return loadApp(s, SOIR, W, null, true, prioAsk);
  };
  const conseil = (g, id) => g.constats().find(c => c.regle === id && c.pid === 'mere');
  const B0 = { lunarBase: 0, phalanx: 0, jumpGate: 0, robot: 0, shipyard: 0, smetal: 0, scrystal: 0, sdeut: 0 };

  t('ENH-184 : le lien de lune se lit dans son adresse, son nom et ses cases dans son infobulle', () => {
    const g = charge();
    assert.equal(g.luneLien('/game/index.php?page=ingame&component=overview&cp=33700001'), LUNE);
    assert.equal(g.luneLien('https://x/game/index.php?cp=33700001#top'), LUNE);
    assert.equal(g.luneLien('/game/index.php?page=ingame&cp=__proto__'), null, 'que des chiffres');
    assert.equal(g.luneLien(null), null);
    const tip = 'Lune [1:142:8] 8.660km (0/1)';
    assert.equal(g.luneNom(tip), 'Lune');
    assert.deepEqual(g.casesTuile(tip), { pris: 0, max: 1 });
  });

  t('ENH-184 : la page lit la lune de chaque tuile de la liste des planètes', () => {
    const r = runPage({ planetes: [
      { id: '1001', nom: 'Planète mère', coords: '1:142:8', tip: 'Planète mère [1:142:8] 12.800km (150/163) -13 °C à 27 °C',
        lune: { href: '/game/index.php?page=ingame&component=overview&cp=' + LUNE, tip: '<b>Kiwi [1:142:8]</b><br/>8.660km (2/4)' } },
      { id: '1002', nom: 'Colonie', coords: '1:142:6', tip: 'Colonie [1:142:6] 9.000km (10/120) 20 °C à 60 °C' }
    ] });
    const ps = r.envois().find(m => m.type === 'snapshot').data.planets;
    assert.deepEqual(ps[0].lune, { id: LUNE, name: 'Kiwi', cases: { pris: 2, max: 4 } });
    assert.equal(ps[1].lune, null, 'une planète sans lune n\'en a pas');
    assert.deepEqual(ps[0].cases, { pris: 150, max: 163 }, 'les cases de la planète restent les siennes');
  });

  t('ENH-184 : le service worker range une page de lune à part des planètes', () => {
    const noop = () => {};
    const ev = { addListener: noop };
    const chrome = { runtime: { onMessage: ev, onInstalled: ev, onStartup: ev, getManifest: () => ({ version: '0' }) },
      storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}) }, onChanged: ev },
      alarms: { create: noop, clear: noop, onAlarm: ev }, action: { setBadgeText: noop, setBadgeBackgroundColor: noop, onClicked: ev },
      notifications: { create: noop, clear: noop, getAll: noop, onClicked: ev, onButtonClicked: ev },
      tabs: { onUpdated: ev, onActivated: ev, onRemoved: ev, query: noop, update: noop, create: noop },
      sidePanel: { setOptions: noop, setPanelBehavior: () => ({ catch: noop }) }, scripting: { executeScript: noop }, windows: { update: noop } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'ids.js'), 'utf8') + '\n'
      + fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8') + '\nreturn { fondLune };';
    const { fondLune } = new Function('chrome', 'importScripts', 'fetch', src)(chrome, noop, async () => ({ ok: false }));
    const game = { planets: { 1001: { b: { robot: 6 } } } };
    const planets = [{ id: '1001', lune: { id: LUNE, name: 'Lune', cases: { pris: 1, max: 4 } } }];
    fondLune(game, { at: 2, planetId: LUNE, planetType: 'moon', planetName: 'Lune', planets,
      levels: { 14: 1, 21: 0, 41: 1, 42: 0, 43: 0, 115: 6 }, stock: { m: 7, c: 8, d: 9 } });
    assert.equal(game.planets['1001'].b.robot, 6, 'la planète garde ses robots');
    assert.equal(game.planets['1001'].b.lunarBase, undefined, 'aucune installation de lune sur la planète');
    assert.deepEqual(game.planets['1001'].lune, { id: LUNE, name: 'Lune', cases: { pris: 1, max: 4 } });
    assert.deepEqual(game.moons[LUNE].b, { robot: 1, shipyard: 0, lunarBase: 1, phalanx: 0, jumpGate: 0 });
    assert.deepEqual(game.moons[LUNE].stock, { m: 7, c: 8, d: 9, at: 2 });
    assert.equal(game.moons[LUNE].bAt, 2);
    assert.equal(game.planets[LUNE], undefined, 'la lune n\'est pas une planète');
    fondLune(game, { at: 3, planetId: '1001', planetType: 'planet', planets: [{ id: '1001', lune: null }], levels: { 41: 5 }, stock: {} });
    assert.equal(game.planets['1001'].lune, undefined, 'une lune détruite disparaît de sa planète');
    assert.equal(game.moons[LUNE].b.lunarBase, 1, 'une page de planète n\'écrit rien sur la lune');
    // le merge appelle bien fondLune, après avoir rangé les planètes
    const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.match(bg, /if \(p\.tmax != null\) cur\.tmax = p\.tmax;\n  \}\n  fondLune\(game, s\);/);
  });

  t('ENH-184 : le relevé rattache la lune à sa planète, jamais à la liste des planètes', () => {
    const g = charge();
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    assert.equal(g.S.planets.length, 2, 'toujours deux planètes');
    const L = g.S.planets[0].lune;
    assert.equal(L.gid, LUNE);
    assert.equal(L.b.lunarBase, 1);
    assert.equal(L.bLu, 1);
    assert.deepEqual(L.cases, { pris: 1, max: 4 });
    assert.equal(g.S.planets[1].lune, undefined);
    g.applyGame(releve({ sansLune: true }));
    assert.equal(g.S.planets[0].lune, undefined, 'plus de lien de lune, plus de lune');
  });

  t('ENH-184 : un chantier de lune a sa file, et ne bloque pas la planète', () => {
    const g = charge();
    const end = Math.round(SOIR / 1000) + 3600;
    g.applyGame(releve({ b: B0, timers: [{ end, techId: '41', type: 'building', label: 'Base lunaire', planetId: LUNE }] }));
    const tm = g.S.timers.find(x => x.end === end * 1000);
    assert.equal(tm.kind, 'x');
    assert.equal(tm.k, 'lune');
    assert.equal(tm.queue, 'lune');
    assert.equal(tm.pid, 'mere');
    assert.deepEqual(tm.lune, { k: 'lunarBase', lvl: 1 });
    assert.match(tm.label, /Base lunaire 1 · Lune de Planète mère/);
    const busy = (g.simulateDay().busy || []).filter(x => /Bâtiment/.test(x.q));
    assert.equal(busy.length, 0, 'la file de bâtiments de la mère reste libre : ' + JSON.stringify(busy));
  });

  t('ENH-184 : lune jamais ouverte, le conseil demande de l\'ouvrir', () => {
    const g = charge(s => { s.host = HOST; });
    g.applyGame(releve());
    const c = conseil(g, 'LUNE_A_LIRE');
    assert.ok(c, 'le conseil sort');
    assert.match(c.what, /Ouvre une fois Lune de Planète mère/);
    assert.equal(c.vars.url, `https://${HOST}/game/index.php?page=ingame&component=facilities&cp=${LUNE}`);
    assert.ok(!conseil(g, 'LUNE_PROCHAIN'), 'pas de chantier conseillé à l\'aveugle');
  });

  t('ENH-184 : une case libre ou moins, la base lunaire passe devant tout', () => {
    const g = charge(s => { s.host = HOST; });
    g.applyGame(releve({ cases: { pris: 0, max: 1 }, b: B0 }));
    const c = conseil(g, 'LUNE_PROCHAIN');
    assert.ok(c, 'le conseil sort');
    assert.equal(c.valeur, 'lunarBase1');
    assert.match(c.what, /Lune de Planète mère : Base lunaire 1/);
    assert.deepEqual(c.cost, [20000, 40000, 20000]);
    assert.match(c.why, /une case libre sur 1/);
    assert.ok(!conseil(g, 'LUNE_A_LIRE'), 'lue, elle ne demande plus à être ouverte');
    // une priorité ne passe pas devant les cases
    g.prioPose('lune', 'mere', 'phalanx', 1);
    assert.equal(conseil(g, 'LUNE_PROCHAIN').valeur, 'lunarBase1');
  });

  t('ENH-184 : le seuil des cases se règle dans les règles du moteur', () => {
    const g = charge(s => { s.settings.regles = { LUNE_PROCHAIN: { p: { casesLibres: 0 } } }; });
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1, robot: 2 } }));
    // trois libres, deux après la phalange : à 0, la phalange passe encore
    assert.equal(conseil(g, 'LUNE_PROCHAIN').valeur, 'phalanx1');
  });

  t('ENH-184 : sans priorité, l\'ordre par défaut (phalange, robots, chantier, porte)', () => {
    const suit = (b, cases, tech) => {
      const g = charge(s => { if (tech) Object.assign(s.tech, tech); });
      g.applyGame(releve({ cases, b: { ...B0, ...b } }));
      return (conseil(g, 'LUNE_PROCHAIN') || {}).valeur || null;
    };
    assert.equal(suit({ lunarBase: 1 }, { pris: 1, max: 4 }), 'phalanx1');
    assert.equal(suit({ lunarBase: 2, phalanx: 1 }, { pris: 3, max: 7 }), 'robot1');
    assert.equal(suit({ lunarBase: 3, phalanx: 1, robot: 2 }, { pris: 6, max: 10 }), 'shipyard1');
    assert.equal(suit({ lunarBase: 3, phalanx: 1, robot: 2, shipyard: 1 }, { pris: 7, max: 10 }), null, 'sans hyperespace 7, pas de porte');
    assert.equal(suit({ lunarBase: 3, phalanx: 1, robot: 2, shipyard: 1 }, { pris: 7, max: 10 }, { hyper: 7 }), 'jumpGate1');
  });

  t('ENH-184 : une priorité de lune passe devant l\'ordre, prérequis d\'abord', () => {
    const g = charge(s => { s.tech.hyper = 7; });
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    g.prioPose('lune', 'mere', 'jumpGate', 1);
    assert.equal(conseil(g, 'LUNE_PROCHAIN').valeur, 'jumpGate1');
    assert.match(conseil(g, 'LUNE_PROCHAIN').why, /Ta priorité sur cette lune : Porte de saut spatial 1/);
    const g2 = charge();
    g2.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    g2.prioPose('lune', 'mere', 'shipyard', 1);
    const c = conseil(g2, 'LUNE_PROCHAIN');
    assert.equal(c.valeur, 'robot1', 'le chantier spatial attend ses robots 2');
    assert.match(c.why, /Chantier spatial 1 l'exige d'abord/);
  });

  t('ENH-184 : le chantier en cours compte comme fait, et ses cases aussi', () => {
    const g = charge();
    const end = Math.round(SOIR / 1000) + 3600;
    g.applyGame(releve({ cases: { pris: 1, max: 1 }, b: B0, timers: [{ end, techId: '41', type: 'building', label: 'Base lunaire', planetId: LUNE }] }));
    const c = conseil(g, 'LUNE_PROCHAIN');
    assert.equal(c.valeur, 'phalanx1', 'base 1 en cours : quatre cases dont une prise, la phalange suit');
    assert.match(c.why, /Après Base lunaire 1, en cours/);
  });

  t('ENH-184 : le coût d\'un chantier de lune se compare au stock de la lune', () => {
    const avec = stock => {
      const g = charge(s => { s.host = HOST; s.planets[0].stock = { m: 9e6, c: 9e6, d: 9e6, at: SOIR }; });
      g.applyGame(releve({ b: B0, stock }));
      return lu(g.conseilHtml(Object.assign({ sev: 'info' }, conseil(g, 'LUNE_PROCHAIN')), false));
    };
    assert.match(avec({ m: 0, c: 0, d: 0 }), /pas encore payable/, 'la mère est riche, la lune non');
    assert.match(avec({ m: 20000, c: 40000, d: 20000 }), /payable maintenant/);
    assert.match(avec({ m: 0, c: 0, d: 0 }), new RegExp(`data-go="https://${HOST.replace(/\./g, '\\.')}/game/index\\.php\\?page=ingame&component=facilities&cp=${LUNE}"`), 'la carte mène à la lune');
  });

  t('ENH-184 : un clic droit sur une tuile de la lune pose une priorité de lune', () => {
    const g = charge();
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    g.prioRecoit([{ gid: LUNE, tech: 42, nom: 'Phalange de capteurs', lvl: 3, at: SOIR }]);
    assert.deepEqual(g.S.prio.filter(e => e.kind === 'lune'), [{ kind: 'lune', pid: 'mere', k: 'phalanx', lvl: 3 }]);
    assert.equal(g.prioDemandes().length, 0, 'plus rien en attente');
    assert.equal(g.prioLvl('lune', 'mere', 'phalanx'), 3);
    assert.equal(g.S.planets[0].b.phalanx, undefined, 'rien sur la planète');
    g.prioClean();
    assert.equal(g.priosLune().length, 1, 'le nettoyage la garde');
    assert.deepEqual(g.prioHints()[LUNE], { 42: 3 }, 'la tuile de la lune la montre');
    assert.ok(!g.prioHints()['1001'] || !('42' in g.prioHints()['1001']), 'pas la planète');
    assert.match(lu(g.prioHtml()), /Phalange 3 <span class="note">sur Lune de Planète mère/);
    g.prioRecoit([{ gid: LUNE, tech: 42, nom: 'Phalange de capteurs', lvl: 0, at: SOIR }]);
    assert.equal(g.priosLune().length, 0, 'un niveau 0 la retire');
  });

  t('ENH-184 : une priorité de lune se pose et se retire depuis Recherche / Cibles', () => {
    const g = charge();
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    const h = lu(g.VIEWS.niveaux());
    assert.match(h, /data-kind="lune" data-pid="mere" data-prio="jumpGate"/);
    g.prioPose('lune', 'mere', 'lunarBase', 4);
    assert.equal(g.prioLvl('lune', 'mere', 'lunarBase'), 4);
    g.prioRetire('lune|mere|lunarBase');
    assert.equal(g.priosLune().length, 0);
    g.prioPose('lune', 'colo', 'lunarBase', 2);
    assert.equal(g.priosLune().length, 0, 'une planète sans lune ne reçoit rien');
  });

  t('ENH-184 : Empire montre la lune sous sa planète', () => {
    const g = charge();
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    const h = lu(g.VIEWS.planets());
    // ENH-703 : la lune a sa propre ligne, juste après celle de sa planète
    assert.match(h, /<b>☾ Lune<\/b> <span class="note">1:142:8<\/span>[^]*?Bâtiments <span class="note">1\/4 cases<\/span>/);
    assert.match(h, /<dt>Base lunaire<\/dt><dd>1<\/dd>/);
  });

  t('ISS-220 : le jeu compte plus de cases que les niveaux connus, le copilote demande de rouvrir la lune', () => {
    const g = charge(s => { s.host = HOST; });
    // niveaux lus hier : base 1 (une case) ; le jeu dit aujourd'hui 4 cases prises sur 7
    g.applyGame(releve({ cases: { pris: 4, max: 7 }, b: { ...B0, lunarBase: 1 } }));
    assert.ok(!conseil(g, 'LUNE_PROCHAIN'), 'pas de chantier deviné sur des niveaux périmés');
    const c = conseil(g, 'LUNE_A_LIRE');
    assert.ok(c, 'la relecture est demandée');
    assert.match(c.what, /Rouvre Lune de Planète mère/);
    assert.match(c.why, /4 cases prises/);
    assert.match(c.why, /n'en connaît que 1/);
    assert.equal(c.vars.url, `https://${HOST}/game/index.php?page=ingame&component=facilities&cp=${LUNE}`);
  });

  t('ISS-220 : un chantier en cours ne fait pas croire à des niveaux périmés', () => {
    const g = charge();
    const end = Math.round(SOIR / 1000) + 3600;
    // le jeu ne compte pas le chantier en cours : base 1 en construction, infobulle (0/1)
    g.applyGame(releve({ cases: { pris: 0, max: 1 }, b: B0, timers: [{ end, techId: '41', type: 'building', label: 'Base lunaire', planetId: LUNE }] }));
    assert.ok(!conseil(g, 'LUNE_A_LIRE'));
    assert.ok(conseil(g, 'LUNE_PROCHAIN'));
    // et des cases égales aux niveaux connus ne disent rien non plus
    const g2 = charge();
    g2.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 } }));
    assert.ok(!conseil(g2, 'LUNE_A_LIRE'));
    assert.equal(conseil(g2, 'LUNE_PROCHAIN').valeur, 'phalanx1');
  });

  t('ENH-223 : le chantier de lune payable devient une carte de Maintenant, qui mène à la lune', () => {
    const g = charge(s => { s.host = HOST; });
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 }, stock: { m: 260000, c: 220000, d: 184717 } }));
    const m = g.dailyMissions().find(x => x.rubrique === 'Lune');
    assert.ok(m, 'la carte sort');
    assert.match(m.what, /Lune de Planète mère : Phalange de capteurs 1/);
    assert.equal(g.missionGo(m), `https://${HOST}/game/index.php?page=ingame&component=facilities&cp=${LUNE}`);
    assert.ok(!g.conseilLignes(g.simulateDay()).some(l => l.regle === 'LUNE_PROCHAIN'), 'pas redite dans les Conseils');
    g.reglePose('LUNE_PROCHAIN', { on: false });
    assert.ok(!g.dailyMissions().some(x => x.rubrique === 'Lune'), 'règle éteinte, plus de carte');
  });

  t('ENH-223 : un chantier que la lune ne paie pas reste un conseil', () => {
    const g = charge(s => { s.host = HOST; });
    g.applyGame(releve({ cases: { pris: 1, max: 4 }, b: { ...B0, lunarBase: 1 }, stock: { m: 0, c: 0, d: 0 } }));
    assert.ok(!g.dailyMissions().some(x => x.rubrique === 'Lune'));
    assert.ok(g.conseilLignes(g.simulateDay()).some(l => l.regle === 'LUNE_PROCHAIN'));
  });

  t('ENH-223 : une lune à ouvrir ou à relire fait une carte de Maintenant', () => {
    const g = charge(s => { s.host = HOST; });
    g.applyGame(releve({ cases: { pris: 4, max: 7 }, b: { ...B0, lunarBase: 1 } }));
    const m = g.dailyMissions().find(x => x.rubrique === 'Lune');
    assert.ok(m, 'la carte sort');
    assert.equal(m.sev, 'warn');
    assert.match(m.what, /Rouvre Lune de Planète mère/);
    assert.equal(g.missionGo(m), `https://${HOST}/game/index.php?page=ingame&component=facilities&cp=${LUNE}`);
    assert.ok(!g.conseilLignes(g.simulateDay()).some(l => l.regle === 'LUNE_A_LIRE'));
  });

  t('ENH-223 : une adresse de carte qui ne mène pas au jeu n\'est pas suivie', () => {
    const g = charge(s => { s.host = HOST; });
    assert.notEqual(g.missionGo({ id: 'x', url: 'https://evil.example/game/index.php' }), 'https://evil.example/game/index.php');
  });
  t('ENH-238 : une lune reçoit ses donneuses, sa planète comprise, et la livraison vise la lune', () => {
    const g = charge();
    g.applyGame(releve({ b: B0 }));
    const d = g.donorsOf()[LUNE];
    assert.ok(Array.isArray(d), 'la page de lune trouve de quoi se faire livrer');
    const mere = d.find(x => x.n === 'Planète mère'), colo = d.find(x => x.n === 'Colonie');
    assert.ok(mere && colo, 'chaque planète peut livrer sa lune : ' + d.map(x => x.n).join(','));
    // la mère a ses transporteurs : livraison directe, vers la lune
    assert.equal(mere.mission, 3);
    assert.equal(mere.vers, '1:142:8');
    assert.equal(mere.t, 3, 'la cible est la lune, pas la planète aux mêmes coordonnées');
    assert.ok(mere.sec[0] > 0 && mere.sec[0] < colo.sec[0] + colo.out[0], 'la planète de la lune est la plus proche');
    // la colonie n'a pas de transporteurs : l'aller à vide vise la colonie, une planète
    assert.equal(colo.mission, 4);
    assert.notEqual(colo.t, 3, 'l\'aller à vide se pose sur la planète qui donne');
    // les planètes, elles, ne changent pas de cible
    assert.ok(!(g.donorsOf()['1002'] || []).some(x => x.t === 3));
  });
};
