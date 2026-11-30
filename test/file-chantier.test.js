/* ISS-246 : la file du chantier, lue dans l'encadré « Chantier spatial »,
   comptée par le copilote sans relire la page. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, runPage, SOIR }) => {
  const fs = require('fs'), path = require('path');
  const BOX = fs.readFileSync(path.join(__dirname, 'rapports', 'file-chantier.html'), 'utf8');
  const W = ['S', 'applyGame', 'flotteAuSol', 'defPlan', 'defEnFile', 'chantierFlou', 'chantierARelire',
    'calendrier', 'sortisDepuisSol', 'enFileLue', 'ogFileChantier', 'ogDuree', 'ogDureeTexte', 'simulateDay'];
  const MIN = 60e3;
  /* Le sol lu à SOIR sur la mère (gid 101) : 127 grands transporteurs,
     300 lasers légers ; chantier 8. */
  const etat = mod => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.gid = String(101 + i); p.stock.at = SOIR; });
    const p = s.planets[0];
    p.b.shipyard = 8; p.b.nanite = 0;
    p.ships = { lc: 127 }; p.shipsAt = SOIR;
    p.defs = { ll: 300 }; p.def = 300; p.defsAt = SOIR;
    if (mod) mod(s);
    return s;
  };
  /* Un relevé du jeu tel que le service le garde : le sol de la mère et la
     file lue dans la même page. */
  const releve = (g, fc, sol = true) => g.applyGame({
    planets: { '101': Object.assign(sol ? { ships: { lc: 127 }, shipsAt: SOIR, defs: { ll: 300 }, defsAt: SOIR } : {},
      fc ? { fileChantier: fc } : {}), '102': {} },
    timers: [], moves: [], at: SOIR });
  /* Une file de 199 lasers légers, une unité toutes les 100 s, la première
     dans une minute. */
  const LASERS = { at: SOIR, lots: [{ id: 402, nom: 'Artillerie laser légère', n: 199 }],
    uniteFin: SOIR + MIN, fileFin: SOIR + MIN + 198 * 100e3 };
  const charge = (now, mod) => loadApp(etat(mod), now, W);

  /* ---------- ce que la page dit ---------- */
  t('ISS-246 : l\'encadré réel se lit : pièce, reste, lots suivants, comptes à rebours', () => {
    const g = charge(SOIR);
    const f = g.ogFileChantier(BOX);
    assert.deepEqual(f.lots, [{ id: 203, nom: 'Grand transporteur', n: 547 }, { id: 401, nom: 'Lanceur de missiles', n: 7 }]);
    assert.equal(f.unite, 77, 'le texte, que le jeu tient à jour');
    assert.equal(f.uniteIso, 103, 'l\'attribut, figé au chargement');
    assert.equal(f.file, 2 * 86400 + 17 * 3600 + 41 * 60 + 20);
  });

  t('ISS-246 : durées du jeu, jours compris, en attribut ou en clair', () => {
    const g = charge(SOIR);
    assert.equal(g.ogDuree('P2DT17H41M20S'), 236480);
    assert.equal(g.ogDuree('PT43S'), 43);
    assert.equal(g.ogDuree('n\'importe quoi'), null);
    assert.equal(g.ogDureeTexte('2j 17h 40m'), 2 * 86400 + 17 * 3600 + 40 * 60);
    assert.equal(g.ogDureeTexte('1m 17s'), 77);
    assert.equal(g.ogDureeTexte(''), null);
  });

  t('ISS-246 : un encadré qui ne construit rien n\'a pas de lot', () => {
    const g = charge(SOIR);
    assert.equal(g.ogFileChantier('<div class="content"><p>Aucun vaisseau en construction</p></div>'), null);
  });

  t('ISS-246 : la page publie la file avec ses heures', () => {
    const epoch = Math.floor(SOIR / 1000);
    const r = runPage({ search: '?page=ingame&component=shipyard', fileChantier: BOX,
      heures: { epoch, horloge: '22:30:00' } });
    const fc = r.envois().find(m => m.type === 'snapshot').data.fileChantier;
    assert.equal(fc.lots.length, 2);
    assert.equal(fc.fileFin, epoch * 1000 + 236480e3, 'reste de la file depuis la naissance de la page');
    assert.ok(fc.uniteFin > 0);
    const sans = runPage({ search: '?page=ingame&component=research' });
    assert.equal(sans.envois().find(m => m.type === 'snapshot').data.fileChantier, null, 'page sans encadré : rien');
  });

  /* ---------- ce que le copilote en fait ---------- */
  t('ISS-246 : la durée unitaire se recale sur le temps total du jeu', () => {
    const g = charge(SOIR);
    const c = g.calendrier(g.S.planets[0], LASERS);
    assert.equal(Math.round(c.lots[0].u), 100e3);
    assert.equal(c.lots[0].fin, LASERS.fileFin);
  });

  t('ISS-246 (Tabarnakis) : 300 au sol, 199 en file, le manque compte la file', () => {
    const g = charge(SOIR, s => { s.settings.defModele = 'turtle'; });
    releve(g, LASERS);
    assert.deepEqual(g.defEnFile(g.S.planets[0]), { ll: 199 });
    const l = g.defPlan(g.S.planets[0]).lignes.find(x => x.k === 'll');
    assert.equal(l.n, 300);
    assert.equal(l.file, 199);
    assert.equal(l.manque, Math.max(0, l.cible - 499));
  });

  t('ISS-246 : les unités sortent du chantier au fil du temps, sans relecture', () => {
    const plus = SOIR + MIN + 50 * 100e3;            // 51 lasers sortis
    const g = loadApp(etat(), SOIR, W);
    releve(g, LASERS);
    const s = g.S;
    const h = loadApp(JSON.parse(JSON.stringify(s)), plus, W);
    assert.deepEqual(h.sortisDepuisSol(h.S.planets[0], 'defs'), { ll: 51 });
    const l = h.defPlan(h.S.planets[0]).lignes.find(x => x.k === 'll');
    assert.equal(l.n, 351, 'au sol : lu + sortis');
    assert.equal(l.file, 148, 'en file : ce qui reste');
    const fin = loadApp(JSON.parse(JSON.stringify(s)), LASERS.fileFin + MIN, W);
    assert.equal(fin.defPlan(fin.S.planets[0]).lignes.find(x => x.k === 'll').n, 499);
  });

  t('ISS-246 : des vaisseaux sortis entrent dans la flotte au sol, et le chantier n\'est plus à relire', () => {
    const fc = { at: SOIR, lots: [{ id: 203, nom: 'Grand transporteur', n: 10 }], uniteFin: SOIR + MIN, fileFin: SOIR + MIN + 9 * 100e3 };
    const g = loadApp(etat(s => { s.planets[0].flotteFloue = fc.fileFin; }), SOIR, W);
    releve(g, fc);
    const apres = loadApp(JSON.parse(JSON.stringify(g.S)), fc.fileFin + MIN, W);
    const p = apres.S.planets[0];
    assert.equal(apres.flotteAuSol(p).lc, 137);
    assert.equal(apres.chantierFlou(p), false, 'compté : rien à relire');
    assert.equal(apres.chantierARelire(p), false);
  });

  t('ISS-246 : sans file lue, ou avec un trou, le chantier reste à relire', () => {
    const fc = { at: SOIR, lots: [{ id: 203, nom: 'Grand transporteur', n: 10 }], uniteFin: SOIR + MIN, fileFin: SOIR + MIN + 9 * 100e3 };
    const floue = s => { s.planets[0].flotteFloue = fc.fileFin; };
    const sansFile = loadApp(etat(floue), fc.fileFin + MIN, W);
    assert.equal(sansFile.chantierARelire(sansFile.S.planets[0]), true, 'comme avant ISS-246');
    // l'encadré lu une heure après le sol, sans lecture d'avant : ce qui est sorti entre les deux est inconnu
    const tard = Object.assign({}, fc, { at: SOIR + 60 * MIN });
    const g = loadApp(etat(floue), SOIR + 60 * MIN, W);
    releve(g, tard, true);
    assert.equal(g.chantierFlou(g.S.planets[0]), true);
    // un lot au nom inconnu ne se compte pas
    const inconnu = { at: SOIR, lots: [{ id: 203, n: 10 }, { id: null, nom: 'Machin', n: 3 }], uniteFin: SOIR + MIN, fileFin: SOIR + MIN + 20 * 100e3 };
    const k = loadApp(etat(floue), SOIR, W);
    releve(k, inconnu);
    assert.equal(k.chantierFlou(k.S.planets[0]), true);
  });

  t('ISS-246 : une seconde lecture prolonge le compte, sans recompter', () => {
    const g = loadApp(etat(), SOIR, W);
    releve(g, LASERS);
    // vue d'ensemble 30 lasers plus tard : l'encadré redit le reste, le sol n'est pas relu
    const t2 = SOIR + MIN + 29 * 100e3;
    const deux = { at: t2, lots: [{ id: 402, nom: 'Artillerie laser légère', n: 169 }], uniteFin: t2 + 100e3, fileFin: LASERS.fileFin };
    const h = loadApp(JSON.parse(JSON.stringify(g.S)), t2, W);
    releve(h, deux);
    const fin = loadApp(JSON.parse(JSON.stringify(h.S)), LASERS.fileFin + MIN, W);
    assert.deepEqual(fin.sortisDepuisSol(fin.S.planets[0], 'defs'), { ll: 199 }, '30 + 169, ni plus ni moins');
  });

  t('ISS-246 : un lot lancé depuis une carte, déjà dans la file lue, ne compte pas deux fois', () => {
    const g = loadApp(etat(s => {
      s.timers = [{ id: 'm1', kind: 'x', k: 'shipyard', queue: 'shipyard', pid: s.planets[0].id, manual: true,
        at: SOIR - 5 * MIN, end: SOIR + 5 * 3600e3, ships: { ll: 199 } }];
    }), SOIR, W);
    releve(g, LASERS);
    assert.deepEqual(g.defEnFile(g.S.planets[0]), { ll: 199 });
  });

  /* ---------- le plan du jour ---------- */
  /* Assez de stock pour tout payer : seul le chantier occupé retient la défense. */
  const riche = s => { s.settings.defModele = 'turtle'; s.colo.built = true; s.planets[0].stock = { m: 5e7, c: 3e7, d: 1e7, at: SOIR }; };

  t('ISS-246 : chantier occupé par la file lue, Aujourd\'hui dit jusqu\'à quand et ce qui suivra', () => {
    const g = loadApp(etat(riche), SOIR, W);
    releve(g, LASERS);
    const plan = g.simulateDay();
    const w = plan.sessions[0].waits.find(x => x.kind === 'def' && x.p === 0);
    assert.ok(w, 'une attente de défense : ' + JSON.stringify(plan.sessions[0].waits.map(x => x.why)));
    assert.match(w.why, /^Chantier occupé jusqu'à (demain )?\d\d:\d\d, puis \d/);
    assert.equal(w.eta, LASERS.fileFin, 'jusqu\'à la fin de la file, pas du seul lot en cours');
  });

  t('ISS-246 : une fois la file sortie, le plan ne redemande pas ce qu\'elle a construit', () => {
    // 400 lanceurs en file, une unité toutes les 30 s
    const LANCEURS = { at: SOIR, lots: [{ id: 401, nom: 'Lanceur de missiles', n: 400 }],
      uniteFin: SOIR + MIN, fileFin: SOIR + MIN + 399 * 30e3 };
    const g = loadApp(etat(riche), SOIR, W);
    releve(g, LANCEURS);
    const acts = g.simulateDay().sessions.flatMap(x => x.acts).filter(a => a.kind === 'def' && a.p === 0);
    const lanceurs = acts.reduce((n, a) => n + ((a.ships || {}).rl || 0), 0);
    const l = g.defPlan(g.S.planets[0]).lignes.find(x => x.k === 'rl');
    assert.ok(l.file === 400 && l.manque > 0, 'préalable : la file ne suffit pas au modèle');
    assert.ok(lanceurs <= l.manque, `${lanceurs} lanceurs proposés pour un manque de ${l.manque} (file comptée)`);
    assert.ok(acts.every(a => a.end == null || a.end > LANCEURS.fileFin), 'rien ne passe avant la fin de la file');
  });
};
