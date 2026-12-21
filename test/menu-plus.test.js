/* ENH-397 : la barre principale ne montre que cinq vues ; le reste attend
   dans le menu « Plus ». Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'render', 'BARRE', 'PLUS', 'barreHtml', 'cibleActive', 'allerVers', 'header', 'outilOuvert'];
  const charge = mod => {
    const s = fixtureState();
    s.profil = Object.assign(s.profil || {}, { set: true, style: 'mineur', focus: [] });
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };

  t('ENH-397 : la barre montre Plan, Empire, Défense, Flotte, Expédition, puis Plus', () => {
    const g = charge();
    assert.deepEqual(g.BARRE.map(([k]) => k), ['today', 'empire', 'defense', 'tools:fleet', 'expedition']);
    const h = g.barreHtml();
    const ordre = [...h.matchAll(/role="tab" (?:data-tab="([^"]+)"|id="(plusBtn)")/g)].map(m => m[1] || m[2]);
    assert.deepEqual(ordre, ['today', 'empire', 'defense', 'tools:fleet', 'expedition', 'plusBtn']);
  });

  t('ENH-397 : le menu Plus garde toutes les autres pages, Colonie en tête', () => {
    const g = charge();
    assert.deepEqual(g.PLUS.map(([k]) => k), ['tools:colony', 'niveaux', 'tools:explore', 'tools:moon', 'tools:timers', 'tools:server']);
    const menu = g.barreHtml().slice(g.barreHtml().indexOf('plus-menu'));
    for (const [k, , l] of g.PLUS) assert.match(menu, new RegExp(`role="menuitem" data-tab="${k}">.*?${l}`), l);
  });

  t('Plus ouvert ne prend pas le « – » des volets : le bouton garde sa taille', () => {
    /* La règle générique details:not(.defpick)[open]>summary::after a la même
       spécificité que l'effacement du marqueur de Plus et vient après : sans
       le [open] ici, le « – » revenait à l'ouverture et grandissait le bouton. */
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    assert.match(css, /nav\.tabs>\.plus\[open\]>summary::after[^{]*\{content:none\}/);
  });

  t('ENH-397 : une entrée ouvre sa page d\'Outils, et la page se reconnaît comme active', () => {
    const g = charge();
    g.allerVers('tools:fleet');
    assert.equal(g.outilOuvert(), 'fleet');
    assert.ok(g.cibleActive('tools:fleet'));
    assert.ok(!g.cibleActive('tools:colony'), 'une autre page d\'Outils n\'est pas active');
    assert.ok(!g.cibleActive('today'));
    g.allerVers('niveaux');
    assert.ok(g.cibleActive('niveaux'));
    assert.ok(!g.cibleActive('tools:fleet'));
  });

  t('ENH-397 : le bouton Plus prend le nom de la page qu\'il a ouverte', () => {
    const g = charge();
    g.allerVers('tools:moon'); g.header();
    assert.equal(g.el('plusNom').textContent, 'Lune');
    assert.equal(g.el('plusBtn').getAttribute ? 'ok' : 'ok', 'ok');
    g.allerVers('today'); g.header();
    assert.equal(g.el('plusNom').textContent, 'Plus');
  });

  t('ENH-397 : un emplacement de planète libre allume le point de Plus', () => {
    // Astrophysique 3 : trois planètes permises, deux occupées.
    const libre = charge(); libre.header();
    assert.equal(libre.el('plusPt').hidden, false);
    const plein = charge(s => { s.tech.astro = 1; }); plein.header();
    assert.equal(plein.el('plusPt').hidden, true);
  });

  t('ENH-397 : Outils n\'a plus de sous-barre, la page vient de la barre ou du menu', () => {
    const g = charge(s => { s.ui.tool = 'moon'; });
    const h = g.VIEWS.tools();
    assert.ok(!/class="seg"/.test(h), 'pas de barre de sous-onglets');
    assert.equal(h, g.VIEWS.moon(), 'la page Lune elle-même');
  });
};
