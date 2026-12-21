/* ENH-398 puis ENH-678 : ce que le plan attend, ce qui tourne et ce qui est
   mis de côté se lisent sans volet ni pastille. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['S', 'REFRESH', 'VIEWS', 'noListe', 'dailyMissions'];
  // des planètes à sec et un chantier sur chacune : les quatre vues ont de quoi se remplir
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock = { m: 0, c: 0, d: 0, at: SOIR }; });
    s.timers = (s.timers || []).concat(s.planets.map((p, i) => ({ id: 'tt' + i, kind: 'b', k: 'metal', lvl: (p.b.metal || 0) + 1, pid: p.id, end: SOIR + (i + 1) * 3600e3 })));
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };

  t('ENH-678 : ni volet ni pastille, chaque planète se lit d\'une traite', () => {
    const h = pagePlan(charge());
    assert.ok(!/data-fold="(attente|encours|refus)"|data-mfiltre|data-mvue/.test(h.tout));
    assert.ok(h.lignes.length > 1, 'préalable : plusieurs planètes');
    for (const l of h.lignes) {
      const k = [...l.matchAll(/data-sec="(\w+)"/g)].map(m => m[1]), ordre = ['afaire', 'attente', 'encours', 'soir', 'conseils'];
      assert.deepEqual(k, ordre.filter(x => k.includes(x)), 'les sections dans leur ordre');
      assert.ok(k.includes('encours'), 'son chantier sous elle : ' + k);
    }
    assert.match(h.partout('attente'), /<li class="wait">/, 'et ce que le plan attend');
  });

  t('ENH-398 : rien de côté, pas de carte Mis de côté', () => {
    const g = charge(); pagePlan(g);
    assert.equal(g.html().tdCote || '', '');
  });

  t('ENH-398 : Mis de côté dit combien et depuis quand', () => {
    const g = charge(s => { s.daily.no = { ['m:night:' + s.planets[0].id]: SOIR - 2.5 * 86400e3 }; });
    pagePlan(g);
    const h = lu(g.html().tdCote || '');
    assert.match(h, /Mis de côté <span class="note">1<\/span>/);
    assert.match(h, /depuis 2 j/);
    assert.match(h, /Le plan fait sans elles/);
  });
};
