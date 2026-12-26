/* ISS-728 : le vécu du 26/12. À 18 h, 17 cartes Rééquilibrer ; les suivre
   toutes laissait plus de stock sans soute qu'avant, parce que la flotte cible
   gardait de côté les transporteurs d'expéditions rentrées et les réclamait
   aux voisines. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, lu }) => {
  const H = 3600e3, LE_SOIR = new Date(2026, 10, 8, 19, 30, 0).getTime();
  const WANT = ['S', 'flotteCible', 'flotteCibleHtml', 'reequilibreCartes', 'creeSouteCartes', 'fcFenetre', 'fleetTarget', 'shipStats', 'dailyMissions', 'commandeUrl', 'noLabel'];
  const KIT = { pr: 1, bc: 1, pf: 1, lc: 400 };
  const expo = (de, at) => ({ id: 'x' + at, mission: 15, ret: true, camp: 'own', hostile: false, origin: de, dest: '1:146:16', arrival: Math.round(at / 1000), ships: KIT, cargo: [0, 0, 0] });
  /** Echo lance les trois expéditions, rentrées depuis dix minutes ; Lyra, Nova et Alba n'ont pas de soute. */
  function empire(mod, now = LE_SOIR) {
    const s = fixtureState(), base = s.planets[0];
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    const pl = (id, name, coords, ships, m) => Object.assign({}, base, { id, name, coords, gid: undefined, ships, shipsAt: now, stock: { m, c: 0, d: 400000, at: now } });
    s.planets = [
      pl('echo', 'Echo', '1:146:8', { pr: 5, bc: 3, pf: 3, lc: 1200 }, 20000000),
      pl('lyra', 'Lyra', '1:142:8', {}, 3000000),
      pl('nova', 'Nova', '1:144:8', {}, 4000000),
      pl('alba', 'Alba', '1:148:8', { lc: 20 }, 5000000)
    ];
    s.moves = []; s.arrived = [1, 2, 3].map(i => expo('1:146:8', now - 6e5 + i * 1000)); s.listeVue = now;
    if (mod) mod(s);
    return loadApp(s, now, WANT);
  }
  const cap = (g, o) => ['lc', 'sc'].reduce((a, k) => a + ((o || {})[k] || 0) * g.shipStats(k).cargoEff, 0);
  /** Le stock du soir qu'aucune soute n'emporte, une fois les cartes suivies. */
  const nu = (g, r, cartes) => g.S.planets.reduce((a, p) => {
    const c = cartes.reduce((x, m) => x + (m.dstId === p.id ? cap(g, m.ships) : 0) - (g.S.planets[m.p] === p ? cap(g, m.ships) : 0), cap(g, p.ships));
    return a + Math.max(0, r.par[p.id].soute.besoin - c);
  }, 0);

  t('ISS-728 : une expédition rentrée compte dans la soute du soir', () => {
    const g = empire(), r = g.flotteCible(LE_SOIR);
    assert.equal(r.par.echo.kits.length, 3, 'les trois kits sont sur Echo');
    assert.equal(r.par.echo.soute.actuelle, cap(g, { lc: 1200 }), 'ses transporteurs sont là ce soir');
    assert.equal(r.manqueGT, 0, 'la flotte suffit au stock');
    assert.ok(!g.reequilibreCartes(LE_SOIR, r).some(m => m.dstId === 'echo'), 'Echo ne réclame rien à ses voisines');
  });

  t('ISS-728 : suivre les cartes couvre tout le stock, un vol par planète démunie', () => {
    const g = empire(), r = g.flotteCible(LE_SOIR), cartes = g.reequilibreCartes(LE_SOIR, r);
    assert.ok(nu(g, r, []) > 1e6, 'avant, du stock n\'a pas de soute');
    assert.equal(nu(g, r, cartes), 0, cartes.map(m => m.what).join(' | '));
    assert.deepEqual(cartes.map(m => m.dstId).sort(), ['alba', 'lyra', 'nova']);
  });

  t('ISS-728 : pas de kit noyau vers une planète d\'où ne part aucune expédition', () => {
    const g = empire(), cartes = g.reequilibreCartes(LE_SOIR);
    assert.ok(cartes.length && cartes.every(m => !m.ships.pf && !m.ships.bc), cartes.map(m => m.what).join(' | '));
  });

  t('ISS-728 : une expédition encore en vol à la mise à l\'abri ne lève rien, et le manque est réel', () => {
    const g0 = empire(), tard = g0.fcFenetre(LE_SOIR).rappel + H;
    const vole = at => empire(s => { s.planets[0].ships = { pr: 2 }; s.arrived = []; s.moves = [1, 2, 3].map(i => expo('1:146:8', at + i * 1000)); });
    const g = vole(tard), r = g.flotteCible(LE_SOIR);
    assert.equal(r.par.echo.soute.actuelle, 0);
    assert.ok(r.manqueGT > 0);
    // la même flotte, rentrée une heure avant : rien ne manque
    assert.equal(vole(tard - 2 * H).flotteCible(LE_SOIR).manqueGT, 0);
  });

  t('ISS-728 : une flotte garée sur la lune ne compte pas comme prêtable', () => {
    /* Echo n'a au sol que de quoi lever son propre stock ; le reste dort sur sa lune. */
    const g = empire(s => { s.arrived = []; s.planets[0].ships = { lc: 700 };
      s.planets[0].lune = { gid: '9001', nom: 'Lune', b: {}, bLu: true, ships: { lc: 2000 }, shipsAt: LE_SOIR, stock: { m: 0, c: 0, d: 0, at: LE_SOIR } }; });
    const r = g.flotteCible(LE_SOIR), part = g.reequilibreCartes(LE_SOIR, r).filter(m => m.p === 0).reduce((a, m) => a + cap(g, m.ships), 0);
    assert.ok(cap(g, { lc: 700 }) - part >= r.par.echo.soute.besoin, 'Echo prête la soute qui lève son stock');
  });

  const pauvre = mod => empire(s => {
    s.planets[0].ships = { lc: 20 }; s.arrived = [];
    s.planets.forEach(p => { p.stock.c = 3000000; p.b = Object.assign({}, p.b, { shipyard: 10, nanite: 4 }); });
    s.tech.combustion = 6;
    if (mod) mod(s);
  });
  const crees = (g, now = LE_SOIR) => g.dailyMissions(now).filter(m => /^creer-gt:/.test(m.id));

  t('ISS-728 : la soute de l\'empire ne suffit pas, une carte propose de construire', () => {
    const g = pauvre(), r = g.flotteCible(LE_SOIR), l = crees(g);
    assert.ok(r.manqueGT > 0 && l.length, 'des grands transporteurs à construire');
    const n = l.map(m => +m.what.replace(/[^\d]/g, ''));
    assert.ok(n.reduce((a, x) => a + x, 0) <= r.manqueGT, 'jamais plus que le manque');
    l.forEach((m, i) => {
      const p = g.S.planets[m.p];
      assert.ok(n[i] * 6000 <= p.stock.c + 1e5, 'payable sur place : ' + m.what);
      assert.ok(m.what.startsWith('Construire ') && m.sev === 'info');
    });
    assert.match(g.noLabel('m:' + l[0].id, []), /Construire des transporteurs/);
  });

  t('ISS-728 : la carte de création se paie sur le stock de la planète', () => {
    const l = crees(pauvre(s => { s.planets.forEach(p => { p.stock.c = 600000; p.b.nanite = 8; }); }));
    assert.ok(l.length, 'une carte sort encore');
    for (const m of l) assert.ok(+m.what.replace(/[^\d]/g, '') <= 110, 'environ 600 000 de cristal font 100 GT, pas plus : ' + m.what);
  });

  t('ISS-728 : un kit borné par le plafond de points est complet', () => {
    const g = empire(s => { Object.assign(s.settings, { eco: 8, top1: 8, expoFret: 100 }); s.planets[0].ships.lc = 6000; });
    const k = g.flotteCible(LE_SOIR).par.echo;
    assert.ok(k.kits[0].cargo < k.kits[0].fret, 'le plafond de points l\'empêche d\'atteindre le fret visé');
    assert.equal(k.kitComplet, true);
  });

  t('ISS-728 : pas de carte de création quand la flotte suffit, en journée, ou chantier occupé par les nanites', () => {
    assert.equal(crees(empire()).length, 0, 'la flotte suffit');
    const tot = empire().fcFenetre(LE_SOIR).rappel - 5 * H;
    const jour = pauvre(s => { s.planets.forEach(p => { p.stock.at = tot; p.shipsAt = tot; }); });
    assert.equal(jour.creeSouteCartes(tot, jour.flotteCible(tot)).length, 0, 'cinq heures avant');
    const pris = pauvre(s => { s.timers = s.planets.map(p => ({ id: 'n' + p.id, pid: p.id, kind: 'b', k: 'nanite', end: LE_SOIR + 9 * H, label: 'Nanites' })); });
    assert.equal(pris.creeSouteCartes(LE_SOIR, pris.flotteCible(LE_SOIR)).length, 0, 'nanites en cours');
  });

  t('ISS-728 : le tableau dit quoi faire, planète par planète', () => {
    const lignes = g => Object.fromEntries(lu(g.flotteCibleHtml(LE_SOIR)).split('<tbody>')[1].split('</tbody>')[0].split('<tr>').slice(1)
      .map(l => l.split('<td').slice(1).map(c => c.replace(/^[^>]*>/, '').replace(/<[^>]*>/g, '').trim())).map(c => [c[0], c]));
    const l = lignes(empire());
    assert.match(l.Echo[1], /^Envoie \d/); assert.match(l.Lyra[1], /^Reçoit \d+ GT$/);
    assert.equal(l.Echo[3], '3 départs', 'des kits à leur maximum ne sont pas « incomplets »');
    assert.equal(l.Echo[4], 'Sur place');
    assert.deepEqual([l.Lyra[3], l.Lyra[4]], ['Aucune', '—'], 'sans expédition, ni kit ni noyau à réclamer');
    assert.match(lignes(pauvre()).Lyra[1], /^Manque \d+ GT$/);
    assert.ok(!/Il manque <b>/.test(lu(empire().flotteCibleHtml(LE_SOIR))));
  });
};
