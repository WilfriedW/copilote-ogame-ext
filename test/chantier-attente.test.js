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
};
