/* Sur une planète, un bâtiment que personne ne paie seul se fait livrer à
   plusieurs, comme sur une lune. Constaté par Wilfried le 2026-12-08 : Usine
   de nanites 1 → 2 (2 M, 1 M, 200 K), HQ avait le métal et le cristal mais
   166 K de deutérium, M 79 8 avait le deutérium mais plus de métal ; l'encart
   se taisait. Lancé par test/run.js. */
module.exports = ({ t, assert, runPage }) => {
  const ICI = '33663346';
  // Usine de nanites, niveau 1 → 2 : rien n'est payable ici
  const NANITES = [['resource metal icon insufficient tooltip js_hideTipOnMobile', 2000000],
    ['resource crystal icon insufficient tooltip js_hideTipOnMobile', 1000000],
    ['resource deuterium icon insufficient tooltip js_hideTipOnMobile', 200000]];
  const donneuse = (n, st, lc, o = {}) => ({ n, st, lc, sc: 0, sec: [600, 900], f: [0, 0], cp: '336' + n.length,
    vers: '1:90:13', mission: 3, t: 1, ...o });
  // ce que le plan publiait ce soir-là, réduit aux deux planètes utiles
  const DONS = [donneuse('HQ 88 4', [5036314, 4124293, 165936], 1187, { sec: [1500, 1500], cp: '33657643' }),
    donneuse('M 79 8', [0, 2695283, 249354], 30, { sec: [4000, 4000], cp: '33659673' })];
  const SKIN = { hints: {}, rates: { [ICI]: [20, 10, 2] }, lean: false, cargo: [25000, 5000], donors: { [ICI]: DONS } };
  const page = skin => {
    const r = runPage({ planetId: ICI, skin, search: '?page=ingame&component=facilities',
      tiles: [15], niveaux: { 15: 1 }, stock: [0, 0, 0] });
    r.detailArrive(15, NANITES);
    return r;
  };

  t('planète : personne ne paie seul le bâtiment, la livraison se partage', () => {
    const r = page(SKIN);
    const liens = r.liens();
    assert.equal(liens.length, 2, JSON.stringify(liens));
    assert.ok(/cp=33657643/.test(liens[0].href) && /cpcharge=2000000-1000000-165936(&|$)/.test(liens[0].href), liens[0].href);
    assert.ok(/cp=33659673/.test(liens[1].href) && /cpcharge=0-0-34064(&|$)/.test(liens[1].href), liens[1].href);
    // chaque part emporte le chantier qu'elle paie, sur la planète elle-même
    assert.ok(liens.every(x => new RegExp('cpprio=' + ICI + '-15-2(&|$)').test(x.href)), liens.map(x => x.href).join('\n'));
    assert.ok(liens.every(x => !/type=3(&|$)/.test(x.href)), 'une planète, pas une lune');
  });

  t('planète : un lot de défense ne se partage toujours pas (ENH-315)', () => {
    const r = runPage({ planetId: ICI, skin: { ...SKIN, defLot: { [ICI]: { nom: 'Test', cases: { 401: { n: 1000, cible: 1000, au: 0 } } } } },
      search: '?page=ingame&component=defenses', tiles: [401], stock: [0, 0, 0] });
    r.detailArrive(401, [['resource metal icon insufficient tooltip js_hideTipOnMobile', 2000],
      ['resource deuterium icon insufficient tooltip js_hideTipOnMobile', 200]]);
    assert.equal(r.liens().length, 0, JSON.stringify(r.liens()));
  });
};
