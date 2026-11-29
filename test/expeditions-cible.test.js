/* ENH-210 : la soute pèse dans le choix de la planète, et un système déjà visé
   déplace la cible vers le système libre le plus proche au lieu de pénaliser
   la planète. Lancé par test/run.js. */
module.exports = ({ t, assert, app, lu, JOUR }) => {
  const regles = () => JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
  const appR = (modif, r) => app(modif, JOUR, null, null, null, r);
  const GROS = s => { s.settings.top1 = 4; s.host = 's1-fr.ogame.gameforge.com'; };
  /* La planète mère, grosse soute, dans 1:142 ; une colonie à petite soute
     dans 1:200, au plafond de points elle aussi. */
  const DEUX = s => {
    GROS(s);
    s.planets[0].gid = '101'; s.planets[1].gid = '102';
    s.planets[0].ships = { pr: 4, pf: 2, rp: 3, ds: 2, bs: 60, lc: 200, lf: 300 };
    s.planets[0].stock = { m: 0, c: 0, d: 3000000, at: JOUR };
    s.planets[1].coords = '1:200:8';
    s.planets[1].ships = { pr: 1, pf: 1, rp: 1, bs: 60, lc: 2, lf: 3000 };
    s.planets[1].stock = { m: 0, c: 0, d: 3000000, at: JOUR };
    s.syncAt = JOUR;
    s.slots = { fleet: [0, 9], expo: [0, 3], at: JOUR };
    s.tech.astro = 9;
  };
  const vise = (sys, n) => s => { s.expoLog = Array.from({ length: n || 1 }, (_, i) => ({ cle: sys + i, at: JOUR - 3600e3 - i, sys, de: '' })); };
  const avec = (...fs) => s => fs.forEach(f => f(s));

  t('ENH-210 : le bonus de soute suit le rapport soute ÷ fret visé', () => {
    const g = app(GROS, JOUR);
    const f = c => ({ cargo: c, fret: 40e6, ships: {} });
    // position 16 : 2 points de proximité, rien d'autre que la soute
    assert.ok(Math.abs(g.expoScore(f(10e6), '1:1:16', JOUR).score - (2 + 0.75)) < 1e-9);
    assert.ok(Math.abs(g.expoScore(f(80e6), '1:1:16', JOUR).score - (2 + 3)) < 1e-9, 'plafonné au poids');
  });

  t('ENH-210 : le poids de la soute se règle dans rules.json', () => {
    const r = regles(); r.expeditions = Object.assign({}, r.expeditions, { poidsSoute: 1 });
    const g = appR(GROS, r);
    assert.ok(Math.abs(g.expoScore({ cargo: 20e6, fret: 40e6, ships: {} }, '1:1:16', JOUR).score - 2.5) < 1e-9);
  });

  t('ENH-210 : un système déjà visé déplace la cible au voisin libre', () => {
    const g = app(avec(DEUX, vise('1:142')), JOUR);
    const c = g.expoCandidats(JOUR).find(x => x.p === g.S.planets[0]);
    assert.equal(c.tgt, '1:143:16', 'le voisin le plus proche, système suivant d\'abord');
    assert.equal(c.sys, '1:143', 'le système compté est celui visé');
    assert.ok(c.pourquoi.includes('1:142 déjà visé, cible déplacée en 1:143'), c.pourquoi.join(' · '));
    assert.ok(!c.pourquoi.some(x => /expédition.* déjà vers/.test(x)), 'plus de malus : ' + c.pourquoi.join(' · '));
    const direct = g.flight('1:142:8', '1:142:16', c.f.ships, 100);
    assert.ok(c.fl.secs > direct.secs, 'le vol est celui de la cible déplacée');
    assert.equal(c.fuel, Math.round(g.flight('1:142:8', '1:143:16', c.f.ships, 100).fuel * 2));
  });

  t('ENH-210 : la grosse soute part, vers le voisin, plutôt que la petite d\'un système libre', () => {
    const g = app(avec(DEUX, vise('1:142')), JOUR);
    const b = g.expoPropose(JOUR, 1)[0];
    assert.equal(b.p.name, g.S.planets[0].name, 'la grosse soute est proposée');
    assert.equal(b.tgt, '1:143:16');
    const h = lu(g.expoHtml().html);
    assert.match(h, /1:143:16/, 'le lien Préparer vise la cible déplacée');
    assert.ok(!/data-expoprep="[^"]*1:142:16/.test(g.expoHtml().html), 'jamais la cible déjà visée');
  });

  t('ENH-210 : le voisin précédent quand le suivant est pris aussi', () => {
    const g = app(avec(DEUX, s => { vise('1:142')(s); s.expoLog.push({ cle: 'x', at: JOUR - 1000, sys: '1:143', de: '' }); }), JOUR);
    assert.equal(g.expoCandidats(JOUR).find(x => x.p === g.S.planets[0]).tgt, '1:141:16');
  });

  t('ENH-210 : sans système libre dans la distance permise, le malus revient', () => {
    const r = regles(); r.expeditions = Object.assign({}, r.expeditions, { voisinMax: 0 });
    const g = appR(avec(DEUX, vise('1:142')), r);
    const c = g.expoCandidats(JOUR).find(x => x.p === g.S.planets[0]);
    assert.equal(c.tgt, '1:142:16');
    assert.ok(c.pourquoi.some(x => /1 expédition déjà vers 1:142 en 24 h/.test(x)), c.pourquoi.join(' · '));
  });

  t('ENH-210 : la recherche du voisin ne sort pas de la galaxie', () => {
    const g = app(avec(DEUX, s => { s.planets[0].coords = '1:1:8'; vise('1:1')(s); s.expoLog.push({ cle: 'y', at: JOUR - 1000, sys: '1:2', de: '' }); }), JOUR);
    const c = g.expoCandidats(JOUR).find(x => x.p === g.S.planets[0]);
    assert.equal(c.tgt, '1:3:16', 'pas de système 0 : ' + c.tgt);
  });

  t('ENH-210 : deux emplacements ne reçoivent jamais la même cible', () => {
    const g = app(avec(DEUX, s => { s.planets[1].ships = {}; s.planets[0].ships = { pr: 8, pf: 4, rp: 6, ds: 4, bs: 120, lc: 400, lf: 600 }; }), JOUR);
    const prop = g.expoPropose(JOUR, 3);
    assert.ok(prop.length >= 2, 'au moins deux propositions : ' + prop.length);
    const tgts = prop.map(x => x.tgt);
    assert.equal(new Set(tgts).size, tgts.length, 'des cibles distinctes : ' + tgts.join(', '));
  });

  t('ENH-210 : le plan du jour vise la même cible déplacée que le bloc', () => {
    const g = app(avec(DEUX, vise('1:142'), s => { s.planets[1].ships = {}; s.slots = { fleet: [0, 9], expo: [0, 1], at: JOUR }; }), JOUR);
    const bloc = g.expoPropose(JOUR, 1)[0];
    const act = g.simulateDay().sessions[0].acts.find(a => a.kind === 'expo');
    assert.equal(bloc.tgt, '1:143:16');
    assert.equal(act.dest, bloc.tgt);
  });

  t('ENH-210 : chaque planète en « Sinon » dit pourquoi elle passe derrière', () => {
    // la colonie paie son vol mais porte trente fois moins : c'est ce qu'elle dit
    const g = app(DEUX, JOUR);
    const alt = g.expoPropose(JOUR, 1)[0].alts[0];
    assert.equal(alt.derriere, 'soute plus petite');
    const sinon = (g.expoHtml().html.match(/Sinon [^<]*/) || [''])[0];
    assert.match(sinon, /soute [^)]* — soute plus petite\)/, sinon);
    // une planète qui ne paie pas son carburant le dit d'abord
    assert.equal(g.expoDerriere({ deut: false, f: { plein: true, cargo: 9, ships: {} }, pourquoi: [], pos: 8 },
      { deut: true, f: { plein: true, cargo: 1, ships: {} }, pourquoi: [], pos: 8 }), 'deut trop juste');
  });
};
