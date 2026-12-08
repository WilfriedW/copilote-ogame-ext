/* ENH-398 : les trois volets du bas de Maintenant deviennent des vues de la
   même liste, choisies par une pastille. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'REFRESH', 'VIEWS', 'poseFiltreMaint', 'noListe', 'dailyMissions'];
  // des planètes à sec et un chantier sur chacune : les quatre vues ont de quoi se remplir
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock = { m: 0, c: 0, d: 0, at: SOIR }; });
    s.timers = (s.timers || []).concat(s.planets.map((p, i) => ({ id: 'tt' + i, kind: 'b', k: 'metal', lvl: (p.b.metal || 0) + 1, pid: p.id, end: SOIR + (i + 1) * 3600e3 })));
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const maintenant = g => { g.VIEWS.today(); g.REFRESH.today(); return lu(g.html().tdNow || ''); };
  const vue = (h, k) => { const m = h.match(new RegExp(`<div class="maint-vue" data-mvue="${k}"( hidden)?>`)); return m ? (m[1] ? 'cachée' : 'montrée') : 'absente'; };

  t('ENH-398 : plus de volet sous Maintenant, des pastilles à la place', () => {
    const h = maintenant(charge());
    assert.ok(!/data-fold="(attente|encours|refus)"/.test(h), 'plus de volet repliable');
    assert.match(h, /data-mfiltre="afaire" aria-pressed="true"[^>]*>À faire <b>\d+<\/b>/);
    assert.match(h, /data-mfiltre="attente" aria-pressed="false"[^>]*>En attente <b>[1-9]\d*<\/b>/);
    assert.match(h, /data-mfiltre="encours" aria-pressed="false"[^>]*>En cours <b>[1-9]\d*<\/b>/);
    assert.equal(vue(h, 'afaire'), 'montrée');
    assert.equal(vue(h, 'attente'), 'cachée');
    assert.equal(vue(h, 'encours'), 'cachée');
  });

  t('ENH-398 : rien de côté, pas de pastille De côté', () => {
    const h = maintenant(charge());
    assert.ok(!/data-mfiltre="cote"/.test(h));
    assert.equal(vue(h, 'cote'), 'absente');
  });

  t('ENH-398 : la pastille choisie reste choisie au dessin suivant', () => {
    const g = charge();
    g.poseFiltreMaint('attente');
    const h = maintenant(g);
    assert.match(h, /data-mfiltre="attente" aria-pressed="true"/);
    assert.equal(vue(h, 'attente'), 'montrée');
    assert.equal(vue(h, 'afaire'), 'cachée');
  });

  t('ENH-398 : une vue choisie qui se vide rend la main à À faire', () => {
    const g = charge();
    g.poseFiltreMaint('cote');
    const h = maintenant(g);
    assert.equal(vue(h, 'afaire'), 'montrée');
  });

  t('ENH-398 : De côté dit depuis quand, sans volet', () => {
    const g = charge(s => { s.daily.no = { ['m:night:' + s.planets[0].id]: SOIR - 2.5 * 86400e3 }; });
    g.poseFiltreMaint('cote');
    const h = maintenant(g);
    assert.match(h, /data-mfiltre="cote" aria-pressed="true"[^>]*>De côté <b>1<\/b>/);
    assert.equal(vue(h, 'cote'), 'montrée');
    const l = lu(g.noListe());
    assert.ok(!/<details/.test(l), 'plus de volet');
    assert.match(l, /depuis 2 j/);
    assert.match(l, /Le plan fait sans elles/);
  });
};
