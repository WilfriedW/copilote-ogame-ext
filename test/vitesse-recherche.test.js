/* ENH-614 : le conseil « Vitesse de recherche ». Choix de Wilfried
   (2026-12-17) : la phase suit la règle du coût par point — un niveau de labo
   ne passe devant l'IRN que s'il coûte moins cher par point de labo que
   « IRN + labo neuf ». Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  const VOULU = ['constats', 'S', 'labEffectif', 'optionsVitesse', 'phaseVitesse', 'sommeLabos', 'simulateDay', 'formatTime', 'conseilUrl', 'prios'];
  const NOMS = ['Poutinia', 'Erablis', 'Tourtierion', 'Tabarnakis', 'Saguenaia', 'Six', 'Sept', 'Huit', 'Neuf'];
  /** L'empire de Geoffrey du 17/12/2026 : IRN 3, labos 12/11/10/10, cinq
      planètes sans labo, Saguenaia la plus vaste. */
  const empire = (opts = {}) => {
    const s = fixtureState(), modele = s.planets[1];
    const labs = opts.labs || [12, 11, 10, 10, 0, 0, 0, 0, 0];
    s.planets = NOMS.map((n, i) => Object.assign(JSON.parse(JSON.stringify(modele)), {
      id: n.toLowerCase(), name: n, coords: `2:${200 + i}:8`,
      cases: { pris: 100, max: n === 'Saguenaia' ? 178 : 120 },
      stock: { m: 1e5, c: 1e5, d: 1e5, at: JOUR }
    }));
    s.planets.forEach((p, i) => { Object.assign(p.b, { lab: labs[i], robot: 10, shipyard: 6 }); });
    Object.assign(s.tech, { irn: opts.irn == null ? 3 : opts.irn, computer: 10, hyper: 8, energy: 8, weapons: 13 });
    s.prio = opts.prio || [{ kind: 't', k: 'weapons', lvl: 14 }];
    s.host = 's1-fr.ogame.gameforge.com';
    if (opts.recherche) s.timers = [{ id: 't614', kind: 't', pid: 'poutinia', k: 'weapons', lvl: 14, end: opts.recherche }];
    let r;
    if (opts.regle) {
      r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
      opts.regle(r);
    }
    return loadApp(s, JOUR, VOULU, undefined, undefined, undefined, r);
  };
  const carte = g => g.constats().find(c => c.regle === 'RECH_VITESSE');
  const pas = ph => ph.pas.map(x => x.kind === 'irn' ? `irn ${x.lvl}` : `${x.pid} ${x.de}→${x.a}`);

  t('ENH-614 : rules.json porte la règle et ses réglages', () => {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8')).regles.find(x => x.id === 'RECH_VITESSE');
    assert.ok(r, 'règle RECH_VITESSE');
    assert.equal(r.niveau, 'conseil');
    assert.deepEqual(r.parametres, { gainMin: 15, niveauNouveauLabo: 10, dureeMinH: 0 });
  });

  t('ENH-614 : la somme des labos suit labEffectif', () => {
    const g = empire();
    const labs = g.S.planets.map(p => [p.id, p.b.lab || 0]);
    for (const requis of [0, 4, 11]) assert.equal(g.sommeLabos(labs, 'poutinia', 3, requis), g.labEffectif(requis), 'requis ' + requis);
  });

  t('ENH-614 : empire de Geoffrey, aucun niveau de labo ne passe devant l\'IRN 4 et son labo neuf', () => {
    const g = empire(), ph = g.phaseVitesse();
    assert.deepEqual(pas(ph), ['saguenaia 0→10', 'irn 4']);
    assert.equal(ph.avant, 43);
    assert.equal(ph.apres, 53);
    assert.ok(Math.abs(ph.gain - (1 - 44 / 54)) < 1e-9, String(ph.gain));
    // IRN 4 (1,92 M / 3,2 M / 1,28 M) et un labo de 0 à 10 (204,6 k / 409,2 k / 204,6 k)
    assert.deepEqual(ph.cout, [1920000 + 204600, 3200000 + 409200, 1280000 + 204600]);
    const c = carte(g);
    assert.ok(c, 'la carte sort à 18,5 %');
    assert.equal(c.pid, 'poutinia', 'une seule carte, sur le centre');
    assert.equal(g.constats().filter(x => x.regle === 'RECH_VITESSE').length, 1);
    assert.match(c.what, /−19 %\)$/, c.what); // 18,5 % arrondi
    assert.match(c.why, /Saguenaia/);
    assert.match(c.why, /43 → 53/);
  });

  t('ENH-614 : les niveaux de labo moins chers par point passent devant, chacun recalculé', () => {
    const g = empire({ labs: [12, 6, 6, 6, 0, 0, 0, 0, 0] }), ph = g.phaseVitesse();
    const l = pas(ph);
    // un labo 10→11 coûte 1,43 M par point, plus que l'IRN (1,2 M) : tout s'arrête à 10
    for (const id of ['erablis', 'tourtierion', 'tabarnakis']) {
      assert.ok(l.includes(`${id} 6→7`) && l.includes(`${id} 9→10`), l.join(', '));
      assert.ok(!l.includes(`${id} 10→11`), l.join(', '));
    }
    assert.equal(l[l.length - 1], 'irn 4');
    const prix = ph.pas.slice(0, -2).map(x => x.parPoint);
    assert.deepEqual(prix, prix.slice().sort((a, b) => a - b), 'du moins cher au plus cher');
  });

  t('ENH-614 : un labo hors du Réseau n\'est jamais compté', () => {
    // Le labo 3 de Saguenaia n'est pas relié (IRN 3 : 11, 10, 10) : 3→4 ne ferait rien gagner
    const g = empire({ labs: [12, 11, 10, 10, 3, 0, 0, 0, 0] }), ph = g.phaseVitesse();
    assert.ok(!ph.pas.some(x => x.kind === 'lab' && x.pid === 'saguenaia' && x.a < 10), pas(ph).join(', '));
    assert.ok(g.optionsVitesse().every(o => o.points > 0), 'aucune option sans gain');
  });

  t('ENH-614 : sous gainMin, la carte se tait', () => {
    const g = empire({ regle: r => { r.regles.find(x => x.id === 'RECH_VITESSE').parametres.gainMin = 30; } });
    assert.ok(!carte(g));
  });

  t('ENH-614 : pendant une recherche, la carte donne l\'heure du creux', () => {
    const fin = JOUR + 43 * 3600e3, g = empire({ recherche: fin }), c = carte(g);
    assert.ok(c, 'la carte reste');
    assert.ok(c.why.includes(g.formatTime(fin)), c.why);
  });

  t('ENH-614 : la carte mène à la page Recherche, case IRN', () => {
    const g = empire(), u = g.conseilUrl(carte(g));
    assert.match(u, /component=research/);
  });

  t('ENH-614 : la carte ne touche ni les priorités ni le plan', () => {
    const avec = empire(), sans = empire({ regle: r => { r.regles = r.regles.filter(x => x.id !== 'RECH_VITESSE'); } });
    const prio = JSON.stringify(avec.S.prio);
    avec.constats();
    assert.equal(JSON.stringify(avec.S.prio), prio);
    const acts = g => JSON.stringify(g.simulateDay().sessions.map(x => x.acts.map(a => a.what)));
    assert.equal(acts(avec), acts(sans));
  });
};
