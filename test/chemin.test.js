/* ENH-444 : le prévisionnel des cibles, partie moteur. Le plan poussé sur
   plusieurs jours, et le chemin daté de chaque priorité qu'on y relit.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR }) => {
  const fs = require('fs'), path = require('path');
  const regles = prev => {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'rules.json'), 'utf8'));
    if (prev) r.previsionnel = Object.assign({}, r.previsionnel, prev);
    return r;
  };
  const WANT = ['simulateDay', 'simulePrevision', 'previsionnel', 'cheminDe', 'ensuiteDe', 'previsionnelReglages', 'S'];
  /** La colonie vise Robots 4 sans en avoir les moyens ; la mère, voisine, a de quoi livrer. */
  const scene = (modif, prev) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    const m = s.planets[0], c = s.planets[1];
    m.stock = { m: 400000, c: 300000, d: 100000, at: JOUR };
    Object.assign(m.b, { smetal: 6, scrystal: 6, sdeut: 5 });
    m.ships = Object.assign({}, m.ships, { lc: 60 });
    c.stock = { m: 500, c: 500, d: 0, at: JOUR };
    Object.assign(c.b, { smetal: 2, scrystal: 2, sdeut: 2 });
    s.prio = [{ kind: 'b', pid: c.id, k: 'robot', lvl: 4 }];
    s.day.interval = 30;
    s.settings.convoiMin = 1000;
    if (modif) modif(s);
    return loadApp(s, JOUR, WANT, undefined, undefined, undefined, regles(prev));
  };

  t('ENH-444 : rules.json règle le prévisionnel', () => {
    assert.deepEqual(regles().previsionnel, { heures: 72, tenuMinutes: 5 });
    assert.deepEqual(scene(null, { heures: 'x', tenuMinutes: 999 }).previsionnelReglages(), { heures: 72, tenuMinutes: 5 });
  });

  t('ENH-444 : 72 h à 30 min vont jusqu\'au bout, plus de plafond à 80 connexions', () => {
    const g = scene();
    const sess = g.simulePrevision().sessions;
    assert.ok(sess[sess.length - 1].T >= JOUR + 60 * 3600e3, 'dernière connexion à ' + ((sess[sess.length - 1].T - JOUR) / 3600e3) + ' h');
    const jour = g.simulateDay().sessions;
    assert.ok(jour[jour.length - 1].T <= JOUR + 24 * 3600e3, 'le plan du jour garde son horizon de 24 h');
  });

  t('ENH-444 : le prévisionnel ne change pas la connexion en cours du plan du jour', () => {
    const a = scene().simulateDay().sessions[0];
    const g = scene();
    const p = g.simulePrevision().sessions[0];
    assert.deepEqual(p.acts.map(x => x.what), g.simulateDay().sessions[0].acts.map(x => x.what));
    assert.deepEqual(a.acts.map(x => x.what), p.acts.map(x => x.what));
  });

  t('ENH-444 : le chemin d\'une cible livrée : convoi, lancement, fin', () => {
    /* Livrée niveau par niveau (2026-12-11) : Robots 3 coûte trop peu pour un
       convoi, la cible part de Robots 7 vers 8. */
    const { chemins } = scene(s => { s.planets[1].b.robot = 7; s.prio[0].lvl = 8; }).previsionnel();
    assert.equal(chemins.length, 1);
    const c = chemins[0];
    const types = c.etapes.filter(e => e.type !== 'hors').map(e => e.type);
    assert.ok(types.includes('convoi'), 'un convoi vers la colonie : ' + JSON.stringify(c.etapes.map(e => e.type + ' ' + e.quoi)));
    assert.ok(types.indexOf('convoi') < types.indexOf('lancer'), 'le convoi part avant le lancement');
    assert.equal(types[types.length - 1], 'cible');
    assert.ok(c.fin > JOUR && c.fin < JOUR + 72 * 3600e3, 'une heure de fin dans l\'horizon');
    const convoi = c.etapes.find(e => e.type === 'convoi');
    assert.equal(convoi.de, 0, 'le convoi part de la mère');
    assert.equal(c.etapes.filter(e => e.etat === 'prochaine').length, 1, 'une seule prochaine étape');
  });

  t('ENH-444 : une cible déjà en construction finit à la fin de son chantier', () => {
    const { chemins } = scene(s => {
      s.planets[1].b.robot = 3;
      s.timers = [{ kind: 'b', k: 'robot', lvl: 4, pid: 'colo', queue: 'building', end: JOUR + 2 * 3600e3, start: JOUR - 3600e3 }];
    }).previsionnel();
    const c = chemins[0];
    assert.equal(c.fin, JOUR + 2 * 3600e3);
    assert.deepEqual(c.etapes.map(e => e.type), ['lancer', 'cible']);
    assert.equal(c.etapes[0].etat, 'en cours');
  });

  t('ENH-444 : cheminDe range les étapes d\'un plan donné', () => {
    const g = scene();
    const N = JOUR, h = x => N + x * 3600e3;
    const plan = { now: N, busy: [], sessions: [
      { T: h(0), acts: [
        { kind: 'b', p: 1, k: 'smetal', lvl: 3, what: 'Hangar de métal 3', end: h(0.5), pour: ['prio:colo:smetal3'] },
        { kind: 'b', p: 1, k: 'solar', lvl: 7, what: 'Centrale électrique solaire 7', end: h(1) }
      ] },
      { T: h(1), acts: [{ kind: 'transfer', p: 0, dest: '1:142:6', what: 'Transporter vers Colonie', end: h(1.2), res: [1, 2, 3], pour: ['prio:colo:robot3'] },
        { kind: 'transfer', p: 0, dest: '1:142:6', what: 'Rapatrier autre chose', end: h(1.2), pour: ['t:astro4'] }] },
      { T: h(2), acts: [{ kind: 'b', p: 1, k: 'robot', lvl: 3, what: 'Usine de robots 3', end: h(3) }] },
      { T: h(4), acts: [{ kind: 'b', p: 1, k: 'robot', lvl: 4, what: 'Usine de robots 4', end: h(6) }, { kind: 'b', p: 0, k: 'metal', lvl: 15, what: 'Mine de métal 15', end: h(5) }] }
    ] };
    const [c] = g.cheminDe(plan, [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 4 }], g.S.planets);
    assert.deepEqual(c.etapes.map(e => e.type), ['prealable', 'hors', 'convoi', 'lancer', 'lancer', 'cible']);
    assert.equal(c.fin, h(6));
    assert.equal(c.etapes[0].etat, 'prochaine');
    const ensuite = g.ensuiteDe(plan, [c], t => t >= h(4) ? 'b' : 'a');
    assert.deepEqual(ensuite.map(j => [j.jour, j.items.map(i => i.quoi)]), [['a', ['Centrale électrique solaire 7']], ['b', ['Mine de métal 15']]]);
  });

  t('ENH-444 : une cible hors d\'atteinte n\'a pas de fin', () => {
    const g = scene();
    const [c] = g.cheminDe({ now: JOUR, busy: [], sessions: [] }, [{ kind: 'b', pid: 'colo', k: 'robot', lvl: 4 }], g.S.planets);
    assert.equal(c.fin, null);
    assert.deepEqual(c.etapes, []);
  });
};
