/* ENH-445 : l'onglet Prévu, qui montre le chemin daté de chaque cible.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, lu }) => {
  const W = ['S', 'VIEWS', 'REFRESH', 'CARTES', 'RESUMES', 'prevuHtml', 'carteChoisie', 'previsionnel'];
  /** La colonie vise Robots 4 ; la mère, voisine, a de quoi livrer. */
  const scene = (modif, win) => {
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
    s.profil = Object.assign(s.profil || {}, { set: true });
    if (win) s.__win = win;
    if (modif) modif(s);
    return loadApp(s, JOUR, W);
  };

  t('ENH-678 : Prévu ouvre Recherche / Cibles, seulement quand une cible existe', () => {
    const g = scene(), h = g.VIEWS.niveaux();
    assert.ok(h.includes('id="tdPrevu"'), 'une cible : la carte est là');
    assert.ok(!g.VIEWS.today().includes('tdPrevu'), 'plus dans Plan');
    assert.ok(!scene(s => { s.prio = []; }).VIEWS.niveaux().includes('id="tdPrevu"'), 'sans cible, pas de carte');
  });

  t('ENH-445 : la frise d\'une cible, du convoi à la fin', () => {
    // livrée niveau par niveau (2026-12-11) : un niveau qui vaut un convoi
    const h = lu(scene(s => { s.planets[1].b.robot = 7; s.prio[0].lvl = 8; }).prevuHtml());
    assert.match(h, /Robots 8/);
    assert.match(h, /<ol class="chemin">/);
    assert.match(h, /<span class="tag">Convoi<\/span>/);
    assert.match(h, /<span class="tag">Lancer<\/span>/);
    assert.match(h, /<li class="fin">.*<span class="tag">Cible<\/span>Usine de robots 8 atteinte/s);
    assert.match(h, /class="etat ok">prête /, 'l\'heure de fin dans la pastille');
    assert.ok(h.indexOf('Convoi') < h.indexOf('Lancer'), 'le convoi d\'abord');
    assert.match(h, /les expéditions n'y comptent pas/);
  });

  t('ENH-445 : le prévisionnel ne se dessine que sur sa page', () => {
    const g = scene();
    g.VIEWS.today(); g.REFRESH.today();
    assert.equal(g.html().tdPrevu || '', '', 'Plan affiché : rien calculé');
    g.VIEWS.niveaux(); g.REFRESH.niveaux();
    assert.match(lu(g.html().tdPrevu || ''), /<ol class="chemin">/, 'Recherche / Cibles affiché : dessiné');
    assert.match(lu(g.html().tdPrevu || ''), /Robots 4/);
  });

  t('Ensuite : une ligne par planète, un chantier une fois en plage de niveaux', () => {
    const g = scene();
    const h = lu(g.prevuHtml());
    const e = h.slice(h.indexOf('class="ensuite"'));
    assert.ok(e.length > 20, 'Ensuite a du contenu');
    const lignes = e.split('<div><span class="j">').slice(1).map(l => l.slice(0, l.indexOf('</span>')));
    assert.equal(new Set(lignes).size, lignes.length, 'une planète n\'a qu\'une ligne : ' + lignes.join(', '));
    for (const l of e.split('<div><span class="j">').slice(1)) {
      const noms = (l.split('</span><span>')[1] || '').split(' · ').map(x => x.replace(/\s+\d+(→\d+)?(<.*)?$/s, ''));
      assert.equal(new Set(noms).size, noms.length, 'un chantier n\'apparaît qu\'une fois par planète : ' + noms.join(', '));
    }
    assert.ok(!/Centrale électrique solaire \d/.test(e), 'les noms courts');
  });
};
