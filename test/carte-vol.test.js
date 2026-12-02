/* La carte de flotte de Maintenant en une ligne (maquette B) : la charge et
   la destination dans le titre, la raison et les heures sur toute la largeur,
   le détail (pastilles, vitesses) derrière le ⓘ. La planète de départ est
   déjà la ligne qui porte la carte. ENH-325 (accord de Wilfried du
   2026-12-02) : la même carte au gabarit A ; le fond ne change pas, les
   classes si. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, lu }) => {
  const W = ['S', 'actHtml'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    return loadApp(s, JOUR, W);
  };
  const RAPATRIE = { kind: 'transfer', q: 'Flotte · Colonie', what: 'Rapatrier vers Planète mère : 0 M, 0 C, 46 707 D',
    why: 'Deutérium : pour Nanites 3 sur Planète mère. 2 grands transporteurs déjà sur place · mission Transporter · arrivée vers 10:36',
    p: 1, dest: '1:142:8', mission: 3, ships: { lc: 2 }, res: [0, 0, 46707], dur: 1284, end: JOUR + 1284e3, titre: 'Rapatrier · Transporter' };
  /** La face de la carte : tout sauf le repli du ⓘ. */
  const face = h => h.replace(/<div class="why"[\s\S]*<\/div><\/li>$/, '</li>');

  t('Carte de vol : la charge et la destination font le titre', () => {
    const h = lu(charge().actHtml(RAPATRIE, true));
    assert.match(h, /<div class="c-titre">46\s707 deut <span class="fleche"[^>]*>→<\/span> <span class="ptag"[^>]*>Planète mère<\/span> <span class="mono">1:142:8<\/span><\/div>/, h);
  });

  t('Carte de vol : la planète de départ n\'est plus répétée, le titre de la mission passe en tête', () => {
    const h = face(lu(charge().actHtml(RAPATRIE, true)));
    assert.match(h, /<span class="c-sur">Rapatrier · Transporter<button class="i"/, h);
    assert.ok(!/>Colonie</.test(h), 'la ligne de la planète la nomme déjà : ' + h);
  });

  t('Carte de vol : raison et heures sur toute la largeur', () => {
    const h = face(lu(charge().actHtml(RAPATRIE, true)));
    assert.match(h, /<div class="c-faits"><div class="but">Deutérium : pour Nanites 3 sur Planète mère\.<\/div><div class="vol-t">2 GT · vol 21m 24s · arrivée \d\d:\d\d · retour \d\d:\d\d · \d+ deut de carburant<\/div><\/div>/, h);
  });

  t('Carte de vol : pastilles et vitesses derrière le ⓘ, pas sur la face', () => {
    const h = lu(charge().actHtml(RAPATRIE, true));
    assert.ok(!/À recopier|Selon la vitesse/.test(face(h)), face(h));
    const why = h.slice(h.indexOf('<div class="why"'));
    assert.match(why, /À recopier/);
    assert.ok(why.includes('46707'), 'la valeur exacte reste copiable');
    assert.match(why, /Selon la vitesse/);
  });

  t('Carte de vol : un Stationner à vide nomme ses vaisseaux, sa suite, et pas de retour', () => {
    const a = { kind: 'transfer', q: 'Flotte · Planète mère', what: 'Envoie 3 grands transporteurs vers Colonie', why: 'Métal : hangar plein. À vide.',
      p: 0, dest: '1:142:6', mission: 4, ships: { lc: 3 }, dur: 600, end: JOUR + 600e3, titre: 'Envoyer à vide · Stationner',
      suite: 'Puis, depuis Colonie : Transporter 1 M vers Planète mère.' };
    const h = face(lu(charge().actHtml(a, true)));
    assert.match(h, /<div class="c-titre">3 GT <span class="fleche"[^>]*>→<\/span> <span class="ptag"[^>]*>Colonie<\/span>/, h);
    assert.match(h, /Puis, depuis Colonie : Transporter 1 M vers Planète mère\./);
    assert.ok(!/retour \d/.test(h), h);
  });
};
