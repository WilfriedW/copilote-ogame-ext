/* ISS-688 : le vécu du 21/12, deux heures avant la mise à l'abri. « Ramener
   la soute » voyait Atlas vide parce que ses expéditions volaient, et y
   envoyait les transporteurs d'Indigo et d'Iris ; « Rééquilibrer », qui
   comptait ces expéditions, les leur renvoyait dix minutes plus tard.
   Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const H = 3600e3, LE_SOIR = new Date(2026, 10, 8, 19, 0, 0).getTime();
  const WANT = ['S', 'flotteCible', 'fleetTarget', 'fcFenetre', 'reequilibreCartes', 'soutesDuSoir', 'cargoGaps', 'cargoCap', 'dailyMissions', 'flight', 'shipStats'];
  const KIT = { pr: 1, bc: 1, lc: 120 };
  /** Une expédition de `de`, telle que le jeu la liste : la ligne du retour. */
  const expo = (de, retour, ships) => ({ id: 'x' + de + retour, mission: 15, ret: true, camp: 'own', hostile: false, origin: de, dest: '1:142:16', arrival: Math.round(retour / 1000), ships: ships || KIT, cargo: [0, 0, 0] });
  /** Atlas a lancé toute sa flotte ; Indigo et Iris ont leur soute au sol. */
  function empire(mod, now = LE_SOIR) {
    const s = fixtureState(), base = s.planets[0];
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    const pl = (id, name, coords, ships, m) => Object.assign({}, base, { id, name, coords, gid: undefined, ships, shipsAt: now, stock: { m, c: 0, d: 400000, at: now } });
    s.planets = [
      pl('indi', 'Indigo', '1:142:8', { lc: 200, bc: 1 }, 500000),
      pl('atla', 'Atlas', '1:146:8', { pr: 5 }, 3000000),
      pl('iris', 'Iris', '1:144:8', { lc: 150, bc: 1 }, 500000)
    ];
    s.moves = [1, 2, 3].map(i => expo('1:146:8', now + H + i * 60e3));
    s.arrived = []; s.listeVue = now;
    if (mod) mod(s);
    return loadApp(s, now, WANT);
  }
  const deSoute = m => /^(reequilibre|cargo-split)/.test(m.id) && (m.ships.lc || m.ships.sc);

  t('ISS-688 : une planète dont les expéditions rentrent avant la mise à l\'abri ne réclame pas la soute des voisines', () => {
    // Indigo a de quoi prêter : seul le retour des expéditions retient la carte
    const g = empire(x => { x.planets[0].ships.lc = 800; });
    assert.ok(g.cargoGaps().some(x => x.p.id === 'atla'), 'au sol, Atlas n\'a rien : c\'est ce que la carte voyait');
    const soir = g.soutesDuSoir(LE_SOIR, g.flotteCible(LE_SOIR), []);
    assert.ok(soir.cedable.get('indi') > 0 && !g.cargoGaps(soir).some(x => x.p.id === 'atla'), 'Atlas aura sa soute ce soir');
    assert.ok(!g.dailyMissions(LE_SOIR).some(m => m.id === 'cargo-split:atla'), 'elle réclame encore : ' + g.dailyMissions(LE_SOIR).filter(deSoute).map(m => m.what).join(' | '));
  });

  t('ISS-688 : un retour prévu après la mise à l\'abri ne couvre pas la soirée', () => {
    const g0 = empire(), apres = g0.fcFenetre(LE_SOIR).rappel + H;
    const g = empire(s => { s.moves = [1, 2, 3].map(i => expo('1:146:8', apres + i * 60e3)); });
    const attendue = x => x.soutesDuSoir(LE_SOIR, x.flotteCible(LE_SOIR), []).attendue.get('atla');
    assert.equal(attendue(g), 0, 'posée trop tard, elle ne compte pas');
    assert.equal(attendue(g0), 360 * g0.shipStats('lc').cargoEff, 'posée à temps, elle compte en entier');
  });

  t('ISS-688 : un donneur ne descend pas sous sa propre flotte cible', () => {
    const g = empire(s => { s.moves = []; }), r = g.flotteCible(LE_SOIR);
    const soir = g.soutesDuSoir(LE_SOIR, r, []);
    for (const trou of g.cargoGaps(soir)) for (const a of trou.ailleurs) {
      const x = r.par[a.p.id].soute;
      assert.ok(a.dispo <= Math.max(0, x.actuelle - x.cible * 0.99), `${a.p.name} prête ${a.dispo}, au-delà de sa cible elle a ${x.actuelle - x.cible}`);
    }
    assert.ok(g.cargoGaps().some(x => x.ailleurs.some(a => a.dispo > soir.cedable.get(a.p.id))), 'sans la flotte cible, le donneur prêtait trop');
  });

  t('ISS-688 : ce que Rééquilibrer emporte déjà n\'est pas prêté une seconde fois', () => {
    const g = empire(x => { x.planets[0].ships.lc = 600; }), r = g.flotteCible(LE_SOIR);
    const libre = g.soutesDuSoir(LE_SOIR, r, []).cedable.get('indi');
    assert.ok(libre > 0, 'Indigo a de la soute en trop');
    const n = Math.floor(libre / g.shipStats('lc').cargoEff);
    const reste = g.soutesDuSoir(LE_SOIR, r, [{ p: 0, ships: { lc: n } }]).cedable.get('indi');
    assert.equal(reste, libre - n * g.shipStats('lc').cargoEff);
  });

  t('ISS-688 : les kits d\'expédition restent là d\'où partent les expéditions', () => {
    const g = empire(), kits = x => Object.fromEntries(Object.entries(x.flotteCible(LE_SOIR).par).map(([id, p]) => [id, p.kits.length]));
    assert.deepEqual(kits(g), { indi: 0, atla: 3, iris: 0 });
    // rentrées et encore au relevé, elles disent toujours d'où le joueur lance
    const posees = empire(s => { s.arrived = s.moves.map(m => Object.assign({}, m, { arrival: LE_SOIR / 1000 - 600 })); s.moves = []; s.planets[1].ships = { pr: 5, lc: 10 }; });
    assert.equal(kits(posees).atla, 3, JSON.stringify(kits(posees)));
    // recevoir des transporteurs ne donne pas un kit
    const garnie = empire(s => { s.planets[2].ships = { lc: 400, bc: 1, pr: 1 }; });
    assert.equal(kits(garnie).iris, 0, JSON.stringify(kits(garnie)));
  });

  t('ISS-688 : la planète la plus démunie est servie d\'abord, même dernière de la liste', () => {
    const g = empire(s => {
      const [indi, atla, iris] = s.planets;
      // Atlas prête 40 GT ; Indigo est à moitié pleine, Iris n'a rien
      s.moves = [expo('1:146:8', LE_SOIR + H), expo('1:146:8', LE_SOIR + H + 6e4), expo('1:146:8', LE_SOIR + H + 12e4)];
      indi.ships = { bc: 1, lc: 30 }; indi.stock.m = 2000000; iris.ships = { bc: 1 }; iris.stock.m = 2000000;
      atla.stock.m = 100000; atla.ships = { pr: 5, lc: 40 };
    });
    const cartes = g.reequilibreCartes(LE_SOIR).filter(deSoute);
    assert.equal(cartes[0] && cartes[0].dstId, 'iris', cartes.map(m => m.what).join(' | '));
  });

  t('ISS-688 : suivre toutes les cartes jusqu\'à la mise à l\'abri ne fait aucun aller-retour', () => {
    const joue = pas => {
      let s = null; empire(x => { s = JSON.parse(JSON.stringify(x)); });
      s.planets[2].ships = { bc: 1 };
      const par = c => s.planets.find(p => p.coords === c), vols = [];
      const fin = empire().fcFenetre(LE_SOIR).rappel;
      for (let T = LE_SOIR; T < fin; T += pas) {
        for (const m of s.moves.filter(x => x.arrival * 1000 <= T)) {
          const q = par(m.ret ? m.origin : m.dest);
          for (const [k, n] of Object.entries(m.ships)) q.ships[k] = (q.ships[k] || 0) + n;
          s.arrived.push(m);
        }
        s.moves = s.moves.filter(x => x.arrival * 1000 > T);
        s.planets.forEach(p => { p.shipsAt = T; }); s.listeVue = T;
        // une carte à la fois : le plan se recalcule après chaque envoi
        for (let n = 0; n < 12; n++) {
          const g = loadApp(JSON.parse(JSON.stringify(s)), T, WANT);
          const m = g.dailyMissions(T).find(x => deSoute(x) && !vols.some(v => v.id === x.id && v.T === T));
          if (!m) break;
          const src = s.planets[m.p], f = g.flight(src.coords, m.dest, m.ships, 100);
          for (const [k, q] of Object.entries(m.ships)) src.ships[k] -= q;
          s.moves.push({ id: 'v' + vols.length, mission: 4, ret: false, camp: 'own', hostile: false, origin: src.coords, dest: m.dest, arrival: Math.round(T / 1000 + f.secs), ships: m.ships, cargo: [0, 0, 0] });
          vols.push({ T, id: m.id, de: src.coords, vers: m.dest });
        }
      }
      return vols;
    };
    const vols = joue(30 * 60e3);
    assert.ok(vols.length > 0, 'Iris est sans soute : il y a au moins un vol');
    const retour = vols.find(v => vols.some(w => w.de === v.vers && w.vers === v.de));
    assert.ok(!retour, 'aller-retour : ' + vols.map(v => v.id).join(' | '));
  });
};
