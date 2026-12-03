// Everything a different data source or base map would change lives here.

export const CONFIG = {
  generated: 'generated/', // output of tools/build_graph.py
  mapSize: 1024, // the map is a square of this many map units; Leaflet CRS.Simple with lat = -y
  minZoom: -2,
  maxZoom: 7,
  // Shown as "≈ km": 1 map unit = 32 game units, taken as metres (same assumption as the build script).
  kmPerMapUnit: 0.032,
  // Base maps. Each is a stack of tile layers ({z}/{z},{y},{x} naming from Open GTA 6 Map).
  // To use another map image, add an entry here; it must share the 1024-unit coordinate system.
  // Its display name is the text 'basemap.<key>' in i18n.js. The menu's "Noche" switch goes between
  // 'day' and 'night'.
  baseMaps: {
    day: {
      water: '#045990',
      layers: [
        { url: 'upstream/tiles-low/day/{z}/{z},{y},{x}.webp', minZoom: -2, maxZoom: -1 },
        { url: 'upstream/tiles/day/{z}/{z},{y},{x}.webp', minZoom: 0, maxZoom: 7, maxNativeZoom: 5 },
      ],
    },
    night: {
      water: '#020b1b',
      layers: [
        { url: 'upstream/tiles-low/night/{z}/{z},{y},{x}.webp', minZoom: -2, maxZoom: -1 },
        { url: 'upstream/tiles/night/{z}/{z},{y},{x}.webp', minZoom: 0, maxZoom: 7, maxNativeZoom: 5 },
      ],
    },
  },
  // Edge kinds in graph.json: 0 highway, 1 main, 2 street, 3 minor, 4 off-road, 5 water
  // (their display names are the texts 'kind.0' … 'kind.5' in i18n.js).
  // How the kinds are grouped for drawing the route and for the distance breakdown; the display
  // name of a group is the text 'group.<key>' in i18n.js.
  routeGroups: [
    { key: 'highway', kinds: [0], style: { color: '#ff4fa3', weight: 5.5 } },
    { key: 'roads', kinds: [1, 2, 3], style: { color: '#ff4fa3', weight: 3 } },
    { key: 'offroad', kinds: [4], style: { color: '#ffb020', weight: 3, dashArray: '2 7' } },
    { key: 'water', kinds: [5], style: { color: '#7df9ff', weight: 3, dashArray: '2 7' } },
  ],
  // Where each stop's screenshot lives (path from stops.json is relative to this).
  screenshots: 'upstream/',
  // The pictogram of a category is <key>.svg in this folder of the upstream map, unless it is named
  // in ownIcons (the upstream map draws those categories with an emoji and has no file for them).
  icons: 'upstream/icons/',
  ownIcons: { streetart: 'icons/streetart.svg', lab: 'icons/lab.svg' },
  // On the map, and beside its name, a collectible is the pin the upstream map draws its type with:
  // <name>.webp in this folder, which also lists them (index.json). The pin of a type is its name in
  // lower case with hyphens ("Standout vehicle" -> standout-vehicle), unless pinOfType says otherwise;
  // a type with no pin takes its category's (pinOfKind). A category with none at all gets a pin drawn
  // by the page: the same shape, in the category's colour, with its pictogram.
  pins: 'upstream/icons/pins/',
  pinOfType: { 'Message in a bottle': 'message-bottle', '1010 mural': 'mural', 'Unique playlist': 'playlist' },
  pinOfKind: {
    card: 'collectible-card',
    magazine: 'magazine',
    package: 'hidden-package',
    vehicle: 'standout-vehicle',
    waink: 'waink-landmark',
    gang: 'gang-operation',
  },
  // The sections of the menu that hold categories, in order. Each category in stops.json names its
  // section (tools/build_graph.py decides which); one that names none, or one not listed here, goes
  // in the first. A section with `off` starts switched off: its points are neither on the map nor in
  // the route until the visitor turns them on. The name of a section is the text 'sec.<key>' in
  // i18n.js, and its header and its button in the rail are written out in index.html.
  sections: [{ key: 'collectibles' }, { key: 'heists', off: true }, { key: 'gangs', off: true }, { key: 'drugs', off: true }],
  // Optional accounts and photo submissions (see README: "Cuentas y fotos"). Leave both empty to keep
  // them off. These two values are public by design: what a visitor may do is decided by the rules
  // in supabase/schema.sql, not by keeping them secret.
  supabase: { url: 'https://xwajjnyzrmhfpwfyxbaz.supabase.co', anonKey: 'sb_publishable_dzLHYz8cHjX6FtyAAdb2YQ_5czEfX38' },
  // Whether every signed-in visitor may send photos of a spot (they wait for an admin's approval).
  // While false only admins see the button; the database rules allow it either way.
  photoSubmissions: true,
  // The owner's own captures: <id>.png|jpg|jpeg|webp in public/photos/, listed by tools/serve.py.
  ownPhotos: 'photos/',
  // Where the code lives and where to report a problem (linked from "Acerca de"). '' hides the link.
  repository: 'https://github.com/alvarobi48/gta_collectionables',
  // Items without a screenshot get a link that searches the web for one; %s is the query.
  imageSearch: 'https://www.google.com/search?udm=2&q=%s',
  solveBudgetMs: { fresh: 3000, repair: 700 },
  listPage: 60, // rows the list shows at first, and adds with each "show more"
  upcomingBadges: 12,
  storageKey: 'gta6-ruta-v1',
};

// Spanish names for the upstream category keys. A category without one, and every category in
// any other language, shows its upstream (English) name.
export const CATEGORY_NAMES = {
  card: 'Cartas coleccionables',
  vehicle: 'Vehículos destacados',
  package: 'Paquetes ocultos',
  magazine: 'Revistas, libros y cómics',
  meteorite: 'Meteoritos',
  waink: 'Escaneos WAiNK',
  streetart: 'Arte urbano de Ahol',
  flamingo: 'Flamencos de cocaína',
  treasure: 'Tesoros',
  underwater: 'Descubrimientos submarinos',
  bookswap: 'Intercambios de libros',
  playlist: 'Playlists únicas',
  bottle: 'Mensajes en botella',
  mural: 'Murales 1010',
  kenton: 'Sets de Kenton',
  bank: 'Bancos y cajeros',
  payday: 'Casas de préstamos',
  safe: 'Cajas fuertes',
  smash: 'Joyerías (Smash ’n’ Grab)',
  store: 'Tiendas para atracar',
  towatm: 'Cajeros remolcables',
  fence: 'Casas de empeño y Pay ’n’ Spray',
  gang: 'Operaciones de bandas',
  lab: 'Laboratorios Kitty Litter',
};
