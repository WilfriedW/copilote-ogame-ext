/* ENH-74 : Empire › Planètes se lit replié — le stock sur chaque ligne, et une
   carte de cible qui dit ce qu'elle posera. Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu, SOIR }) => {
  const POSE = (k, lvl) => s => { s.ui.pose = { k, lvl }; };
  const resume = g => { g.VIEWS.planets(); g.REFRESH.planets(); return g.html()['psum-0'] || ''; };

  t('ENH-74 : la ligne repliée montre le stock, pas la production', () => {
    const g = app(s => { s.planets[0].stock = { m: 123456, c: 65432, d: 4321, at: SOIR }; });
    const s = lu(resume(g)).replace(/<[^>]+>/g, '');
    const stock = lu(g.html()['pstk-0'] || '');
    assert.ok(stock && s.includes(stock), `le stock ${stock} dans ${s}`);
    const pr = g.production(g.S.planets[0]);
    assert.ok(!s.includes(g.fmtLigne(pr.m)), 'la production reste dans le détail : ' + s);
  });

  t('Empire : chaque ligne de planète porte la couleur de sa pastille', () => {
    const g = app();
    const h = lu(g.VIEWS.planets());
    g.S.planets.forEach((p, i) => assert.match(h, new RegExp(`<details class="card ligne" data-pi="${i}" style="--pc:var\\(--p${i % 6}\\)"`), p.name));
    assert.match(h, /<details class="card ligne"[^>]*>\s*<summary data-fold="pl:total"/, 'le total reste sans couleur');
  });

  t('ENH-74 : l\'infobulle date le relevé et dit que le stock est projeté', () => {
    const g = app();
    assert.match(lu(resume(g)), /title="Stock relevé à \d\d:\d\d, projeté à maintenant"/);
  });

  t('ENH-74 : un hangar presque plein se colore, au seuil de la règle', () => {
    const g = app(s => { s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; });
    const cap = g.production(g.S.planets[0]).cap;
    g.S.planets[0].stock = { m: Math.floor(cap[0] * 0.99), c: Math.floor(cap[1] * 0.93), d: Math.floor(cap[2] * 0.5), at: SOIR };
    const h = resume(g);
    assert.match(h, /<span class="st-bad">[^<]+<\/span> · <span class="st-warn">[^<]+<\/span> · [^<]+<\/span>$/, h);
  });

  t('ENH-74 : les seuils de couleur se lisent dans rules.json', () => {
    const g = app(s => { s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; });
    const cap = g.production(g.S.planets[0]).cap;
    g.S.planets[0].stock = { m: Math.floor(cap[0] * 0.93), c: 0, d: 0, at: SOIR };
    assert.equal(g.regle('RES_STORAGE_FULL').parametres.avertir, 0.9, 'le seuil vit dans la règle');
    assert.ok(/st-warn/.test(resume(g)), 'à 93 %, au-dessus de 90 %');
    g.S.settings.regles = Object.assign(g.S.settings.regles || {}, { RES_STORAGE_FULL: { p: { avertir: 0.95 } } });
    assert.ok(!/st-warn/.test(resume(g)), 'à 93 %, sous un avertissement réglé à 95 %');
  });

  t('ENH-74 : une planète jamais relevée ne montre pas un stock inventé', () => {
    const g = app(s => { s.planets[1].bNeuve = 1; });
    g.VIEWS.planets(); g.REFRESH.planets();
    const h = lu(g.html()['psum-1'] || '');
    assert.match(h, /title="Stock pas encore relevé"[^>]*>— · — · —</, h);
  });

  t('ENH-74 : la carte s\'appelle « Cible sur plusieurs planètes » et garde son repli', () => {
    const h = lu(app().poseBloc());
    assert.match(h, /<summary data-fold="pose" class="posesum">Cible sur plusieurs planètes/);
    assert.ok(!/Poser sur toutes les planètes/.test(h));
  });

  t('ENH-74 : sans niveau choisi, pas d\'indicateur, jamais « 0 planète »', () => {
    const h = lu(app(s => { s.ui.pose = { k: 'metal' }; }).poseBloc());
    const sum = h.slice(h.indexOf('<summary'), h.indexOf('</summary>'));
    assert.match(sum, /<span class="note"><\/span>$/, sum);
    assert.ok(!/0 planète/.test(sum), sum);
  });

  t('ENH-74 : bâtiment et niveau choisis, l\'indicateur nomme la cible et ses planètes', () => {
    const g = app(POSE('metal', 43));
    const h = lu(g.poseBloc());
    const sum = h.slice(h.indexOf('<summary'), h.indexOf('</summary>'));
    assert.match(sum, /<span class="note">Mine de métal 43 · 2 planètes<\/span>$/, sum);
  });

  t('ENH-74 : un niveau que toutes les planètes ont déjà ne donne pas « 0 planète »', () => {
    const h = lu(app(POSE('metal', 1)).poseBloc());
    const sum = h.slice(h.indexOf('<summary'), h.indexOf('</summary>'));
    assert.ok(!/planète/.test(sum.replace('Cible sur plusieurs planètes', '')), sum);
  });

  t('ENH-74 : des cibles déjà posées par la carte se comptent', () => {
    const g = app(s => { s.ui.pose = { k: 'metal' }; s.prio = [{ kind: 'b', pid: s.planets[0].id, k: 'metal', lvl: 50 }, { kind: 'b', pid: s.planets[1].id, k: 'metal', lvl: 50 }]; });
    const h = lu(g.poseBloc());
    const sum = h.slice(h.indexOf('<summary'), h.indexOf('</summary>'));
    assert.match(sum, /2 cibles posées/, sum);
  });
};

/* ENH-193 : une ligne « Total » sous les planètes, au format des lignes. */
module.exports.total = ({ t, assert, app, lu, SOIR }) => {
  const nombres = h => lu(h).replace(/<[^>]+>/g, '').split(' · ').map(x => +x.replace(/\D/g, ''));
  const rend = g => { g.VIEWS.planets(); g.REFRESH.planets(); return g.html(); };
  const LUNE = { gid: '901', nom: 'Lune', b: {}, bLu: 1, stock: { m: 1000, c: 2000, d: 3000, at: SOIR } };

  t('ENH-193 : la ligne Total additionne le stock des lignes', () => {
    const g = app();
    const h = rend(g);
    const tot = nombres(h['psum-total'] || '');
    const lignes = g.S.planets.map((_, i) => nombres(h['psum-' + i]));
    assert.deepEqual(tot, [0, 1, 2].map(j => lignes.reduce((a, l) => a + l[j], 0)), h['psum-total']);
    assert.match(lu(g.VIEWS.planets()), /<summary[^>]*><b>Total<\/b>/);
  });

  t('ENH-193 : la lune compte une fois, en plus des planètes', () => {
    const sans = nombres(rend(app())['psum-total']);
    const g = app(s => { s.planets[0].lune = JSON.parse(JSON.stringify(LUNE)); });
    const h = rend(g);
    assert.deepEqual(nombres(h['psum-0']), nombres(rend(app())['psum-0']), 'la ligne de la planète ne prend pas la lune');
    assert.deepEqual(nombres(h['psum-total']), [sans[0] + 1000, sans[1] + 2000, sans[2] + 3000]);
    assert.match(lu(h['ptot-lunes'] || ''), /Dont lunes :<\/b> 1\s000 · 2\s000 · 3\s000$/);
  });

  t('ENH-193 : une planète jamais relevée reste hors du total, et l\'infobulle le dit', () => {
    const g = app(s => { s.planets[1].bNeuve = 1; });
    const h = rend(g);
    assert.deepEqual(nombres(h['psum-total']), nombres(h['psum-0']));
    assert.match(lu(h['psum-total']), /title="[^"]*1 planète pas encore relevée/);
  });

  t('ENH-193 : une seule planète sans lune, pas de ligne Total', () => {
    const g = app(s => { s.planets.length = 1; });
    assert.ok(!/psum-total/.test(g.VIEWS.planets()));
  });

  t('ENH-193 : la flotte à quai de tout l\'empire, lune comprise', () => {
    const g = app(s => {
      s.planets[0].ships = { sc: 3 }; s.planets[1].ships = { sc: 2, lc: 1 };
      s.planets[0].lune = Object.assign(JSON.parse(JSON.stringify(LUNE)), { ships: { lc: 4 } });
    });
    const f = lu(rend(g)['ptot-flotte'] || '');
    assert.ok(f.includes(g.shipList({ sc: 5, lc: 5 })), f);
  });
};

