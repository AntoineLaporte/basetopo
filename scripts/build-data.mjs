// Régénère la copie de la base intégrée à l'app (utilisée hors ligne et si Google ne répond pas).
// Usage : node scripts/build-data.mjs chemin/vers/export.kml
import fs from 'node:fs';
import { kmlToExits } from '../worker/kml.js';
import { KML_FORMAT } from '../worker/index.js';
const src = process.argv[2] || 'tests/fixtures/exits.kml';
const data = kmlToExits(fs.readFileSync(src, 'utf8'));
data.at = new Date().toISOString(); data.fmt = KML_FORMAT;
fs.writeFileSync(new URL('../public/data/exits.json', import.meta.url), JSON.stringify(data));
console.log(`${data.count} exits, version ${data.v}`);
