/* ENH-397, ENH-740 : la barre principale ne montre que les pages qui servent,
   Colonie quand une place de planète est libre ; Serveur et les pages jamais
   ouvertes vivent dans les Réglages. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'VIEWS', 'render', 'tab', 'BARRE', 'PAGES_RANGEES', 'barreHtml', 'cibleActive', 'allerVers', 'header', 'outilOuvert', 'renvoiCible'];
  const charge = (mod, api) => {
    const s = fixtureState();
    s.profil = Object.assign(s.profil || {}, { set: true, style: 'mineur', focus: [] });
    if (mod) mod(s);
    return loadApp(s, SOIR, W, api);
  };
  // Astrophysique 3 : trois planètes permises, deux occupées. Astrophysique 1 : plein.
  const PLEIN = s => { s.tech.astro = 1; };

  t('ENH-740 : la barre montre Plan, Empire, Défense, Flotte, Expédition, Cibles, puis Colonie ; plus de menu', () => {
    const g = charge(), h = g.barreHtml();
    const ordre = [...h.matchAll(/<button role="tab" data-tab="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ordre, ['today', 'empire', 'defense', 'tools:fleet', 'expedition', 'niveaux', 'tools:colony']);
    assert.match(h, /data-tab="niveaux" title="Recherche \/ Cibles">.*?Cibles/);
    assert.ok(!/<details|role="menu"/.test(h), 'plus de menu à trois points');
    for (const k of ['tools:explore', 'tools:moon', 'tools:timers', 'tools:server']) assert.ok(!h.includes(k), k);
  });

  t('ENH-740 : Colonie n\'apparaît que lorsqu\'une place de planète est libre, et dit combien', () => {
    const libre = charge(); libre.header();
    assert.equal(libre.el('coloTab').hidden, false);
    assert.equal(libre.el('coloN').textContent, '1');
    assert.equal(libre.el('coloN').title, '1 emplacement de planète libre');
    const plein = charge(PLEIN); plein.header();
    assert.equal(plein.el('coloTab').hidden, true);
    assert.equal(plein.el('coloN').hidden, true);
    assert.match(plein.barreHtml(), /id="coloTab" hidden/, 'cachée avant le premier calcul');
  });

  t('ENH-740 : un renvoi vers Colonie la montre tant que sa page est ouverte', () => {
    const g = charge(PLEIN);
    g.allerVers(g.renvoiCible('Outils', 'Colonie')); g.header();
    assert.equal(g.el('coloTab').hidden, false);
    assert.equal(g.el('coloN').hidden, true, 'sans compteur : rien n\'est libre');
    g.allerVers('today'); g.header();
    assert.equal(g.el('coloTab').hidden, true);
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

  t('ENH-397 : Outils n\'a plus de sous-barre, la page vient de la barre ou des Réglages', () => {
    const g = charge(s => { s.ui.tool = 'moon'; });
    const h = g.VIEWS.tools();
    assert.ok(!/class="seg"/.test(h), 'pas de barre de sous-onglets');
    assert.equal(h, g.VIEWS.moon(), 'la page Lune elle-même');
  });

  t('ENH-740 : Réglages › Données ouvre Pillage, Lune et Minuteurs', () => {
    const g = charge(), h = g.VIEWS.settings();
    assert.deepEqual(g.PAGES_RANGEES.map(([k]) => k), ['tools:explore', 'tools:moon', 'tools:timers']);
    for (const [k, , l] of g.PAGES_RANGEES) {
      assert.match(h, new RegExp(`data-goto="${k}">.*?${l}</button>`), l);
      g.allerVers(k);
      assert.ok(g.cibleActive(k), l + ' s\'ouvre');
    }
  });

  t('ENH-740 : Réglages › Données porte les paramètres du serveur', () => {
    const api = { server: { name: 'Celestia', number: 284, galaxies: 5, speed: 8 }, at: { server: SOIR } };
    const g = charge(null, api), h = g.VIEWS.settings();
    const carte = h.slice(h.indexOf('data-fold="reg:serveur"'), h.indexOf('data-fold="reg:pages"'));
    assert.match(carte, /Celestia/);
    assert.match(carte, /×8/);
    assert.equal(g.renvoiCible('Outils', 'Serveur'), 'settings:donnees', 'l\'ancien nom mène à la carte');
  });

  t('ENH-740 : le panneau rouvert sur une page hors de la barre revient sur Plan', () => {
    const rouvre = tool => charge(s => { s.ui.tool = tool; s.__tab = 'tools'; }).tab;
    for (const k of ['moon', 'timers', 'explore', 'server']) assert.equal(rouvre(k), 'today', k);
    assert.equal(rouvre('fleet'), 'tools', 'Flotte est dans la barre');
  });
};
