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
  // Its display name is the text 'basemap.<key>' in i18n.js.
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
    { key: 'highway', kinds: [0], style: { color: '#ff2e88', weight: 5.5 } },
    { key: 'roads', kinds: [1, 2, 3], style: { color: '#ff2e88', weight: 3 } },
    { key: 'offroad', kinds: [4], style: { color: '#ffb020', weight: 3, dashArray: '2 7' } },
    { key: 'water', kinds: [5], style: { color: '#7df9ff', weight: 3, dashArray: '2 7' } },
  ],
  // Where each stop's screenshot lives (path from stops.json is relative to this).
  screenshots: 'upstream/',
  // Optional accounts and photo submissions (see README: "Cuentas y fotos"). Leave both empty to keep
  // them off. These two values are public by design: what a visitor may do is decided by the rules
  // in supabase/schema.sql, not by keeping them secret.
  supabase: { url: 'https://xwajjnyzrmhfpwfyxbaz.supabase.co', anonKey: 'sb_publishable_dzLHYz8cHjX6FtyAAdb2YQ_5czEfX38' },
  // Whether every signed-in visitor may send photos of a spot (they wait for an admin's approval).
  // While false only admins see the button; the database rules allow it either way.
  photoSubmissions: false,
  // The owner's own captures: <id>.png|jpg|jpeg|webp in public/photos/, listed by tools/serve.py.
  ownPhotos: 'photos/',
  // Where the code lives and where to report a problem (linked from "Acerca de"). '' hides the link.
  repository: 'https://github.com/alvarobi48/gta_collectionables',
  // Items without a screenshot get a link that searches the web for one; %s is the query.
  imageSearch: 'https://www.google.com/search?udm=2&q=%s',
  solveBudgetMs: { fresh: 3000, repair: 700 },
  listPage: 150,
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
};
