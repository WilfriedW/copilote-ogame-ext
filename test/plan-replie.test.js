/* ISS-684, retour de Wilfried (2026-12-22) sur la page Plan : une épave prise
   pour une construction, des sections à replier, et un chantier en cours qui
   mène à sa page du jeu. Lancé par test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR, lu, runPage, chargeWorker }) => {
  const pagePlan = require('./page-lue');
  const H = 3600e3, HOTE = 's1-fr.ogame.gameforge.com';
  const charge = mod => {
    const s = fixtureState();
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = p.gid || String(1001 + i); });
    s.host = HOTE;
    if (mod) mod(s);
    return loadApp(s, SOIR, ['S', 'VIEWS', 'REFRESH', 'uiNote', 'enCoursUrl', 'simulateDay']);
  };

  /* ---------- ce qui n'est pas un chantier ---------- */
  const FIN = Math.round(Date.now() / 1000) + 3 * 86400;
  /* Un compte à rebours tel que la page le pose : dans une file, dans une case, ou nulle part. */
  const compte = ({ file = null, case: c = null, titre = 'Bâtiment' } = {}) => {
    const box = file && { id: file, querySelector: s => (s.startsWith('th') ? { textContent: titre } : null) };
    return { dataset: { end: String(FIN) },
      closest: s => (s.startsWith('[id^=') ? box : s === '[data-technology]' ? c && { dataset: { technology: c } } : null) };
  };
  const minuteurs = comptes => {
    const r = runPage({ skin: null, comptes, search: '?page=ingame&component=overview' });
    return r.envois().find(m => m.type === 'snapshot').data.timers;
  };
  t('Plan : le compte à rebours d\'une épave n\'est pas une construction', () => {
    assert.deepEqual(minuteurs([compte()]), []);
  });
  t('Plan : un chantier dans sa file ou dans sa case se lit toujours', () => {
    const [f] = minuteurs([compte({ file: 'productionboxbuildingcomponent' })]), [c] = minuteurs([compte({ case: '3' })]);
    assert.equal(f && f.label, 'Bâtiment', 'une file sans case garde son titre');
    assert.equal(c && c.techId, '3');
  });
  ta('Plan : une épave gardée par une version d\'avant s\'efface à la page suivante, pas les vrais chantiers', async () => {
    let garde = null; const efface = [], w = chargeWorker({ get: async () => ({ game: garde }), set: async o => { garde = o.game || garde; } }, { clear: k => efface.push(k) }), now = Date.now();
    const epave = { end: FIN, techId: null, type: 'building', label: 'Construction', planetId: '1001' };
    const vrai = { end: FIN - 900, techId: null, type: 'building', label: 'Bâtiment', planetId: '1001' };
    const mine = { end: FIN - 9000, techId: '1', type: 'building', label: 'Mine de métal', planetId: '1002' };
    garde = { planets: {}, timers: [epave, vrai, mine] };
    await w.merge({ planetId: '1002', planetType: 'planet', page: 'supplies', ships: {}, at: now, planets: [{ id: '1002' }], timers: [] });
    assert.deepEqual(garde.timers.map(x => x.label).sort(), ['Bâtiment', 'Mine de métal']);
    assert.deepEqual(efface.filter(k => k.startsWith('tm|')), ['tm|building|1001|' + FIN], 'son rappel ne sonnera pas');
  });

  /* ---------- les sections repliées ---------- */
  /* La Colonie, trop pauvre pour la suite, attend. */
  const enCours = s => { s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.timers = [{ id: 'g1', game: true, kind: 'b', k: 'metal', lvl: s.planets[0].b.metal + 1, pid: s.planets[0].id, queue: 'building', end: SOIR + H, done: false }]; };
  const replie = h => /<details class="volet plan-rep">/.test(h), ouverte = h => /<details class="volet plan-rep" open>/.test(h);
  t('Plan : En attente, Ce soir et Conseils arrivent repliées, leur nombre visible', () => {
    const p = pagePlan(charge(enCours)), vues = [];
    for (const k of ['attente', 'soir', 'conseils']) for (const l of p.lignes) {
      const m = l.split(/(?=<div class="plan-sec")/).find(x => x.startsWith(`<div class="plan-sec" data-sec="${k}"`));
      if (!m) continue;
      vues.push(k);
      assert.ok(replie(m), k + ' est dépliée');
      const n = +/<summary class="plan-t"[^>]*>[^<]*<span[^>]*>(\d+)</.exec(m)[1];
      assert.equal(n, (m.match(/<li /g) || []).length, k + ' annonce son nombre');
    }
    assert.ok(vues.includes('attente'), 'le décor a une attente : ' + vues);
  });
  t('Plan : À faire et En cours restent ouvertes', () => {
    const p = pagePlan(charge(enCours));
    assert.ok(p.partout('encours').includes('Mine de métal'));
    for (const k of ['afaire', 'encours']) assert.doesNotMatch(p.partout(k), /plan-rep/, k);
  });
  t('Plan : une section dépliée le reste, sur sa planète seulement', () => {
    const g = charge(s => { enCours(s); s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; }), avant = pagePlan(g), noms = g.S.planets.filter(p => avant.section(p.name, 'attente'));
    assert.ok(noms.length > 1, 'le décor : deux planètes attendent');
    g.uiNote(`sec:attente:${noms[0].id}`, true);
    const p = pagePlan(g);
    assert.ok(ouverte(p.section(noms[0].name, 'attente')));
    for (const q of noms.slice(1)) assert.ok(replie(p.section(q.name, 'attente')), q.name);
  });
  t('Plan : repliée, une section dit quand elle porte un critique', () => {
    const { sectionsHtml } = loadApp(fixtureState(), SOIR, ['sectionsHtml']);
    for (const k of ['attente', 'soir', 'conseils']) assert.ok(replie(sectionsHtml({ [k]: [{ html: '<li></li>' }] })), k);
    assert.match(sectionsHtml({ conseils: [{ html: '<li></li>', crit: true }] }), /<span class="crit">1</);
    assert.doesNotMatch(sectionsHtml({ conseils: [{ html: '<li></li>' }] }), /class="crit"/);
  });

  /* ---------- le chantier en cours mène à sa page ---------- */
  t('Plan : un chantier en cours ouvre sa page du jeu, sur sa planète, sa case ouverte', () => {
    const g = charge(enCours), h = lu(pagePlan(g).partout('encours'));
    const url = /data-go="([^"]+)"/.exec(h)[1];
    assert.equal(url, `https://${HOTE}/game/index.php?page=ingame&component=supplies&cp=${g.S.planets[0].gid}&openTech=1`);
  });
  t('Plan : chaque file mène à la bonne page', () => {
    const { enCoursUrl: u } = charge(), page = x => (x ? /component=(\w+)/.exec(x)[1] + (/openTech=(\d+)/.exec(x) || ['', ''])[1] : x);
    assert.equal(page(u({ q: 'Bâtiment · A', kind: 'b', k: 'robot', p: 0 })), 'facilities14');
    assert.equal(page(u({ q: 'Recherche · A', kind: 't', k: 'astro', p: 0 })), 'research124');
    assert.equal(page(u({ q: 'Forme de vie · A', kind: 'lf', queue: 'lfbuilding', id: 12102, p: 0 })), 'lfbuildings12102');
    assert.equal(page(u({ q: 'Forme de vie · A', kind: 'lf', queue: 'lfresearch', id: undefined, p: 0 })), 'lfresearch', 'case inconnue : la page seule');
    assert.equal(page(u({ q: 'Chantier spatial · A', kind: 'sats', p: 0 })), 'shipyard212');
    assert.equal(page(u({ q: 'Chantier spatial · A', tuile: 404, p: 0 })), 'defenses404');
    assert.equal(page(u({ q: 'Chantier spatial · A', tuile: 203, p: 0 })), 'shipyard203');
    assert.equal(u({ q: 'Flotte', p: 0 }), null, 'une flotte n\'est pas un chantier');
  });
  t('Plan : le plan dit quelle pièce le chantier spatial sort', () => {
    const g = charge(s => { s.timers = [{ id: 'g2', game: true, kind: 'x', k: 'shipyard', techId: '404', label: 'Canon de Gauss', pid: s.planets[0].id, queue: 'shipyard', end: SOIR + H, done: false }]; });
    assert.equal(g.simulateDay().busy.find(b => /Chantier/.test(b.q)).tuile, 404);
  });
};
