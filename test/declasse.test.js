/* ENH-447 : une carte qui prend sur ce qu'une cible réserve est déclassée,
   avec le retard chiffré. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR }) => {
  const W = ['S', 'retardDe', 'declasse', 'retardTexte', 'cleQuandMeme', 'conseilLignes', 'conseilAFaire', 'conseilHtml', 'production', 'stockNow'];
  const charge = mod => { const s = fixtureState(); s.planets.forEach(p => { p.stock.at = SOIR; }); s.planets[0].stock = { m: 1.5e6, c: 1e6, d: 3e5, at: SOIR }; if (mod) mod(s); return loadApp(s, SOIR, W); };
  // La mère réserve 1,2 M de métal pour Nanites 2 (objectif d'une priorité : il a un rang).
  const plan = (constats) => ({ constats: constats || [], alerts: [], sessions: [{ goals: [{ key: 'prio:mere:nanite2', label: 'Nanites 2', rang: 0, p: 0, cost: [1.2e6, 0, 0] }] }] });
  const ligne = (regle, cost) => ({ regle, pid: 'mere', valeur: 1, niveau: 'important', domaine: 'installations', cat: 'infra', what: 'Monter X', why: 'parce que', action: 'Monter X', cost, rang: 0 });

  t('ENH-447 : une carte qui prend 1 M de métal réservé est déclassée, retard chiffré', () => {
    const g = charge();
    const r = g.retardDe(plan(), 'mere', [1e6, 0, 0]);
    assert.ok(r, 'elle prend sur la réserve');
    assert.equal(r.cible, 'Nanites 2');
    // stock 1,5 M, réserve 1,2 M : 300 k libres, 700 k pris sur la réserve
    const pm = g.production(g.S.planets[0]).m;
    assert.ok(Math.abs(r.heures - 7e5 / pm) < 1e-6, r.heures + ' h');
    assert.match(g.retardTexte(r), /^retarde Nanites 2 d'environ \d+ (h|j)$/);
    assert.equal(g.retardDe(plan(), 'mere', [2e5, 0, 0]), null, '200 k tiennent dans le libre : rien');
  });

  t('ENH-447 : déclassée, elle passe derrière et ne compte plus', () => {
    const g = charge();
    const l = g.conseilLignes(plan([ligne('INST_ROBOTS_TARGET', [1e6, 0, 0]), Object.assign(ligne('INST_LAB_NETWORK', [1e5, 0, 0]), { niveau: 'conseil' })]));
    assert.equal(l[l.length - 1].regle, 'INST_ROBOTS_TARGET', 'derrière, même un niveau plus haut');
    assert.ok(l[l.length - 1].retarde);
    assert.equal(g.conseilAFaire(l[l.length - 1]), false, 'elle ne compte plus');
    const h = g.conseilHtml(l[l.length - 1], false);
    assert.match(h, /retarde Nanites 2 d(&#39;|')environ/, h);
    assert.match(h, /data-quand-meme="INST_ROBOTS_TARGET\|mere\|1"/, 'et se fait quand même');
  });

  t('ENH-447 : l\'énergie négative garde sa place même sur la réserve', () => {
    const g = charge();
    const l = g.declasse(ligne('RES_ENERGY_NEGATIVE', [1e6, 0, 0]), plan());
    assert.ok(!l.retarde);
  });

  t('ENH-447 : « Quand même » la remet à sa place pour la journée', () => {
    const g = charge(s => { s.daily = { done: {}, no: {}, quand: { 'INST_ROBOTS_TARGET|mere|1': SOIR - 3600e3 } }; });
    assert.ok(!g.declasse(ligne('INST_ROBOTS_TARGET', [1e6, 0, 0]), plan()).retarde);
    const vieux = charge(s => { s.daily = { done: {}, no: {}, quand: { 'INST_ROBOTS_TARGET|mere|1': SOIR - 30 * 3600e3 } }; });
    assert.ok(vieux.declasse(ligne('INST_ROBOTS_TARGET', [1e6, 0, 0]), plan()).retarde, 'un jour plus tard, elle redescend');
  });

  t('ENH-447 : la liste des jamais déclassées vit dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    assert.deepEqual(r.declassement.jamais, ['RES_ENERGY_NEGATIVE', 'RES_STORAGE_FULL', 'RES_STORAGE_SOON', 'RES_ENERGY_SATS_TEMP']);
  });
};
