/* ENH-475 : l'onglet Défense montre une planète à la fois, choisie sur une
   seule ligne ‹ planète ▾ › ; des points disent laquelle manque de défense.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'poseDefChoix'];
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const lignes = h => [...h.matchAll(/<details class="card ligne[^>]*>\s*<summary data-fold="def:([^"]+)"/g)].map(m => ({ id: m[1], ouvert: / open>/.test(m[0].split('<summary')[0]) }));
  const barre = h => h.slice(h.indexOf('<div class="defnav">'), h.indexOf('<div class="defnav-pts">'));
  const fleches = h => [...barre(h).matchAll(/class="defnav-ar" data-defpl="([^"]*)"/g)].map(m => m[1]);

  t('ENH-475 : une seule planète montrée, ouverte, avec ‹ › vers ses voisines', () => {
    const g = charge(), ps = g.S.planets;
    g.poseDefChoix(ps[0].id);
    const h = g.VIEWS.defense();
    assert.deepEqual(lignes(h).map(l => l.id), [ps[0].id], 'une seule ligne');
    assert.ok(lignes(h)[0].ouvert, 'ouverte');
    assert.match(barre(h), new RegExp(`<summary><span class="nm">${ps[0].name}</span>`), 'son nom sur la ligne');
    assert.deepEqual(fleches(h), [ps[ps.length - 1].id, ps[1].id], '‹ la précédente (en boucle), › la suivante');
    assert.ok(!h.includes('data-plier="def"'), 'pas de Tout ouvrir pour une ligne');
  });

  t('ENH-475 : la liste ▾ propose toutes les planètes, et « Toutes » rend la liste', () => {
    const g = charge(), ps = g.S.planets;
    g.poseDefChoix(ps[1].id);
    const h = g.VIEWS.defense();
    const opts = [...h.matchAll(/class="defnav-opt" data-defpl="([^"]*)" aria-pressed="(true|false)"/g)].map(m => [m[1], m[2] === 'true']);
    assert.deepEqual(opts, [['', false], ...ps.map(p => [p.id, p.id === ps[1].id])]);
    g.poseDefChoix('');
    const t2 = g.VIEWS.defense();
    assert.deepEqual(lignes(t2).map(l => l.id), ps.map(p => p.id), 'toutes les lignes');
    assert.ok(t2.includes('data-plier="def"'), 'Tout ouvrir / Tout fermer revient');
    assert.match(barre(t2), /<span class="nm">Toutes les planètes<\/span>/);
  });

  t('ENH-475 : jamais choisie, c\'est la planète ouverte dans le jeu', () => {
    const g = charge(s => { s.planets[1].gid = s.planets[1].gid || 4242; s.cur = s.planets[1].gid; });
    const h = g.VIEWS.defense(), id = g.S.planets[1].id;
    assert.match(h, new RegExp(`<div class="defnav-pts">[\\s\\S]*?data-defpl="${id}" class="on`), 'son point allumé');
    assert.deepEqual(lignes(h).map(l => l.id), [id]);
  });

  t('ENH-475 : un point par planète, cerclé quand le modèle n\'est pas tenu', () => {
    const g = charge(), h = g.VIEWS.defense();
    const pts = [...h.slice(h.indexOf('<div class="defnav-pts">')).matchAll(/data-defpl="([^"]+)" class="(on)?( ko)?"[^>]*title="([^"]*)"/g)];
    assert.equal(pts.length, g.S.planets.length);
    for (const m of pts) assert.ok(m[3] ? !/modèle tenu/.test(m[4]) : /modèle tenu/.test(m[4]), m[0]);
  });

  t('ENH-475 : un nom long finit en « … » sans élargir la ligne', () => {
    const g = charge(s => { s.planets[0].name = 'Poutinia Prime de la Grande Ourse'; });
    g.poseDefChoix(g.S.planets[0].id);
    assert.match(barre(g.VIEWS.defense()), /Poutinia Prime de la Grande Ourse/);
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    assert.match(css, /\.defnav\{display:grid;grid-template-columns:auto minmax\(0,1fr\) auto/, 'le milieu prend la place qui reste, pas plus');
    assert.match(css, /\.defnav \.nm\{[^}]*text-overflow:ellipsis/);
  });

  t('ENH-475 : sous le filtre de la météo, ni ligne de choix ni points', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'vues', 'defense.js'), 'utf8');
    assert.match(src, /meteoFiltre\(\) \? planetesEnOrdre\(\)\.filter\(p=>meteoVoit\(p\.id\)\)/);
  });
};
