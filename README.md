# BASE Topo

La carte des exits BASE en application web installable (PWA) : carte relief et satellite, recherche et filtres,
autour de moi, topos lisibles hors ligne, météo à l'altitude de l'exit (Open-Meteo), favoris, listes, notes, profils laser et photos personnels.

Un seul Worker Cloudflare :
- sert l'application (dossier `public/`) ;
- `GET /api/exits` : relit la carte Google My Maps publique « Liste des exits en France et dans le monde »
  (au plus toutes les 12 h), la convertit et la fournit à l'app, qui se met à jour toute seule ;
- `GET /topo?u=…` : relaie les topos de base-jump.org et aesbase (cache 7 jours).

- `GET /topo?u=…&lang=en` : le même topo traduit automatiquement (Workers AI, modèle m2m100, binding `AI` dans `wrangler.jsonc`), mise en cache 7 jours.

Carnet de sauts, traces FlySight et plané : `public/js/jumps.js`, tout reste sur l'appareil (IndexedDB, sauvegarde exportée).

Chercher des exits (`public/js/scout.js`) : depuis la fiche d'un saut avec une trace validée, les 10 premières secondes du vol servent de courbe de référence.
Sur la zone visible de la carte (50 km de côté au plus), ce début de vol est posé depuis chaque point du relief (tous les 5 m jusqu'à 4 km de côté avec un relief national, sinon 10 m ; au-delà de 4 km, un premier passage large puis un passage fin autour des meilleurs points ; 24 directions)
et la marge entre trajectoire et terrain est comparée à celle mesurée sur l'exit réel du vol. Les 10 meilleurs points sont proposés.
Relief (`public/js/dem.js`) : IGN RGE ALTI en France, swissALTI3D 2 m en Suisse, Kartverket en Norvège (maille 5 m), Terrarium ~30 m ailleurs ou si le service ne répond pas.
Les GeoTIFF sont lus avec `public/vendor/geotiff.js` (geotiff.js 3.0.5, licence MIT), chargé seulement à la première recherche.

L'interface existe en français et en anglais (Réglages > Langue) ; les textes sont dans `public/js/i18n.js`.

Aucune donnée personnelle n'est envoyée au serveur : la couche personnelle reste dans le navigateur de chaque utilisateur.

## Structure

- `public/` : l'application (aucune compilation nécessaire). Leaflet et les polices sont inclus, sans appel à Google Fonts.
- `public/data/exits.json` : copie de la base intégrée à l'app, utilisée hors ligne et si la carte Google ne répond pas.
- `worker/index.js` : le Worker. `worker/kml.js` : la conversion KML vers la base compacte.
- `scripts/build-data.mjs` : régénère `public/data/exits.json` depuis un export KML.
- `tests/` : tests automatiques (conversion, relais des topos, mise à jour de la base).

## Mise en ligne (Cloudflare, même méthode que le site MYOG Base)

1. Crée un dépôt GitHub `basetopo` et envoie-y tout le contenu de ce dossier.
2. Cloudflare : Workers & Pages, Create, Import a repository, choisis `basetopo`.
3. Build command : laisser vide. Deploy command : `npx wrangler deploy`.
4. L'app est en ligne sur `https://basetopo.<ton-compte>.workers.dev`. Chaque envoi sur `main` redéploie.
5. Domaine : `https://basetopo.app` (déclaré dans `wrangler.jsonc`). L'adresse `workers.dev` reste active.
   Les données perso (favoris, notes, photos) sont liées à l'adresse : pour changer d'adresse, exporter une sauvegarde puis la restaurer.

## Test puis mise en ligne

Deux Workers, construits depuis deux branches :
- **test** : branche `main` → Worker `basetopo-test` (`npx wrangler deploy --env test`), adresse `basetopo-test.<compte>.workers.dev`.
  Chaque modification arrive d'abord ici.
- **public** : branche `production` → Worker `basetopo` (`npx wrangler deploy`), `basetopo.app`.
  Mis à jour seulement après validation : on avance `production` jusqu'à la version de `main` testée.

## Publier une nouvelle version

Change `VERSION` en haut de `public/sw.js`, sinon les téléphones garderont l'ancienne version plus longtemps.
Si tu modifies `worker/kml.js`, augmente aussi `KML_FORMAT` dans `worker/index.js`, sinon le Worker sert encore jusqu'à 12 h la base convertie par l'ancien code.
Pour rafraîchir la copie intégrée de la base : exporte le KML de la carte puis `npm run data -- chemin/vers/export.kml`.

## Sur ton ordinateur (facultatif)

```bash
npm install
npm test
npm run dev     # http://localhost:8787
```

## Licence

Code sous licence MIT (voir `LICENSE`). `public/vendor/` garde la licence de chaque bibliothèque. Les exits de `public/data/exits.json` viennent de la carte communautaire Google My Maps et ne sont pas couverts par cette licence.
