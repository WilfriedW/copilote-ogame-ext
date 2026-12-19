/* ISS-625 : l'horizon d'épargne d'une cible (ISS-555) se compte sur ce que
   l'empire réunit, pas sur la seule production de sa planète. Cas de
   Wilfried le 19/12 : Astrophysique 16 sur M 79 8, 3 M de cristal de
   manque, plus de 24 h de production locale ; la cible ne gardait rien et
   les cases de forme de vie mangeaient ce que les convois apportaient.
   Lancé par test/run.js. */
module.exports = ({ t, assert, app, SOIR }) => {
  // Plasma 5 : 32 000 métal, 64 000 cristal, 16 000 deutérium.
  const plasma = (cColo) => s => {
    s.tech.energy = 8; s.tech.laser = 10; s.tech.ion = 5; s.tech.plasma = 4;
    s.planets[0].stock.c = 40000;
    s.planets[1].stock.c = cColo;
    s.prio = [{ kind: 't', k: 'plasma', lvl: 5 }];
  };
  const retenus = (g) => {
    const s0 = g.simulateDay().sessions[0];
    const goal = s0.goals.find(x => x.label === 'Technologie Plasma 5');
    return { h: goal && (goal.deadline - SOIR) / 3600e3, held: s0.waits.filter(w => /Plasma 5/.test(w.heldBy || '')).map(w => w.what) };
  };

  t('ISS-625 : l\'empire réunit la cible dans l\'horizon, sa planète garde même si elle seule mettrait plus de 24 h', () => {
    const r = retenus(app(plasma(1e6)));
    assert.ok(r.h > 24, 'préalable : échéance locale au-delà de 24 h (' + r.h + ')');
    assert.ok(r.held.length, 'la cible retient les chantiers de sa planète');
  });

  t('ISS-625 : l\'empire non plus ne la réunit pas dans l\'horizon, rien n\'est gardé (ISS-555)', () => {
    const r = retenus(app(plasma(0)));
    assert.ok(r.h > 24, 'préalable : échéance au-delà de 24 h (' + r.h + ')');
    assert.deepEqual(r.held, []);
  });
};
