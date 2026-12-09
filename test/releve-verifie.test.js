/* ENH-428 : un relevé sur lequel compter. Chaque arrêt se juge sur la page
   lue pour sa planète, pas sur la dernière page vue par un onglet ; un arrêt
   muet est refait une fois ; le relevé finit sur un bilan, et ce qui manque
   garde le bouton rouge. Demande de Wilfried (2026-12-09) : « je veux être
   capable de compter sur lui à 100 % ». Lancé par test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'header', 'render', 'releveARelire', 'releveDemande', 'releveEtapes', 'releveManques', 'applyGame',
    'faitLeReleve', 'releveEnCours'];
  const MIN = 60e3;
  /** Des minuteries que le test déclenche lui-même. */
  const horloge = () => {
    const liste = [];
    return { liste,
      set: (fn, ms) => { liste.push({ fn, ms, on: true }); return liste.length; },
      clear: id => { if (liste[id - 1]) liste[id - 1].on = false; },
      /** Fait expirer le délai de l'arrêt en cours. */
      expire() { const m = liste.filter(x => x.on && x.ms >= 4000).pop(); if (m) { m.on = false; m.fn(); } return !!m; } };
  };
  const charge = (mod, h) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); p.def = 0; });
    if (mod) mod(s);
    if (h) s.__minuteries = h;
    const g = loadApp(s, SOIR, W, null, true);
    g.scans = () => g.sent().filter(m => m.type === 'scan');
    return g;
  };
  const attend = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
  /* Un relevé bloqué ne doit pas bloquer la suite des tests : sans cette
     borne, une promesse jamais tenue faisait sortir le lanceur sans bilan. */
  const auBout = async fin => {
    const r = await Promise.race([fin.then(() => 'fini'), attend().then(() => 'bloqué')]);
    assert.equal(r, 'fini', 'le relevé est allé au bout');
  };
  const lu = (g, extra) => g.applyGame(Object.assign({ planets: {}, timers: [], moves: [] }, extra));

  ta('ENH-428 : un arrêt lu par l\'onglet du relevé réussit, même si l\'onglet du joueur parle entre-temps', async () => {
    const g = charge();
    const fin = g.faitLeReleve(['supplies']);
    assert.equal(g.scans().length, 1);
    assert.match(g.scans()[0].url, /cp=101/);
    // l'onglet du joueur, sur une autre planète et une autre page, parle en dernier
    lu(g, { cur: '102', page: 'overview', lus: { '101|supplies': SOIR } });
    await attend();
    assert.equal(g.scans().length, 2, 'l\'arrêt suivant est parti');
    assert.match(g.scans()[1].url, /cp=102/);
    lu(g, { cur: '102', page: 'supplies', lus: { '101|supplies': SOIR, '102|supplies': SOIR } });
    await attend();
    lu(g, { cur: '101', page: 'overview', lus: { '101|overview': SOIR } });
    await auBout(fin);
    assert.deepEqual(g.S.releveBilan.manque, [], 'tout est relu');
  });

  ta('ENH-428 : un arrêt muet est refait une fois, puis figure au bilan', async () => {
    const h = horloge();
    const g = charge(null, h);
    const fin = g.faitLeReleve(['supplies']);
    // 101 ne répond pas
    h.expire(); await attend();
    // 102 répond
    lu(g, { lus: { '102|supplies': SOIR } }); await attend();
    const urls = g.scans().map(m => m.url);
    assert.equal(urls.length, 3, 'le nouvel essai est parti');
    assert.match(urls[2], /cp=101/, 'il refait l\'arrêt muet');
    h.expire(); await attend();           // encore muet
    lu(g, { lus: { '101|overview': SOIR } }); await attend();
    await auBout(fin);
    const b = g.S.releveBilan;
    assert.deepEqual(b.manque, [{ gid: '101', page: 'supplies', global: false }]);
    const ar = g.releveARelire();
    assert.equal(ar.sort, true, 'le bouton reste rouge');
    assert.deepEqual(g.releveDemande(), { arrets: b.manque }, 'le clic ne relit que ce qui manque');
    g.header();
    assert.match(g.el('majBtn').title, /Relevé incomplet : .*\(ressources\)/);
    assert.match(g.el('toast').textContent, /Relevé incomplet/);
  });

  ta('ENH-428 : un arrêt muet relu au nouvel essai ne manque pas', async () => {
    const h = horloge();
    const g = charge(null, h);
    const fin = g.faitLeReleve(['supplies']);
    h.expire(); await attend();
    lu(g, { lus: { '102|supplies': SOIR } }); await attend();
    lu(g, { lus: { '102|supplies': SOIR, '101|supplies': SOIR } }); await attend();
    lu(g, { lus: { '101|overview': SOIR } }); await attend();
    await auBout(fin);
    assert.deepEqual(g.S.releveBilan.manque, []);
    assert.match(g.el('toast').textContent, /tout est relu/);
  });

  t('ENH-428 : le bilan ne garde que le dernier essai de chaque arrêt', () => {
    const g = charge();
    const e = (gid, page, o) => Object.assign({ gid, page }, o);
    assert.deepEqual(g.releveManques([
      { e: e('101', 'supplies'), r: { muet: true } },
      { e: e('102', 'lfbuildings'), r: { muet: true } },
      { e: e('101', 'movement', { global: true }), r: { muet: true } },
      { e: e('101', 'supplies', { essai: 2 }), r: { muet: false } }
    ]), [{ gid: '102', page: 'lfbuildings', global: false }, { gid: '101', page: 'movement', global: true }]);
  });

  t('ENH-428 : une lecture après le bilan efface le manque ; le relevé ciblé ne passe que là', () => {
    const g = charge(s => {
      s.lfMenu = true;
      s.releveBilan = { at: SOIR - 10 * MIN, manque: [{ gid: '102', page: 'lfbuildings', global: false }] };
    });
    const ar = g.releveARelire();
    assert.equal(ar.sort, true);
    const etapes = g.releveEtapes(g.releveDemande());
    assert.deepEqual(etapes.map(x => x.gid + ' ' + x.page), ['102 lfbuildings']);
    g.S.lus = { '102|lfbuildings': SOIR - 5 * MIN };
    assert.equal(g.releveARelire().sort, false, 'relue depuis, par le joueur ou un relevé');
  });

  t('ENH-428 : le service worker note quand chaque page est lue, planète par planète', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'background.js'), 'utf8');
    assert.match(src, /\[s\.planetId \+ '\|' \+ s\.page\]: s\.at \|\| Date\.now\(\)/);
  });
};
