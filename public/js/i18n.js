// ===== Langue de l'interface (français, anglais) =====
// t('texte français', { variables }) : le français sert de clé, EN donne la traduction anglaise.
// Les données de la carte (noms, descriptions, notes) ne sont pas traduites ; les pays et les types oui.
const LANGS = { fr: 'Français', en: 'English' };
const lang = () => S.settings.lang || 'fr';
const loc = () => lang() === 'en' ? 'en-GB' : 'fr-FR';
function t(s, v) {
  let r = (lang() === 'en' && EN[s]) || s;
  if (v) r = r.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
  return r;
}
// pluriel : en français 0 et 1 sont au singulier, en anglais seul 1
const tn = (n, one, many, v) => t((lang() === 'en' ? n === 1 : n <= 1) ? one : many, { n: fr(n), ...v });
const tc = c => t(c || 'Autres pays');
const fmtDate = (d, o = {}) => new Date(d).toLocaleDateString(loc(), o);
function defaultLang() { return /^fr\b/i.test(navigator.language || 'fr') ? 'fr' : 'en'; }
// Drapeau flottant de la langue (bouton de la carte) : drapeau plat découpé selon une étoffe ondulée
function flagSvg(l) {
  const art = l === 'en'
    ? '<rect x="4" y="3" width="18" height="13" fill="#012169"/><path d="M4 3l18 13M22 3L4 16" stroke="#fff" stroke-width="2.6"/><path d="M4 3l18 13M22 3L4 16" stroke="#C8102E" stroke-width="1"/><path d="M13 3v13M4 9.5h18" stroke="#fff" stroke-width="3.6"/><path d="M13 3v13M4 9.5h18" stroke="#C8102E" stroke-width="2"/>'
    : '<rect x="4" y="3" width="6" height="13" fill="#0055A4"/><rect x="10" y="3" width="6" height="13" fill="#fff"/><rect x="16" y="3" width="6" height="13" fill="#EF4135"/>';
  const cloth = 'M5.5 5.2C8.5 3.4 11.5 6.6 15 4.8S19.6 3.4 21 4.2V14.2C19.4 13.4 17.8 14.6 15 15.6S9 13.8 5.5 15.2Z';
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="flagCloth"><path d="${cloth}"/></clipPath>
    <linearGradient id="flagShade" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset=".33" stop-color="#000" stop-opacity=".18"/><stop offset=".62" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient></defs>
    <path d="M5 3v19" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <g clip-path="url(#flagCloth)">${art}<rect x="4" y="3" width="18" height="13" fill="url(#flagShade)"/></g>
    <path d="${cloth}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width=".5"/></svg>`;
}
// Textes fixes de index.html
function applyLang() {
  document.documentElement.lang = lang();
  const s = $('#mapSearch'); if (s) { s.placeholder = t('Chercher un exit'); s.setAttribute('aria-label', t('Chercher un exit')); }
  const fb = $('.fab-lang'); if (fb) fb.innerHTML = flagSvg(lang());
  for (const [act, l] of [['layerCycle', 'Fond de carte'], ['locateMap', 'Ma position'], ['langCycle', 'Langue']]) { const b = $(`[data-act=${act}]`); if (b) { b.title = t(l); b.setAttribute('aria-label', t(l)); } }
  $('#map')?.setAttribute('aria-label', t('Carte des exits'));
}

