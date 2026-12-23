/* ISS-166 : une file vide que rien ne paie sur place. Le reste de l'empire
   la remplit quand il le peut — un convoi critique dans Maintenant — et sinon
   le constat reste dans Alertes, un cran plus bas, en disant pourquoi.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['VIEWS', 'REFRESH', 'S', 'simulateDay', 'render', 'constats', 'publieCritiques', 'repondA'];
  /** La mère riche et pourvue de transporteurs ; la colonie, file vide, vise un
      chantier cher qu'elle mettrait des heures à payer seule. */
  const empire = (modifier, ext, rules) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; p.b.solar = 22; });
    s.slots = { fleet: [0, 8], at: SOIR }; s.syncAt = SOIR;
    const fin = SOIR + 3 * 3600e3;
    s.timers = [{ id: 'b1', kind: 'b', pid: 'mere', k: 'metal', lvl: 15, end: fin },
      { id: 't1', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: fin }];
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    Object.assign(s.planets[1].b, { metal: 20, crystal: 18, deut: 15, smetal: 5, scrystal: 5, sdeut: 5, robot: 8, shipyard: 6 });
    s.planets[0].stock = { m: 300000, c: 200000, d: 50000, at: SOIR };
    s.planets[0].ships = Object.assign({}, s.planets[0].ships, { lc: 50 });
    // un convoi d'essai sous le minimum de convoi (ENH-341) : plancher retiré
    Object.assign(s.settings, { convoiMin: 0, convoiCarburant: 1 });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W, null, ext, null, rules);
  };
  const fileVide = plan => plan.constats.find(c => c.regle === 'INST_QUEUE_EMPTY' && c.pid === 'colo');
  const remplir = plan => plan.sessions[0].acts.filter(a => a.titre === 'Remplir la file · Transporter');

  t('ISS-166 : l\'empire paie le chantier d\'une file vide : un convoi critique, et l\'alerte ne se répète pas', () => {
    const g = empire();
    const plan = g.simulateDay(), c = fileVide(plan), a = remplir(plan);
    assert.equal(a.length, 1, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.equal(a[0].dest, '1:142:6');
    assert.equal(a[0].remplit, 1, 'il répond pour la colonie, pas pour la mère d\'où il part');
    assert.ok(a[0].mission === 3 && a[0].res.some(x => x > 0), 'un transport, avec sa cargaison');
    assert.ok(c && c.servi, 'le convoi sert le constat');
    assert.equal(a[0].niveau, 'critique', 'et prend son niveau');
    assert.ok(!/File de construction vide sur Colonie/.test(lu(pagePlan(g).tout)), 'plus de doublon');
  });

  t('ISS-166 : sans transporteur, la file vide passe en Important et dit qu\'on ne peut pas faire plus', () => {
    const g = empire(s => { s.planets[0].ships = {}; });
    const plan = g.simulateDay(), c = fileVide(plan);
    assert.equal(remplir(plan).length, 0);
    assert.ok(c && !c.servi);
    assert.equal(c.niveau, 'important');
    assert.match(c.why, /Rien de payable, même avec le reste de l'empire : .+ vers .+\. Pas moyen de faire plus vite\./);
    const h = pagePlan(g);
    assert.match(h.section('Colonie', 'attente'), /class="note c-manque">manque/, 'ce qu\'elle attend se lit En attente');
    assert.ok(!/File de construction vide/.test(h.tout), 'plus d\'invitation à un chantier impayable');
  });

  t('ISS-166 : un convoi plus lent que la production seule ne part pas', () => {
    // un petit chantier que la colonie paie en quelques minutes
    const g = empire(s => { Object.assign(s.planets[1].b, { metal: 14, crystal: 12, deut: 0, smetal: 0, scrystal: 0, sdeut: 0, robot: 0, shipyard: 0 }); });
    const plan = g.simulateDay(), c = fileVide(plan);
    assert.equal(remplir(plan).length, 0, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.equal(c.niveau, 'important');
  });

  t('ISS-166 : le gain minimal du convoi se lit dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.regles.find(x => x.id === 'INST_QUEUE_EMPTY').parametres.gainMin = 24 * 60;
    const plan = empire(null, false, r).simulateDay();
    assert.equal(remplir(plan).length, 0, 'un jour de gain exigé : le vol ne rapproche pas assez');
    assert.equal(fileVide(plan).niveau, 'important');
  });

  t('ISS-166 : un convoi qui ne paierait qu\'une part ne part pas', () => {
    const g = empire(s => { s.planets[0].stock = { m: 40000, c: 200000, d: 50000, at: SOIR }; });
    const plan = g.simulateDay();
    assert.equal(remplir(plan).length, 0, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.equal(fileVide(plan).niveau, 'important');
  });

  t('ISS-166 : une priorité qui épargne garde le surplus de l\'empire', () => {
    const g = empire(s => { s.prio = [{ kind: 'b', pid: 'mere', k: 'metal', lvl: 30 }]; });
    const plan = g.simulateDay(), c = fileVide(plan);
    assert.equal(remplir(plan).length, 0);
    assert.equal(c.niveau, 'important');
    assert.match(c.why, /le reste de l'empire épargne pour ta priorité/);
  });

  t('ISS-166 : un rapatriement qui apporte de quoi payer remplit la file', () => {
    // la colonie bridée attire le surplus de la mère : ce vol paie déjà le chantier
    const g = empire(s => { s.planets[1].b = Object.assign({}, fixtureState().planets[1].b, { crystal: 12 }); s.planets[0].stock = { m: 5e6, c: 3e6, d: 1e6, at: SOIR }; });
    const plan = g.simulateDay(), c = fileVide(plan);
    const a = plan.sessions[0].acts.find(x => x.kind === 'transfer' && x.dest === '1:142:6');
    assert.ok(a, plan.sessions[0].acts.map(x => x.what).join(' | '));
    assert.equal(remplir(plan).length, 0, 'pas de second convoi');
    assert.equal(a.remplit, 1);
    assert.ok(c.servi && a.niveau === 'critique');
  });

  t('ISS-166 : seul le convoi de sa destination répond au constat', () => {
    const g = empire();
    const c = { repond: { kinds: ['b'], remplit: 'b' } };
    assert.ok(g.repondA(c, { kind: 'transfer', p: 0, remplit: 1, remplitKind: 'b' }, 1));
    assert.ok(!g.repondA(c, { kind: 'transfer', p: 1, remplit: 0, remplitKind: 'b' }, 1), 'pas celui qui part d\'ici');
    assert.ok(!g.repondA(c, { kind: 'transfer', p: 0, remplit: 1, remplitKind: 't' }, 1), 'pas celui du labo');
    assert.ok(!g.repondA({ repond: { kinds: ['t'], partout: true, remplit: 't' } }, { kind: 'transfer', p: 0, remplit: 1, remplitKind: 'b' }, 1));
  });

  t('ISS-166 : le badge ne compte pas une file vide baissée en Important', () => {
    const g = empire(s => { s.planets[0].ships = {}; }, true);
    g.render();
    const crit = g.constats().filter(c => c.niveau === 'critique');
    assert.ok(crit.some(c => c.regle === 'INST_QUEUE_EMPTY' && c.pid === 'colo'), 'préalable : critique sur les constats bruts');
    assert.equal(g.stored().critiques.n, crit.length - 1, 'le plan l\'a baissée');
    g.publieCritiques();
    assert.equal(g.stored().critiques.n, crit.length - 1, 'et la publication sans plan s\'en souvient');
  });

  t('ENH-705 : le convoi dit son but en deux mots, et quand la planète paierait seule', () => {
    const g = empire(), a = remplir(g.simulateDay())[0];
    const chantier = /^De quoi lancer (.+?) sur /.exec(a.why)[1].replace(/ \(prix.*/, '');
    assert.equal(a.but, 'Pour ' + chantier);
    assert.equal(a.detail[0][0], 'Payable sans envoi');
    assert.match(a.detail[0][1], /^(demain |[a-z]{5,8} |\d\d\/\d\d )?\d\d:\d\d$/, 'le jour en entier : ' + a.detail[0][1]);
    const carte = lu(pagePlan(g).section('Planète mère', 'afaire'));
    assert.ok(carte.includes(`${a.but} · arrive `), carte);
    assert.ok(!/dont la file est vide/.test(carte), 'la phrase ne se lit plus');
  });
};
