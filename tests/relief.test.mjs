import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// map.js a besoin de Leaflet seulement pour définir les calques : un faux L suffit ici
const ctx = { L: { TileLayer: { extend: o => o } } };
vm.runInNewContext(fs.readFileSync(new URL('../public/js/map.js', import.meta.url), 'utf8') + ';this.f = (a, o) => reliefSource(a, o)?.id || "otm";', ctx);

test('relief : carte nationale selon le pays, OpenTopoMap ailleurs', () => {
  const spots = {
    ch: [[46.57, 7.91], [46.02, 7.75], [47.37, 8.54], [46.0, 8.95], [46.2, 6.15]], // Lauterbrunnen, Zermatt, Zurich, Lugano, Genève
    fr: [[45.92, 6.87], [45.1, 6.07], [44.27, 6.25], [42.15, 9.1], [48.85, 2.35], [43.7, 7.26]], // Chamonix, Oisans, Verdon, Corse, Paris, Nice
    no: [[62.47, 7.7], [59.04, 6.2], [61.1, 7.5], [69.65, 18.95], [68.2, 14.5]], // Romsdal, Kjerag, Sognefjord, Tromsø, Lofoten
    es: [[42.6, 0.0], [40.42, -3.7], [42.43, -0.95], [39.6, 2.9], [28.3, -16.6]], // Ordesa, Madrid, Riglos, Majorque, Tenerife
    otm: [[45.8, 6.97], [46.03, 10.75], [47.27, 11.4], [46.5, 11.35], [42.5, 1.52], [61.0, 15.0], [50.85, 4.35]], // Courmayeur, Brenta, Innsbruck, Bolzano, Andorre, Suède, Bruxelles
  };
  for (const [id, pts] of Object.entries(spots)) for (const [a, o] of pts) assert.equal(ctx.f(a, o), id, `${a}, ${o}`);
});
