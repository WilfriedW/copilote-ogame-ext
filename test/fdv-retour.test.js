/* ENH-718 : les bâtiments de forme de vie se classent par temps de retour, et
   « À fond » ne fait plus passer un niveau trop lent devant les mines.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, appRegles, SOIR }) => {
  const fs = require('fs'), path = require('path');
  const fichier = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
  const cas = (cost, eff, nom) => ({ lvl: 5, state: 'ok', next: 6, cost, secs: 60, eff, nom });
  /** Des Roctas sur la mère, avec les lignes de production que le jeu affiche. */
  const roctas = (cristal, metal, plus) => s => {
    const p = s.planets[0]; p.gid = '101'; s.host = 's1-fr.ogame.gameforge.com';
    p.lf = { 12101: Object.assign(cas([1000, 400, 0], null, 'Enclave stoïque'), { lvl: 25, next: 26 }),
      12102: Object.assign(cas([1000, 400, 0], null, 'Culture du cristal'), { lvl: 25, next: 26 }),
      12106: cas(metal, 0, 'Fusion magmatique'), 12109: cas(cristal, 1, 'Raffinerie de cristaux') };
    s.prod = Object.assign({}, s.prod, { 101: { at: SOIR, rows: [
      { label: 'Mine de métal (Niveau 20)', v: [100000, 0, 0, 0] }, { label: 'Mine de cristal (Niveau 18)', v: [0, 10000, 0, 0] },
      { label: 'Synthétiseur de deutérium (Niveau 15)', v: [0, 0, 5000, 0] }] } });
    if (plus) plus(s);
  };
  const liste = g => g.lfCandidates(g.S.planets[0], 'lfbuilding');

  t('ENH-718 : le bâtiment le plus vite remboursé passe devant, même plus cher', () => {
    const g = app(roctas([100000, 0, 0], [300000, 0, 0])), l = liste(g);
    assert.deepEqual(l.map(c => c.id), [12106, 12109]);
    assert.equal(l[0].retour, 150, '300 000 pour 2 % de 100 000 par heure');
    assert.match(l[0].why, /Retour : 6 jours/);
  });

  t('ENH-718 : sans tableau de production, l\'ancien classement au prix', () => {
    const l = liste(app(roctas([100000, 0, 0], [300000, 0, 0], s => { s.prod = {}; })));
    assert.deepEqual(l.map(c => c.id), [12109, 12106]);
    assert.ok(!/Retour :/.test(l[0].why), l[0].why);
  });

  /* « À fond » : les cases avant les bâtiments, un stock qui paie l'un ou l'autre. */
  const aFond = (metal, plus) => roctas([9e9, 0, 0], metal, s => {
    s.profil = { style: 'mineur', classe: 'collector', activite: 'actif', set: true, focus: ['lf'], points: { lf: 3 } };
    // de quoi payer les deux sans toucher au plafond du hangar
    const p = s.planets[0]; Object.assign(p.stock, { m: 3e6, c: 1e6, d: 3e5 }); Object.assign(p.b, { smetal: 12, scrystal: 12, sdeut: 12 });
    if (plus) plus(s);
  });
  const rang = g => { const x = g.simulateDay().sessions[0].acts, i = f => x.findIndex(f);
    return { lf: i(y => y.kind === 'lf' && y.id === 12106 && y.p === 0), mine: i(y => y.kind === 'b' && y.p === 0) }; };

  t('ENH-718 : « À fond », un bâtiment trop lent passe après les mines, un rapide devant', () => {
    const vite = rang(app(aFond([2000, 0, 0]))), lent = rang(app(aFond([900000, 0, 0])));
    assert.ok(vite.lf >= 0 && vite.mine >= 0 && vite.lf < vite.mine, 'rapide : devant ' + JSON.stringify(vite));
    assert.ok(lent.lf >= 0 && lent.mine >= 0 && lent.lf > lent.mine, 'lent : après ' + JSON.stringify(lent));
  });

  t('ENH-718 : une priorité du joueur ne se juge pas au rendement', () => {
    const r = rang(app(aFond([900000, 0, 0], s => { s.prio = [{ kind: 'lf', pid: s.planets[0].id, k: 12106, lvl: 9 }]; })));
    assert.ok(r.lf >= 0 && r.mine >= 0 && r.lf < r.mine, JSON.stringify(r));
  });

  t('ENH-718 : la marge sur les mines se règle dans rules.json', () => {
    const f = fichier(); f.lfRendement.margeMines = 1e9;
    const r = rang(appRegles(f, aFond([900000, 0, 0])));
    assert.ok(r.lf >= 0 && r.lf < r.mine, JSON.stringify(r));
  });

  /* Table inventée pour le test : 12106 demande 12103 au niveau 3, qui demande 12102 au niveau 26. */
  const verrou = plus => roctas([9e6, 0, 0], [1000, 0, 0], s => {
    const lf = s.planets[0].lf;
    lf[12106] = { lvl: 0, state: 'locked', nom: 'Fusion magmatique', eff: 0, seen: { 1: [1000, 0, 0], 2: [2000, 0, 0] } };
    lf[12103] = { lvl: 1, state: 'ok', next: 2, cost: [4000, 0, 0], secs: 60, nom: 'Centre technologique runique', seen: { 2: [4000, 0, 0], 3: [8000, 0, 0] } };
    if (plus) plus(lf);
  });
  const avecTable = (t, m) => { const f = fichier(); f.lfPrerequis = t; return appRegles(f, m); };

  t('ENH-718 : ce qui ouvre un bâtiment de production est proposé, avec le retour de toute la chaîne', () => {
    const l = liste(avecTable({ 12106: [[12103, 3]] }, verrou()));
    assert.equal(l[0].id, 12103, 'devant la Raffinerie, bien plus lente');
    // prérequis 4 000 + 8 000 et cinq niveaux 1 000 à 16 000, pour cinq fois 2 000 par heure
    assert.ok(Math.abs(l[0].retour - 4.3) < 0.01, String(l[0].retour));
    assert.match(l[0].why, /^Ouvre Fusion magmatique, qui augmente la production de métal sur cette planète\. Il faut Centre technologique runique 3\./);
  });

  t('ENH-718 : la table livrée, Lyra des Roctas : le Centre technologique 5 ouvre la Fusion magmatique', () => {
    const l = liste(appRegles(fichier(), verrou()));
    assert.match(l.find(c => c.id === 12103).why, /Il faut Centre technologique runique 5\./);
  });

  t('ENH-718 : chaque case à rendement a ses prérequis, de la même race', () => {
    const f = fichier();
    for (const id of Object.keys(f.lfRendement.parNiveau)) assert.ok(f.lfPrerequis[id], id);
    for (const [id, l] of Object.entries(f.lfPrerequis)) for (const [q, n] of l)
      assert.ok(Math.floor(q / 100) === Math.floor(id / 100) && n >= 1, id + ' demande ' + q);
  });

  t('ENH-718 : les prérequis des prérequis comptent, une table en rond ne bloque pas', () => {
    const l = liste(avecTable({ 12106: [[12103, 3]], 12103: [[12102, 26], [12106, 1]] }, verrou()));
    assert.ok(l.slice(0, 2).some(c => c.id === 12102), 'la Culture du cristal 26 ouvre la suite');
  });

  t('ENH-718 : rien à ouvrir quand le prérequis est atteint ou inconnu', () => {
    for (const table of [{}, { 12106: [[12103, 1]] }])
      assert.ok(!liste(avecTable(table, verrou())).some(c => c.id === 12103));
  });

  t('ENH-718 : un prix inconnu dans la chaîne n\'invente pas de retour', () => {
    const l = liste(avecTable({ 12106: [[12103, 3]] }, verrou(lf => { lf[12103].seen = { 2: [4000, 0, 0] }; })));
    const c = l.find(x => x.id === 12103);
    assert.ok(c && c.retour === Infinity && !/Retour :/.test(c.why), JSON.stringify(c));
    assert.equal(l[0].id, 12109, 'derrière ce qu\'on sait calculer');
  });
};