const EN = {
  // Navigation
  'Carte': 'Map', 'Exits': 'Exits', 'Autour': 'Nearby', 'Mes exits': 'My exits', 'Réglages': 'Settings', 'Retour': 'Back',
  'Chercher un exit': 'Search for an exit', 'Fond de carte': 'Base map', 'Ma position': 'My location', 'Carte des exits': 'Exit map',
  'fait': 'done', 'à faire': 'to do',
  // Pays et types
  'Autres pays': 'Other countries', 'France': 'France', 'Italie': 'Italy', 'Espagne': 'Spain', 'Suisse': 'Switzerland', 'Norvège': 'Norway',
  'USA': 'USA', 'Bulgarie': 'Bulgaria', 'Slovénie': 'Slovenia',
  'Static-line (SL)': 'Static line (SL)', 'GB': 'GB', 'Slider down (SD)': 'Slider down (SD)', 'À la main': 'Hand-held', 'Wingsuit': 'Wingsuit',
  'Relief': 'Topo', 'Satellite': 'Satellite', 'Plan': 'Street',
  'N': 'N', 'NE': 'NE', 'E': 'E', 'SE': 'SE', 'S': 'S', 'SO': 'SW', 'O': 'W', 'NO': 'NW',
  // Liste
  'Nom, pays, type': 'Name, country, type', 'Rechercher': 'Search', 'Tous les pays': 'All countries', 'Toutes hauteurs': 'All heights',
  '{h} m et plus': '{h} m and up', 'Tous les types': 'All types', 'Tous': 'All', 'Favoris': 'Favourites', 'À faire': 'To do', 'Faits': 'Done',
  'Avec une note': 'With a note', 'Ajoutés par moi': 'Added by me', 'Avec topo': 'With topo', 'Tri : nom': 'Sort: name', 'Tri : hauteur': 'Sort: height',
  'Tri : distance': 'Sort: distance', '{n} exit': '{n} exit', '{n} exits': '{n} exits', 'Effacer les filtres': 'Clear filters',
  'Voir sur la carte': 'Show on map', 'Afficher plus ({n} restants)': 'Show more ({n} left)', 'Aucun exit ne correspond à ces filtres.': 'No exit matches these filters.',
  'Pays': 'Country', 'Hauteur minimale': 'Minimum height', 'Type': 'Type', 'Statut': 'Status', 'Tri': 'Sort',
  // Autour de moi
  'Autour de moi': 'Nearby', 'Réessayer': 'Try again', 'Localisation en cours…': 'Locating…',
  '{n} exit à moins de {r} km': '{n} exit within {r} km', '{n} exits à moins de {r} km': '{n} exits within {r} km',
  ", position d'il y a {m} min": ', position from {m} min ago', 'Actualiser': 'Refresh', 'Aucun exit dans ce rayon. Élargis la recherche.': 'No exit within this radius. Widen the search.',
  // Mes exits
  'Notes': 'Notes', 'Ajoutés': 'Added', 'Touche ★ sur un exit pour le retrouver ici.': 'Tap ★ on an exit to find it here.',
  'Marque les exits que tu veux sauter : ta liste de trip.': 'Mark the exits you want to jump: your trip list.', 'Les exits que tu as déjà sautés.': 'The exits you have already jumped.',
  'Les exits sur lesquels tu as écrit une note.': 'The exits you wrote a note about.', 'Touche la carte puis « Ajouter comme exit » pour ajouter un exit absent de la base.': 'Tap the map, then « Add as exit », to add an exit missing from the database.',
  'Tout ce qui est ici reste sur ton appareil. Pense à exporter une sauvegarde dans Réglages.': 'Everything here stays on your device. Remember to export a backup in Settings.',
  // Fiche
  'Exit introuvable': 'Exit not found', "Il a peut-être été renommé ou retiré de la carte d'origine.": 'It may have been renamed or removed from the source map.',
  '★ Favori': '★ Favourite', 'Fait': 'Done', 'Hauteur': 'Height', 'GPS': 'GPS', 'Précision': 'Accuracy', 'Distance': 'Distance', 'Source': 'Source', 'Ajouté par toi': 'Added by you',
  'Météo': 'Weather', 'Itinéraire': 'Directions', 'Copier le GPS': 'Copy GPS', 'Partager': 'Share', "Sur la carte d'origine": 'On the source map',
  'Topo': 'Topo', 'Chargement du topo…': 'Loading topo…', 'Ouvrir le topo': 'Open topo',
  'Ma note': 'My note', 'Accès, conditions, avec qui, à revoir…': 'Access, conditions, who with, to check…', 'Enregistrée automatiquement, uniquement sur ton appareil.': 'Saved automatically, only on your device.',
  'Profil laser': 'Laser profile', 'Modifier': 'Edit', 'Supprimer cet exit': 'Delete this exit',
  'Fiche et topo': 'Details and topo', 'Fiche': 'Details', 'Favori': 'Favourite',
  // Réglages
  'Installer BASE Topo': 'Install BASE Topo', "Sur ton écran d'accueil, en plein écran, et utilisable hors ligne.": 'On your home screen, full screen, and usable offline.',
  "Installer l'application": 'Install the app', 'Installer BASE Topo sur iPhone': 'Install BASE Topo on iPhone',
  "Sur ton écran d'accueil, en plein écran, et utilisable hors ligne. Ça se fait depuis <b>Safari</b> :": 'On your home screen, full screen, and usable offline. Do it from <b>Safari</b>:',
  'touche le bouton <b>Partager</b> {icon} (selon la version d\'iOS, il est dans le menu <b>⋯</b>) ;': 'tap the <b>Share</b> button {icon} (depending on your iOS version, it is in the <b>⋯</b> menu);',
  "choisis <b>Sur l'écran d'accueil</b> (fais défiler la liste si besoin) ;": 'choose <b>Add to Home Screen</b> (scroll the list if needed);', 'touche <b>Ajouter</b>.': 'tap <b>Add</b>.',
  "Dans Chrome ou une autre app sur iPhone, ouvre d'abord cette page dans Safari.": 'In Chrome or another app on iPhone, open this page in Safari first.',
  'Langue': 'Language', 'Thème': 'Theme', 'Sombre': 'Dark', 'Clair': 'Light', 'Système': 'System', 'Topos hors ligne': 'Offline topos',
  "Télécharge les topos d'un pays avant de partir : ils seront lisibles sans réseau.": 'Download the topos of a country before you leave: they will be readable without network.',
  '{n} topo enregistré sur ton appareil.': '{n} topo saved on your device.', '{n} topos enregistrés sur ton appareil.': '{n} topos saved on your device.',
  '{n} indisponible': '{n} unavailable', '{n} indisponibles': '{n} unavailable', 'Arrêter': 'Stop', "{have} / {n} topos sur l'appareil": '{have} / {n} topos on the device',
  'Télécharger': 'Download', 'complet': 'complete', "Base d'exits": 'Exit database', '{n} ajoutés par toi': '{n} added by you', 'Version': 'Version',
  'Mise à jour': 'Updated', 'inconnue': 'unknown', 'Liste des exits en France et dans le monde': 'List of exits in France and worldwide', 'Vérifier les mises à jour': 'Check for updates',
  "La base est relue chaque jour depuis la carte Google My Maps publique. Pour corriger ou ajouter un exit pour tout le monde, c'est sur cette carte qu'il faut le signaler.": 'The database is re-read every day from the public Google My Maps map. To fix or add an exit for everyone, report it on that map.',
  'Sauvegarde': 'Backup', 'Favoris, listes, notes, profils laser, exits ajoutés et photos restent sur ton appareil. Exporte-les pour les garder ou les passer sur un autre appareil.': 'Favourites, lists, notes, laser profiles, added exits and photos stay on your device. Export them to keep them or move them to another device.',
  'Exporter une sauvegarde': 'Export a backup', 'Restaurer une sauvegarde': 'Restore a backup', 'À propos': 'About', 'Code source (libre, sur GitHub) : {src}': 'Source code (open, on GitHub): {src}', 'sans cache hors ligne': 'no offline cache',
  'BASE Topo, version {v}. Exits : carte communautaire « Liste des exits en France et dans le monde ». Topos : {topos}. Fonds de carte : OpenTopoMap, Esri, OpenStreetMap. Météo : {meteo}. Aucune donnée personnelle ne quitte ton appareil.': 'BASE Topo, version {v}. Exits: community map “Liste des exits en France et dans le monde”. Topos: {topos}. Base maps: OpenTopoMap, Esri, OpenStreetMap. Weather: {meteo}. No personal data leaves your device.',
  '{a} et {b}': '{a} and {b}', "Forcer la mise à jour de l'app": 'Force app update',
  'Le BASE jump est une activité à haut risque. Les informations de cette app sont communautaires et peuvent être fausses ou périmées : vérifie toujours sur place.': 'BASE jumping is a high-risk activity. The information in this app is community-sourced and may be wrong or outdated: always check on site.',
  'Les topos des wikis sont traduits automatiquement dans cette langue.': 'Wiki topos are machine-translated into this language.',
  // Messages
  'Connexion perdue, téléchargement interrompu': 'Connection lost, download stopped', '{c} : {n} topos enregistrés': '{c}: {n} topos saved', ', {n} indisponibles': ', {n} unavailable',
  "ce fichier n'est pas une sauvegarde BASE Topo": 'this file is not a BASE Topo backup', 'Sauvegarde restaurée : {m} exits personnels, {u} ajoutés': 'Backup restored: {m} personal exits, {u} added',
  'Restauration impossible : {e}': 'Restore failed: {e}', 'Ajouté aux favoris': 'Added to favourites', 'Retiré des favoris': 'Removed from favourites', 'Coordonnées copiées': 'Coordinates copied',
  "Modifier l'exit": 'Edit exit', 'Enregistrer': 'Save', 'Nom': 'Name', 'Hauteur en mètres': 'Height in metres', 'Supprimer cet exit ?': 'Delete this exit?',
  'Ta note, ton profil laser et tes photos sur cet exit seront aussi supprimés.': 'Your note, laser profile and photos for this exit will also be deleted.', 'Supprimer': 'Delete', 'Exit supprimé': 'Exit deleted',
  'Pas de réseau': 'No network', "Nouvelle version prête : rouvre l'app pour l'afficher": 'New version ready: reopen the app to see it',
  'Profil enregistré, {n} mesures': 'Profile saved, {n} measurements', 'Profil supprimé': 'Profile deleted', 'Annuler': 'Cancel', 'Valider': 'OK', 'Sauvegarde exportée': 'Backup exported',
  'Image illisible': 'Unreadable image', 'La base est à jour': 'The database is up to date', 'Base mise à jour': 'Database updated',
  'Base mise à jour : {n} exit nouveau ou modifié': 'Database updated: {n} new or changed exit', 'Base mise à jour : {n} exits nouveaux ou modifiés': 'Database updated: {n} new or changed exits',
  'Mise à jour impossible pour le moment': 'Update not possible right now', "La localisation n'est pas disponible sur cet appareil.": 'Location is not available on this device.',
  'Position indisponible : autorise la localisation pour BASE Topo.': 'Position unavailable: allow location access for BASE Topo.',
  // Carte
  'Plaquer sur la carte': 'Drape on the map', 'Réduire ou agrandir': 'Shrink or enlarge', 'Plaquer un vol': 'Drape a flight', 'Plaquer': 'Drape', 'Le vol choisi part de ce point.': 'The chosen flight starts from this point.', 'Saut du carnet': 'Logbook jump', 'Aucun saut avec une trace validée dans le carnet': 'No jump with a validated track in the logbook', 'Vol plaqué': 'Draped flight', '{d} m de vol': '{d} m of flight', 'Calcul du relief…': 'Computing terrain…', 'Relief indisponible (hors ligne ?)': 'Terrain unavailable (offline?)',
  "Touche le point d'exit sur la carte (ou un exit).": 'Tap the exit point on the map (or an exit).', 'Touche la carte pour orienter le vol, ou appui long sur le point rouge puis glisse.': 'Tap the map to aim the flight, or long-press the red point and drag it.', 'Touche la carte pour ajouter un point à la ligne de vol.': 'Tap the map to add a point to the flight line.', 'Exit à': 'Exit at',
  'Ligne droite': 'Straight line', 'Cône': 'Cone', 'aucun': 'none', 'Tracé point par point': 'Point-by-point line',
  'Annuler le point': 'Undo point', "Changer l'exit": 'Change exit', 'sous le relief': 'below terrain', 'relief {src}': 'terrain {src}',
  '{n} exits filtrés': '{n} filtered exits', 'Effacer': 'Clear', 'Ajouter un exit ici': 'Add an exit here', 'Altitude…': 'Elevation…', 'Ajouter comme exit': 'Add as exit', 'Copier': 'Copy', 'Altitude {src}': 'Elevation {src}', 'Altitude inconnue (hors ligne ?)': 'Elevation unknown (offline?)', 'altitude {z} m': 'elevation {z} m', '{p}. Il restera sur ton appareil et dans tes sauvegardes.': '{p}. It will stay on your device and in your backups.',
  'Ajouter': 'Add', 'Hauteur en mètres (facultatif)': 'Height in metres (optional)', 'Type (facultatif)': 'Type (optional)', 'Exit ajouté': 'Exit added', 'Aucun exit trouvé': 'No exit found',
  // Photos, laser, topo
  'Photos': 'Photos', 'Ajouter des photos': 'Add photos', 'Photo': 'Photo', '{n} photo ajoutée': '{n} photo added', '{n} photos ajoutées': '{n} photos added', 'Fermer': 'Close',
  'Supprimer cette photo ?': 'Delete this photo?', 'Photo supprimée': 'Photo deleted',
  "Une mesure par ligne : distance horizontale puis hauteur sous l'exit, en mètres": 'One measurement per line: horizontal distance then height below the exit, in metres',
  'Enregistrer le profil': 'Save profile', "Aucune mesure. Saisis les points relevés au télémètre : distance de la paroi à chaque hauteur sous l'exit.": 'No measurements. Enter the points taken with the rangefinder: distance from the wall at each height below the exit.',
  'Saisir un profil laser': 'Enter a laser profile', "{n} mesure, jusqu'à {h} m sous l'exit": '{n} measurement, down to {h} m below the exit', "{n} mesures, jusqu'à {h} m sous l'exit": '{n} measurements, down to {h} m below the exit',
  ', relevé le {d}': ', taken on {d}', "Sous l'exit": 'Below exit', 'Distance paroi': 'Wall distance', 'Pente': 'Slope', 'Modifier le profil': 'Edit profile',
  'Profil du terrain': 'Terrain profile', "{h} m sous l'exit": '{h} m below exit', 'avancée {d} m': 'overhang {d} m',
  "Courbe tirée du tableau laser du topo : hauteur sous l'exit et avancée du terrain. La ligne pointillée est la verticale de l'exit.": 'Curve drawn from the laser table in the topo: height below the exit and terrain overhang. The dotted line is the vertical from the exit.',
  'Le topo est vide.': 'The topo is empty.', 'Source : {s}.': 'Source: {s}.', 'Enregistré sur ton téléphone le {d}.': 'Saved on your phone on {d}.', 'Mettre à jour': 'Update',
  'Copie enregistrée sur ton téléphone pour la lecture hors ligne.': 'Copy saved on your phone for offline reading.', 'Page introuvable sur le wiki': 'Page not found on the wiki',
  'Erreur {n}': 'Error {n}', 'Hors ligne : copie du {d}.': 'Offline: copy from {d}.', 'pas de réseau': 'no network',
  'Topo indisponible pour le moment ({e}).': 'Topo unavailable right now ({e}).', 'Ouvrir sur {s}': 'Open on {s}',
  'erreur {n}': 'error {n}',
  'Traduction automatique depuis le {l}.': 'Machine translation from {l}.', "Voir l'original": 'Show original', 'Traduire': 'Translate',
  'français': 'French', 'espagnol': 'Spanish', 'anglais': 'English', 'Traduction en cours…': 'Translating…',
  'Traduction indisponible, topo en {l}.': 'Translation unavailable, topo in {l}.',
  // Carnet, traces, plané
  'En vert, le plané à la finesse {f}.': 'In green, the glide at a ratio of {f}.', 'Fichier FlySight illisible': 'Unreadable FlySight file', 'Date': 'Date',
  'Type de saut': 'Jump type', 'Matériel (voile, wingsuit…)': 'Gear (canopy, wingsuit…)', 'Vent et conditions': 'Wind and conditions', 'Note': 'Note',
  'Trace FlySight (TRACK.CSV, facultatif)': 'FlySight track (TRACK.CSV, optional)', 'Sans exit': 'No exit', 'trace': 'track', 'Mes sauts ici': 'My jumps here',
  'Aucun saut noté sur cet exit.': 'No jump logged on this exit.', 'Noter un saut': 'Log a jump', 'Importer une trace FlySight': 'Import a FlySight track',
  'Importer des traces FlySight': 'Import FlySight tracks', 'Importer un dossier FlySight': 'Import a FlySight folder', 'Importer un carnet (CSV)': 'Import a logbook (CSV)', 'Exporter le carnet (CSV)': 'Export the logbook (CSV)',
  "Les traces sont lues sur ton appareil : l'exit le plus proche du point de départ est choisi automatiquement. Tu peux en choisir plusieurs d'un coup ; les fichiers sans saut et les sauts déjà notés sont ignorés.": 'Tracks are read on your device: the exit closest to the starting point is picked automatically. You can select several at once; files without a jump and jumps already logged are skipped.',
  "Carnet CSV (tableur, autre appli) : une ligne par saut, avec au moins une colonne date ; colonnes reconnues : exit, lat, lon, type, gear (matériel), wind (vent), note. L'export CSV sert de modèle.": 'CSV logbook (spreadsheet, other app): one row per jump, with at least a date column; recognised columns: exit, lat, lon, type, gear, wind, note. The CSV export works as a template.',
  'Ce saut est déjà dans le carnet': 'This jump is already in the logbook', 'Aucun fichier CSV dans la sélection': 'No CSV file in the selection', 'Import : fichier {i} sur {n}…': 'Import: file {i} of {n}…', 'ignorés : {l}': 'skipped: {l}',
  'Fichier vide ou sans en-tête': 'Empty file or no header row', 'Colonne « date » introuvable dans la première ligne': 'No “date” column in the first row', 'Import impossible : {e}': 'Import failed: {e}', 'Aucun nouveau saut dans ce fichier': 'No new jump in this file',
  'Importer le carnet': 'Import the logbook', 'Importer': 'Import', '{n} déjà dans le carnet': '{n} already in the logbook', '{n} sans saut détecté': '{n} with no jump detected', '{n} illisible': '{n} unreadable', '{n} illisibles': '{n} unreadable',
  '{n} saut ajouté': '{n} jump added', '{n} sauts ajoutés': '{n} jumps added', '{n} saut à ajouter': '{n} jump to add', '{n} sauts à ajouter': '{n} jumps to add',
  '{n} relié à un exit de la base': '{n} linked to a database exit', '{n} reliés à un exit de la base': '{n} linked to a database exit', '{n} ligne sans date lisible': '{n} row without a readable date', '{n} lignes sans date lisible': '{n} rows without a readable date',
  'Saut ajouté sur {n}': 'Jump added on {n}', 'Saut ajouté, sans exit de la base à moins de 1,5 km': 'Jump added, no database exit within 1.5 km', 'Saut introuvable': 'Jump not found',
  'Matériel': 'Gear', 'Vent': 'Wind', 'Trace': 'Track', 'Vitesse verticale max': 'Max vertical speed', 'Vitesse totale max': 'Max total speed', 'La sauvegarde contient le carnet, tes favoris, notes et photos.': 'The backup includes the logbook, your favourites, notes and photos.', 'Distance horizontale': 'Horizontal distance',
  'Trajectoire et terrain': 'Flight path and terrain', '{d} m de dénivelé en {t} s': '{d} m drop in {t} s', 'Pas de trace pour ce saut.': 'No track for this jump.',
  'Retirer la trace': 'Remove track', 'Supprimer ce saut': 'Delete this jump', 'Plané et zone atteignable': 'Glide and reachable area', 'Finesse': 'Glide ratio',
  'Vitesse de chute (m/s)': 'Sink rate (m/s)', 'Depuis {h} m : portée {r} m sans vent, {s} s de vol.': 'From {h} m: {r} m range without wind, {s} s of flight.',
  'Exemples : voile BASE finesse 2,5 et 5 m/s ; wingsuit finesse 2,5 et 15 m/s.': 'Examples: BASE canopy ratio 2.5 and 5 m/s; wingsuit ratio 2.5 and 15 m/s.',
  'Voir la zone sur la carte': 'Show the area on the map', 'Zone de plané : {r} m, finesse {f}': 'Glide area: {r} m, ratio {f}', 'vent {v} km/h {d}': 'wind {v} km/h {d}',
  '{n} saut noté': '{n} jump logged', '{n} sauts notés': '{n} jumps logged', 'sur {n} exit': 'on {n} exit', 'sur {n} exits': 'on {n} exits',
  "Début de l'arc": 'Start of arc', "Finesse moyenne jusqu'à l'ouverture": 'Average glide ratio until opening', 'Finesse max': 'Max glide ratio',
  "Points : A = début de l'arc, O = ouverture.": 'Points: A = start of arc, O = opening.',
  'bêta': 'beta', 'Fonctions en test actives sur cette adresse : carnet de sauts, traces FlySight, plané. Elles ne sont pas visibles sur basetopo.app.': 'Test features active on this address: jump logbook, FlySight tracks, glide. They are not visible on basetopo.app.',
  'Moins de 50 points GPS': 'Fewer than 50 GPS points', "Exit non détecté : départ pris au point le plus haut": 'Exit not detected: start taken at the highest point',
  "Pas assez de points après l'exit pour trouver l'ouverture": 'Not enough points after the exit to find the opening', "Moins de 5 s entre l'exit et l'ouverture": 'Less than 5 s between exit and opening',
  "Trace importée avant les contrôles : retire-la et réimporte-la pour la vérifier.": 'Track imported before the checks: remove it and import it again to check it.',
  'GPS imprécis pendant le vol (jusqu’à {v} m)': 'Inaccurate GPS during the flight (up to {v} m)', 'Peu de satellites (au plus bas {v})': 'Few satellites (as low as {v})',
  'Trou de {v} s dans la trace': '{v} s gap in the track', 'Trace validée': 'Track validated', 'Trace non validée': 'Track not validated', 'non validée': 'not validated',
  'Vue de dessus': 'Top view', 'nord en haut, distances depuis l’exit': 'north up, distances from the exit', 'Exit': 'Exit', 'Posé': 'Landing',
  'Vue de dessus : réimporte la trace pour l’afficher (traces importées avant la version 1.5.5).': 'Top view: import the track again to show it (tracks imported before version 1.5.5).',
  'Trace à réimporter': 'Track to import again', 'Réimporter la trace': 'Import the track again', 'Télécharger le fichier': 'Download the file', 'Fichier de la trace introuvable': 'Track file not found',
  "Elle a été importée avant les contrôles et sans le chemin GPS (vue de dessus, carte). Réimporte le même fichier FlySight : le saut garde sa date et ses notes.": 'It was imported before the checks and without the GPS path (top view, map). Import the same FlySight file again: the jump keeps its date and notes.',
  'Saut enregistré': 'Jump saved', 'Modifier le saut': 'Edit jump', 'Supprimer ce saut ?': 'Delete this jump?', 'Saut supprimé': 'Jump deleted', 'Carnet': 'Logbook',
  "La trace est lue sur ton appareil : l'exit le plus proche du point de départ est choisi automatiquement.": 'The track is read on your device: the exit closest to the starting point is picked automatically.',
  "Note tes sauts depuis la fiche d'un exit, ou importe une trace FlySight.": 'Log your jumps from an exit page, or import a FlySight track.',
  "Chute avant l'ouverture (env.)": 'Freefall before opening (approx.)',
  "Trajectoire FlySight (orange) : distance horizontale et hauteur depuis l'exit. En gris, le terrain des tableaux laser connus pour cet exit ; en vert, la ligne de plané à ta finesse.": 'FlySight flight path (orange): horizontal distance and height from the exit. In grey, the terrain from the known laser tables for this exit; in green, the glide line at your ratio.',
  "Tenir compte du vent prévu à l'exit": 'Take the forecast wind at the exit into account', "Hauteur de l'exit inconnue : la zone ne peut pas être calculée.": 'Exit height unknown: the area cannot be computed.',
  "Ouvre la météo de l'exit pour tenir compte du vent prévu": "Open the exit's weather to take the forecast wind into account",
  'Slider up': 'Slider up', 'Slider down': 'Slider down', 'Slider off': 'Slider off', 'Static line / PCA': 'Static line / PCA', 'Tracking': 'Tracking',
  // Météo
  "Météo à l'exit": 'Weather at the exit', 'Météo · {n}': 'Weather · {n}', 'Chargement de la prévision…': 'Loading forecast…', "Altitude de l'exit": 'Exit altitude',
  ' · atterro vers {m} m': ' · landing around {m} m', "Vent à l'exit": 'Wind at exit', 'Rafales au sol': 'Ground gusts', 'Temps': 'Weather', "Aujourd'hui": 'Today',
  'Heure': 'Time', 'Ciel': 'Sky', 'Vent exit': 'Exit wind', 'Vent atterro': 'Landing wind', 'Rafales sol': 'Ground gusts', 'Pluie': 'Rain', 'Temp. exit': 'Exit temp.',
  "Plus de prévision pour aujourd'hui.": 'No more forecast for today.',
  "Vent en km/h, flèche dans le sens où il souffle, lettres d'où il vient. Vent à l'exit et à l'atterro interpolés en air libre depuis les niveaux de pression du modèle ; les rafales sont celles du modèle au sol. Le relief local (falaise, vallée, brise) peut tout changer : c'est une indication, à confirmer sur place. Prévision {src}, mise à jour à {t}.": 'Wind in km/h, arrow pointing where it blows, letters where it comes from. Exit and landing wind are interpolated in free air from the model pressure levels; gusts are the model ground gusts. Local terrain (cliff, valley, breeze) can change everything: this is a guide, to be checked on site. Forecast {src}, updated at {t}.',
  'Météo indisponible pour le moment ({e}).': 'Weather unavailable right now ({e}).', 'réponse vide': 'empty response',
  'Ciel clair': 'Clear sky', 'Peu nuageux': 'Mostly clear', 'Partiellement nuageux': 'Partly cloudy', 'Couvert': 'Overcast', 'Brouillard': 'Fog', 'Brouillard givrant': 'Freezing fog',
  'Bruine faible': 'Light drizzle', 'Bruine': 'Drizzle', 'Bruine forte': 'Heavy drizzle', 'Bruine verglaçante': 'Freezing drizzle', 'Pluie faible': 'Light rain', 'Pluie forte': 'Heavy rain',
  'Pluie verglaçante': 'Freezing rain', 'Neige faible': 'Light snow', 'Neige': 'Snow', 'Neige forte': 'Heavy snow', 'Grains de neige': 'Snow grains', 'Averses faibles': 'Light showers',
  'Averses': 'Showers', 'Averses violentes': 'Violent showers', 'Averses de neige': 'Snow showers', 'Averses de neige fortes': 'Heavy snow showers', 'Orage': 'Thunderstorm', 'Orage avec grêle': 'Thunderstorm with hail',
  'Chercher des exits': 'Find exits', 'Réimporte la trace de ce saut pour chercher des exits': 'Re-import this jump\'s track to find exits', 'Trace trop courte après l’exit': 'Track too short after the exit',
  'Zoome davantage : la zone doit faire moins de {n} km de côté': 'Zoom in: the area must be less than {n} km across', 'Chargement du relief…': 'Loading terrain…', 'Recherche… {p} %': 'Searching… {p} %',
  'Cadre la zone à explorer sur la carte (moins de {n} km de côté), puis lance la recherche.': 'Frame the area to explore on the map (less than {n} km across), then start the search.',
  'Aucun point de cette zone ne laisse autant de marge que l’exit de référence pendant les {s} premières secondes.': 'No point in this area leaves as much clearance as the reference exit during the first {s} seconds.',
  'vers {d}': 'towards {d}', 'exit connu : {n}': 'known exit: {n}', 'marge sous le vol ici': 'clearance under the flight here', 'marge à l’exit de référence': 'clearance at the reference exit',
  'Aucun point de cette zone ne laisse la marge exigée sous le vol pendant les {s} premières secondes.': 'No point in this area leaves the required clearance under the flight during the first {s} seconds.',
  'Aucun point ne convient vraiment : voici le moins mauvais. Essaie une durée plus courte ou des marges plus faibles.': 'No point really fits: here is the least bad one. Try a shorter duration or smaller clearances.',
  'Début du vol comparé': 'Flight start compared', 'au moins {m} m exigés': 'at least {m} m required',
  'relief grossier : limitée à celle de l’exit de référence': 'coarse terrain: capped at the reference exit’s', 'Marge exigée': 'Required clearance', 'marge exigée': 'required clearance',
  'Hauteur au-dessus du sol': 'Height above ground', 'vol': 'flight', 'sol sous le vol': 'ground below the flight', 'hauteur minimale exigée': 'minimum required height',
  'Relief à ~30 m : les parois y sont lissées en pentes, de vraies falaises peuvent ne pas ressortir.': 'Terrain at ~30 m: cliffs are smoothed into slopes, real cliffs may not show up.',
  'Relief détaillé lu autour de {ok} points sur {n}.': 'Detailed terrain read around {ok} of {n} points.',
  'Échecs : {e}': 'Failures: {e}',
  'La recherche large n’a retenu aucun point à vérifier en détail.': 'The wide search kept no point to check in detail.',
  'référence : {src}': 'reference: {src}',
  'Recherche large… {p} %': 'Wide search… {p} %', 'Relief détaillé autour des meilleurs points… {n}/{t}': 'Detailed terrain around the best points… {n}/{t}',
  'Plaquer le vol ici': 'Drape the flight here', '{s} premières secondes': 'first {s} seconds', 'Chercher dans la zone visible': 'Search the visible area', 'Chercher ici': 'Search here',
};
