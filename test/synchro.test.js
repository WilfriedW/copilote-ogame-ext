/* ENH-509 : deux Chrome, un seul plan. Ce que le joueur décide voyage champ
   par champ, et ce qui nomme une planète voyage par son gid. Lancé par test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'syncOut', 'syncApply', 'syncDate', 'syncFailed', 'SYNC_ETAT', 'syncTemoin'];
  /** Le même empire vu par un poste : les gid viennent du jeu, les id sont tirés au sort ici. */
  const poste = (un, deux, mod) => {
    const s = fixtureState();
    s.planets[0].id = un; s.planets[0].gid = '33701';
    s.planets[1].id = deux; s.planets[1].gid = '33801';
    if (mod) mod(s);
    return loadApp(s, SOIR, W);
  };
  const deux = () => [poste('a1', 'a2'), poste('b1', 'b2')];
  /** Un aller-retour complet, comme le stockage partagé le livre. */
  const echange = (a, b) => { b.syncApply(a.syncOut()); a.syncApply(b.syncOut()); };

  t('ENH-509 : deux postes qui changent chacun un réglage gardent les deux', () => {
    const [a, b] = deux();
    a.S.settings.debris = 50; a.syncDate(SOIR + 1);
    b.S.settings.sats = true; b.syncDate(SOIR + 2);
    echange(a, b);
    for (const g of [a, b]) {
      assert.equal(g.S.settings.debris, 50, 'le réglage du premier poste');
      assert.equal(g.S.settings.sats, true, 'le réglage du second, qui écrivait après');
    }
  });

  t('ENH-509 : sur un même réglage, le geste le plus récent gagne, quel que soit l\'ordre des envois', () => {
    const [a, b] = deux();
    b.S.settings.debris = 40; b.syncDate(SOIR + 5);
    a.S.settings.debris = 50; a.syncDate(SOIR + 1);
    a.syncApply(b.syncOut());
    assert.equal(a.S.settings.debris, 40);
    b.syncApply(a.syncOut());
    assert.equal(b.S.settings.debris, 40, 'la copie en retard de a n\'écrase pas b');
  });

  t('ENH-509 : ce qui arrive d\'ailleurs ne se date pas comme un geste d\'ici', () => {
    const [a, b] = deux();
    a.S.settings.debris = 50; a.syncDate(SOIR + 1);
    b.syncApply(a.syncOut());
    b.syncDate(SOIR + 100);
    assert.equal(b.S.syncT.settings.debris, SOIR + 1);
  });

  t('ENH-509 : une carte mise de côté l\'est sur l\'autre poste, sur sa propre planète, et remise aussi', () => {
    const [a, b] = deux();
    a.S.daily.no['def:a1:ll'] = SOIR; a.syncDate(SOIR + 1);
    assert.ok('def:@33701:ll' in a.syncOut()['sy:daily'].no, 'la planète part par son gid');
    b.syncApply(a.syncOut());
    assert.equal(b.S.daily.no['def:b1:ll'], SOIR);
    delete b.S.daily.no['def:b1:ll']; b.syncDate(SOIR + 10);
    a.syncApply(b.syncOut());
    assert.ok(!('def:a1:ll' in a.S.daily.no), 'remise sur b, remise sur a');
  });

  t('ENH-509 : deux cartes refusées chacune sur un poste restent refusées toutes les deux', () => {
    const [a, b] = deux();
    a.S.daily.no['def:a1:ll'] = SOIR; a.syncDate(SOIR + 1);
    b.S.daily.no['b:b2:metal'] = SOIR; b.syncDate(SOIR + 2);
    echange(a, b);
    assert.deepEqual(Object.keys(a.S.daily.no).sort(), ['b:a2:metal', 'def:a1:ll']);
    assert.deepEqual(Object.keys(b.S.daily.no).sort(), ['b:b2:metal', 'def:b1:ll']);
  });

  t('ENH-509 : groupe forcé, coffres et « Pas avant » arrivent sur la bonne planète', () => {
    const [a, b] = deux();
    a.S.settings.grpPl = { a2: 'deut' };
    a.S.settings.secu = { vaults: ['a1'], jours: [1, 2] };
    a.S.pasAvant = { a2: ['metal'] };
    a.syncDate(SOIR + 1);
    b.syncApply(a.syncOut());
    assert.deepEqual(b.S.settings.grpPl, { b2: 'deut' });
    assert.deepEqual(b.S.settings.secu.vaults, ['b1']);
    assert.deepEqual(b.S.pasAvant, { b2: ['metal'] });
  });

  t('ENH-509 : un choix fait sur une planète (satellites, défense) voyage par son gid', () => {
    const [a, b] = deux();
    a.S.planets[1].satsOk = false; a.syncDate(SOIR + 1);
    b.syncApply(a.syncOut());
    assert.equal(b.S.planets[1].satsOk, false);
    assert.equal(b.S.planets[0].satsOk, undefined, 'l\'autre planète hérite toujours');
  });

  t('ENH-509 : un choix pour une planète que ce poste ne connaît pas encore attend, et repart intact', () => {
    const [a, b] = deux();
    b.syncApply({ 'sy:planetes': { 44000: { satsOk: true } }, 'sy:t:planetes': { 44000: SOIR } });
    b.syncDate(SOIR + 50);
    assert.deepEqual(b.syncOut()['sy:planetes'][44000], { satsOk: true });
    assert.equal(b.S.syncT.planetes[44000], SOIR, 'pas daté comme un geste d\'ici');
  });

  t('ENH-509 : un poste d\'une version d\'avant (sans dates) l\'emporte en entier, comme avant', () => {
    const [a] = deux();
    a.S.settings.debris = 50; a.syncDate(SOIR + 1);
    a.syncApply({ 'sy:settings': Object.assign({}, a.S.settings, { debris: 20 }) });
    assert.equal(a.S.settings.debris, 20);
  });

  t('ENH-509 : un échec de synchro se lit dans Réglages, pas seulement dans la console', () => {
    const [a] = deux();
    const err = console.error; console.error = () => {};
    try { a.syncFailed(new Error('QUOTA_BYTES_PER_ITEM quota exceeded')); } finally { console.error = err; }
    assert.match(a.syncTemoin(), /échec.*QUOTA_BYTES_PER_ITEM/);
  });

  t('ENH-509 : un mois de cartes faites tient dans le stockage partagé de Chrome (8 Ko par clé, 100 Ko en tout)', () => {
    const [a] = deux();
    const H = 3600e3;
    // dix cartes faites par jour pendant trente jours, enregistrées au fil de l'eau
    for (let j = 30; j >= 0; j--) {
      for (let i = 0; i < 10; i++) a.S.daily.done['cargo-split:a1:' + j + ':' + i] = SOIR - j * 24 * H;
      a.syncDate(SOIR - j * 24 * H);
    }
    const out = a.syncOut();
    let tot = 0;
    for (const [k, v] of Object.entries(out)) {
      const n = k.length + JSON.stringify(v).length; tot += n;
      assert.ok(n < 8192, k + ' fait ' + n + ' octets');
    }
    assert.ok(tot < 102400);
    assert.ok(!('cargo-split:@33701:30:0' in out['sy:daily'].done), 'une marque d\'un mois ne part plus');
    assert.ok('cargo-split:@33701:0:0' in out['sy:daily'].done, 'celle du jour part');
  });

  /** Des minuteries que le test déclenche lui-même. */
  const horloge = () => {
    const liste = [];
    return { liste,
      set: (fn, ms) => { liste.push({ fn, ms, on: true }); return liste.length; },
      clear: id => { if (liste[id - 1]) liste[id - 1].on = false; },
      /** Déclenche les envois en attente. */
      expire() { let n = 0; for (const m of liste) if (m.on) { m.on = false; m.fn(); n++; } return n; } };
  };
  const posteH = (h, W2) => { const s = fixtureState(); s.planets[0].gid = '33701'; s.planets[1].gid = '33801'; s.__minuteries = h; return loadApp(s, SOIR, W.concat(W2 || [])); };
  const attend = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

  t('ISS-511 : un relevé toutes les 5 s ne retient plus l\'envoi vers l\'autre poste', () => {
    const h = horloge(), g = posteH(h, ['save']);
    g.S.settings.confiance = 60; g.save();
    // le relevé suivant arrive avant les 10 s : il ne doit pas annuler l'envoi prévu
    g.save(); g.save();
    const envois = h.liste.filter(x => x.ms === 10000);
    assert.ok(envois.length >= 1 && envois.every(x => x.on), 'l\'envoi prévu n\'est jamais annulé par le relevé suivant');
    h.expire();
    assert.equal(g.shared()['sy:settings'].confiance, 60);
  });

  ta('ISS-511 : rien ne s\'écrit quand ce qui part n\'a pas changé', async () => {
    const h = horloge(), g = posteH(h, ['save']);
    let ecrit = 0;
    g.S.settings.confiance = 60; g.save(); h.expire(); await attend();
    for (const k of Object.keys(g.shared())) delete g.shared()[k];
    g.save(); ecrit = h.expire();
    assert.deepEqual(Object.keys(g.shared()), [], 'le même contenu ne repart pas (' + ecrit + ' minuterie)');
  });

  t('ISS-511 : « reçue à » ne bouge pas sur l\'écho de sa propre écriture', () => {
    const [a, b] = deux();
    a.syncApply(a.syncOut());
    assert.equal(a.SYNC_ETAT.recu, null, 'notre propre écriture revenue');
    b.S.settings.debris = 40; b.syncDate(SOIR + 5);
    a.syncApply(b.syncOut());
    assert.ok(a.SYNC_ETAT.recu, 'l\'autre poste a apporté quelque chose');
  });

  ta('ISS-513 : « envoyée à » s\'affiche dès que l\'envoi réussit, sans redessiner l\'onglet', async () => {
    const h = horloge(), g = posteH(h, ['save']);
    g.S.settings.confiance = 60; g.save(); h.expire(); await attend();
    assert.match(g.el('syncTemoin').innerHTML, /envoyée à/);
  });
};
