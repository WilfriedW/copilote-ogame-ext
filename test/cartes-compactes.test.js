/* Demande de Wilfried (2026-12-02) : des cartes plus compactes, partout
   repliables, les boutons Tout ouvrir / Tout fermer sur la ligne des filtres,
   les explications dans un ⓘ et la couleur des planètes. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const fs = require('fs'), path = require('path');
  const lit = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const W = ['S', 'VIEWS', 'REFRESH', 'conseilsHtml', 'simulateDay', 'carteDetails', 'poseBloc'];
  const charge = modifier => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const avantCorps = (h, cle) => h.slice(h.indexOf(`data-fold="${cle}"`), h.indexOf('</summary>', h.indexOf(`data-fold="${cle}"`)));

  t('Conseils : les filtres sur la ligne de Tout ouvrir / Tout fermer, la carte se replie', () => {
    const g = charge(s => { s.planets.forEach(p => { p.stock = { m: 9e9, c: 9e9, d: 9e9, at: SOIR }; }); });
    const h = g.conseilsHtml(g.simulateDay());
    assert.ok(h, 'préalable : des conseils');
    assert.match(h, /<details class="card pliable"[^>]*><summary data-fold="alertes">/);
    const barre = h.slice(h.indexOf('<div class="row plier-tout">'));
    assert.ok(barre.indexOf('data-cf="domaine"') >= 0 && barre.indexOf('data-cf="domaine"') < barre.indexOf('</div>'), 'les filtres dans la barre');
    assert.equal((h.match(/data-cf="domaine"/g) || []).length, 1, 'une seule fois');
  });

  t('Cibles par planète : couleur des planètes, aide dans un ⓘ, cases sur une ligne', () => {
    const g = charge();
    const h = lu(g.VIEWS.niveaux());
    assert.ok(!/<p class="note mt-2">Le niveau relevé à gauche/.test(h), 'plus de paragraphe');
    assert.match(avantCorps(h, 'ciblesPl'), /class="infob"[\s\S]*Le niveau relevé à gauche/, 'dans le ⓘ du titre');
    const id = g.S.planets[0].id;
    assert.match(h, new RegExp(`<details class="card ligne pl-onglet cibles" style="--pc:var\\(--p\\d+\\)"[^>]*>\\s*<summary data-fold="cib:${id}"`), 'ligne à la couleur de la planète');
    assert.match(h, /<details class="card pliable"[^>]*><summary data-fold="ciblesPl">/);
    const css = lit('panel.css');
    assert.match(css, /\.cibles \.grid\.tight>label\.f\{flex-direction:row/, 'une case par ligne');
    assert.match(css, /\.cibles \.lv input\[readonly\]\{[^}]*border:0/, 'le niveau relevé en simple texte');
  });

  t('Cible sur plusieurs planètes : chaque nom à la couleur de sa planète, aide dans un ⓘ', () => {
    const g = charge();
    const h = lu(g.poseBloc());
    assert.equal((h.match(/class="pl-nom" style="--pc:var\(--p\d+\)"/g) || []).length, g.S.planets.length);
    assert.ok(!/<p class="note mt-2">Le même niveau visé/.test(h), 'plus de paragraphe');
    assert.match(avantCorps(h, 'pose'), /class="infob"/);
    assert.match(lit('panel.css'), /\.pl-nom\[style\*="--pc"\]>b\{color:var\(--pc\)\}/);
  });

  t('Modèle de défense : l\'explication et la source passent dans le ⓘ du titre', () => {
    const g = charge();
    const h = lu(g.VIEWS.defense());
    const tete = avantCorps(h, 'def:modele'), corps = h.slice(h.indexOf('</summary>', h.indexOf('data-fold="def:modele"')));
    assert.match(tete, /class="infob"[\s\S]*Le modèle donne la proportion/);
    assert.ok(!/Le modèle donne la proportion/.test(corps.slice(0, corps.indexOf('</details>'))), 'plus dans la carte');
    if (!/Ton propre ratio/.test(h)) {
      assert.match(tete, /Defense Build Strategies<\/a>/, 'la source dans la bulle');
      assert.ok(!/Defense Build Strategies/.test(corps.slice(0, corps.indexOf('</details>'))), 'plus en bas de carte');
    }
    assert.match(lit('src/vues/evenements.js'), /closest\('\.infob'\) && !e\.target\.closest\('a\[href\]'\)/, 'le lien de la bulle reste un lien');
  });

  t('en onglets, un volet pliable un cran plus bas n\'est plus tenu ouvert', () => {
    const g = charge();
    const el = (tag, cls, kid) => ({ tagName: tag, classList: { contains: c => cls.split(' ').includes(c) }, firstElementChild: kid || null });
    assert.equal(g.carteDetails(el('DIV', 'carte', el('DIV', '', el('DETAILS', 'card pliable')))), null);
  });
};
