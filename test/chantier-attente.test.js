/* ENH-599 : une file de bâtiments vide reçoit un chantier d'attente payé avec
   ce que rien n'attend, au lieu de « Choisis toi-même ». Choix de Wilfried :
   il ne retarde ni le chantier prévu ni les cibles de plus de 30 min
   (`retardMaxMin` de INST_QUEUE_EMPTY). Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  /** La mère a 1,5 M de métal et presque pas de cristal : son prochain
      chantier (Synthétiseur 13) attend le cristal. La colonie n'a rien. */
  const scene = (opts = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0];
    Object.assign(m.b, { metal: 20, crystal: 16, deut: 12, solar: 22, smetal: 6, scrystal: 6, sdeut: 6, robot: 8, shipyard: 4, lab: 6 });
    m.stock = { m: 1.5e6, c: opts.c || 20000, d: 20000, at: JOUR };
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: JOUR };
    if (opts.prio) s.prio = opts.prio;
    if (opts.modifier) opts.modifier(s);
    let r;
    if (opts.retard != null) {
      r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
      r.regles.find(x => x.id === 'INST_QUEUE_EMPTY').parametres.retardMaxMin = opts.retard;
    }
    return loadApp(s, JOUR, ['simulateDay', 'S'], undefined, undefined, undefined, r);
  };
  const attente = plan => plan.sessions[0].acts.find(a => a.kind === 'b' && a.p === 0 && a.attente);

  t('ENH-599 : rules.json règle le retard toléré d\'un chantier d\'attente', () => {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.equal(r.regles.find(x => x.id === 'INST_QUEUE_EMPTY').parametres.retardMaxMin, 30);
  });

  t('ENH-599 : file vide, le métal libre paie un chantier d\'attente qui sert le constat', () => {
    const plan = scene().simulateDay(), a = attente(plan);
    assert.ok(a, JSON.stringify(plan.sessions[0].acts.map(x => x.what)));
    assert.equal(a.what, 'Hangar de métal 7');
    assert.match(a.why, /^File vide en attendant Synthétiseur de deutérium 13 \(vers [^)]+\) : Hangar de métal 7 se paie avec ce que rien n'attend/, a.why);
    const c = plan.constats.find(x => x.regle === 'INST_QUEUE_EMPTY' && x.pid === 'mere');
    assert.ok(c && c.servi, 'la file vide a sa réponse');
  });

  t('ENH-599 : le chantier d\'attente ne retarde pas le chantier prévu au-delà du seuil', () => {
    // Synthétiseur 13 payable dans 2 h 30 ; Hangar 7 en prend 2 h 50 : 20 min de retard
    assert.ok(attente(scene({ c: 25000 }).simulateDay()), 'sous 30 min, il passe');
    assert.ok(!attente(scene({ c: 25000, retard: 10 }).simulateDay()), 'au-delà de 10 min réglées, plus rien');
  });

  t('ENH-599 : le métal se dépense pendant que le cristal retient la cible', () => {
    const a = attente(scene({ prio: [{ kind: 't', k: 'astro', lvl: 6 }] }).simulateDay());
    assert.ok(a && a.cost[1] === 0, 'un chantier tout en métal : ' + (a && a.what));
  });

  t('ENH-599 : rien ne part quand la ressource du chantier est celle qui retient une cible', () => {
    // Hangar de métal 12 de la colonie : 2 M de métal que l'empire n'a pas encore
    const plan = scene({ prio: [{ kind: 'b', pid: 'colo', k: 'smetal', lvl: 12 }], modifier: s => { s.planets[1].b.smetal = 11; } }).simulateDay();
    assert.ok(!attente(plan), JSON.stringify(plan.sessions[0].acts.map(x => x.what)));
  });
  /* ISS-613 : le jeu refuse toute montée de labo pendant une recherche, où
     que soit le labo ; et un labo qui n'entre pas dans le Réseau n'accélère rien. */
  const sceneLabo = (opts = {}) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    Object.assign(m.b, { metal: 20, crystal: 16, deut: 12, solar: 22, smetal: 6, scrystal: 6, sdeut: 6, robot: 8, shipyard: 4, lab: opts.lab || 6 });
    m.stock = { m: 1.5e6, c: opts.c || 20000, d: 20000, at: JOUR };
    c.stock = { m: opts.cm || 0, c: opts.cm || 0, d: opts.cm || 0, at: JOUR };
    s.daily = Object.assign({}, s.daily, { no: {} });
    for (const k of opts.non || []) s.daily.no['b:' + k] = 1;
    if (opts.recherche) s.timers = (s.timers || []).concat([{ id: 't613', kind: 't', pid: 'mere', k: 'computer', lvl: 3, end: JOUR + 43 * 3600e3 }]);
    if (opts.irn != null) s.tech.irn = opts.irn;
    return loadApp(s, JOUR, ['simulateDay', 'S']);
  };
  const laboAttente = plan => plan.sessions.flatMap(x => x.acts).filter(a => a.kind === 'b' && a.k === 'lab' && a.attente);
  const tout = plan => JSON.stringify(plan.sessions.flatMap(x => x.acts).map(a => a.what + '@' + a.p + (a.attente ? ' (attente)' : '')));

  t('ISS-613 : pendant une recherche, la file vide ne prend jamais un Laboratoire de recherche', () => {
    const plan = sceneLabo({ lab: 1, c: 21000, recherche: true, non: ['mere:smetal', 'mere:scrystal', 'mere:sdeut', 'mere:shipyard'] }).simulateDay();
    assert.deepEqual(laboAttente(plan).map(a => a.what), [], tout(plan));
  });

  const COLO_NON = ['shipyard', 'robot', 'metal', 'crystal', 'deut', 'solar', 'smetal', 'scrystal', 'sdeut', 'nanite', 'fusion'].map(k => 'colo:' + k);
  t('ISS-613 : un labo qui n\'entrerait pas dans le Réseau n\'est pas un chantier d\'attente', () => {
    const plan = sceneLabo({ cm: 200000, irn: 0, non: COLO_NON }).simulateDay();
    assert.deepEqual(laboAttente(plan).filter(a => a.p === 1).map(a => a.what), [], tout(plan));
  });

  t('ISS-613 : un labo que le Réseau relie reste un chantier d\'attente, hors recherche', () => {
    const plan = sceneLabo({ cm: 200000, irn: 1, non: COLO_NON }).simulateDay();
    const a = laboAttente(plan).find(x => x.p === 1);
    assert.ok(a, tout(plan));
    assert.match(a.why, /Il accélère la recherche/);
  });
};
