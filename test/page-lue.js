/* La page Plan telle qu'elle s'affiche, lue par planète et par section : les
   vérifications disent « sous la Colonie, en attente », sans refaire chacune
   le découpage du HTML (ENH-678). */
module.exports = g => {
  if (g.VIEWS) g.VIEWS.today();
  g.REFRESH.today();
  const h = (g.html().tdNow || '');
  const lignes = h.split(/(?=<details class="card ligne pl-onglet)/).slice(1).map(x => x.split('<p class="plan-t">Lunes')[0].split('<div class="card plan-empire">')[0]);
  const sections = x => Object.fromEntries(x.split(/(?=<div class="plan-sec")/).slice(1).map(s => [/data-sec="(\w+)"/.exec(s)[1], s]));
  const planete = nom => lignes.find(x => x.split('</summary>')[0].includes(`<b>${nom}</b>`)) || '';
  return {
    tout: h, lignes, planete,
    /** Une section d'une planète ('' si elle ne s'affiche pas). */
    section: (nom, k) => sections(planete(nom))[k] || '',
    /** Une section, toutes planètes confondues. */
    partout: k => lignes.map(x => sections(x)[k] || '').join(''),
    empire: (h.split('<div class="card plan-empire">')[1] || ''),
    lunes: (h.split('<p class="plan-t">Lunes')[1] || '').split('<div class="card plan-empire">')[0]
  };
};
