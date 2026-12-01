/* ISS-309 : le jeu refuse toute case de forme de vie de la planète tant que son
   Usine de nanites monte. Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR, CASE_OK, vieSur, premierLf, avant143 }) => {
  const FIN = SOIR + 2 * 3600e3;
  const nanites = s => {
    const p = s.planets[0];
    s.timers = (s.timers || []).concat([{ id: 'nan', kind: 'b', k: 'nanite', pid: p.id, lvl: (p.b.nanite || 0) + 1, end: FIN, done: false }]);
  };
  const avecNanites = () => vieSur({ 11101: CASE_OK }, nanites);
  const lfAvant = (plan, fin) => plan.sessions.filter(x => x.T < fin).flatMap(x => x.acts).filter(a => a.kind === 'lf' && a.p === 0);

  t('ISS-309 : l\'infobulle « usine de nanites en chantier » se lit busy, qui n\'est pas un mur', () => {
    const g = app();
    assert.equal(g.lfState('Ferme biosphérique\nL`usine de nanites est en chantier'), 'busy');
    assert.equal(g.lfState("Ferme biosphérique<br>L'usine de nanites est en chantier"), 'busy');
    assert.ok(!g.lfBloquee({ state: 'busy' }), 'la case redevient possible à la fin de la montée');
  });

  t('ISS-309 : sans nanites, la case sort (témoin)', avant143(() => {
    assert.ok(premierLf(vieSur({ 11101: CASE_OK })), 'la case payable est proposée');
  }));

  t('ISS-309 : nanites en chantier, aucune case de forme de vie avant la fin, une attente à l\'heure de fin', avant143(() => {
    const g = avecNanites(), plan = g.simulateDay();
    assert.deepEqual(lfAvant(plan, FIN).map(a => a.what), [], 'pas de « Lancé » pendant la montée');
    const w = plan.sessions[0].waits.find(x => x.kind === 'lf' && /Secteur résidentiel 25/.test(x.what));
    assert.ok(w, 'une attente à la place');
    assert.ok(w.what.endsWith(`: nanites en chantier jusqu'à ${g.formatTime(FIN)}`), w.what);
    assert.ok(Math.abs(w.eta - (FIN - plan.sessions[0].T) / 1000) < 1, 'l\'attente tombe à la fin des nanites : ' + w.eta);
  }));

  t('ISS-309 : la case revient d\'elle-même après la fin des nanites', avant143(() => {
    const plan = avecNanites().simulateDay();
    assert.ok(plan.sessions.filter(x => x.T >= FIN).flatMap(x => x.acts).some(a => a.kind === 'lf' && a.p === 0),
      'une session après la montée la propose');
  }));

  t('ISS-309 : la carte garde le pourquoi de la case et y ajoute l\'heure des nanites', avant143(() => {
    const g = avecNanites();
    const plan = g.simulateDay(), w = plan.sessions[0].waits.find(x => x.kind === 'lf');
    const c = g.lfCandidates(g.S.planets[0], 'lfbuilding')[0];
    assert.ok(c.why, 'préalable : la case a son pourquoi');
    assert.equal(w.why, `${c.why} — disponible à ${g.formatTime(FIN)} (nanites en chantier)`);
  }));

  t('ISS-309 : la tournée de la page Formes de vie tient la file jusqu\'à la fin des nanites', () => {
    const g = app(s => { s.planets[0].gid = '101'; nanites(s); });
    const e = g.tourData()['101'];
    assert.equal(e.lfq, FIN, 'la planète passe en « file », pas « prête »');
    assert.equal(e.lfn, FIN);
    assert.equal(app(s => { s.planets[0].gid = '101'; }).tourData()['101'].lfq, 0, 'témoin : file libre sans nanites');
  });
};