/* Demande de Wilfried (2026-12-21) : « quand je regarde Empire je vois pas
   les lunes ». Le stock d'une lune n'était lisible qu'en ouvrant la planète
   puis son volet de lune ; la ligne repliée le montre à côté du sien. */
module.exports.luneLigne = ({ t, assert, app, lu, SOIR }) => {
  const rend = g => { g.VIEWS.planets(); g.REFRESH.planets(); return g.html(); };
  const LUNE = { gid: '901', nom: 'Lune', b: {}, bLu: 1, stock: { m: 20543500, c: 120000, d: 10892, at: SOIR } };

  t('Empire : la ligne repliée d\'une planète montre le stock de sa lune', () => {
    const g = app(s => { s.planets[0].lune = JSON.parse(JSON.stringify(LUNE)); });
    const html = lu(g.VIEWS.planets());
    assert.match(html, /<summary data-fold="pl:mere" class="plsum">[^]*?id="plune-0"[^]*?<\/summary>/, 'dans le résumé de la ligne');
    const h = lu(rend(g)['plune-0'] || '');
    assert.match(h, />☾ Lune 20\s543\s500 · 120\s000 · 10\s892</, 'le stock de la lune : ' + h);
    assert.match(h, /title="Stock de Lune de [^"]*, relevé à \d\d:\d\d/, 'l\'heure du relevé dans l\'infobulle : ' + h);
  });

  t('Empire : une planète sans lune ne montre rien de plus', () => {
    const g = app();
    assert.equal(lu(rend(g)['plune-0'] || ''), '');
  });
};
