/**
 * ShadowGrid — Handcrafted Tactical Levels
 * Grid dimensions: 28 columns x 18 rows (tileSize = 48 => 1344 x 864 virtual world)
 *
 * Tile Legend:
 *  '.' (0) = Standard slate floor (walkable, normal footsteps)
 *  '#' (1) = Solid structural wall (blocks movement, sight, dampens sound)
 *  'P' (2) = Pillar / Server rack / Monolith cover (blocks movement & sight)
 *  '_' (3) = Quiet vent grate / acoustic floor (walkable, muffled footsteps)
 */

export const TILE_SIZE = 48;
export const COLS = 28;
export const ROWS = 18;

export const TILE = Object.freeze({
  FLOOR: 0,
  WALL: 1,
  COVER: 2,
  QUIET: 3,
});

function parseMap(rows) {
  if (rows.length !== ROWS) {
    throw new Error(`Expected ${ROWS} rows, got ${rows.length}`);
  }
  const grid = new Uint8Array(COLS * ROWS);
  for (let y = 0; y < ROWS; y++) {
    const line = rows[y];
    if (line.length !== COLS) {
      throw new Error(`Row ${y} expected ${COLS} chars, got ${line.length}: "${line}"`);
    }
    for (let x = 0; x < COLS; x++) {
      const ch = line[x];
      if (ch === '#') grid[y * COLS + x] = TILE.WALL;
      else if (ch === 'P') grid[y * COLS + x] = TILE.COVER;
      else if (ch === '_') grid[y * COLS + x] = TILE.QUIET;
      else grid[y * COLS + x] = TILE.FLOOR;
    }
  }
  return grid;
}

export function isWallTile(grid, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
  const t = grid[ty * COLS + tx];
  return t === TILE.WALL || t === TILE.COVER;
}

export function isWalkable(grid, tx, ty) {
  return !isWallTile(grid, tx, ty);
}

const RAW_LEVELS = [
  {
    id: 'facility',
    key: '1',
    name: 'Facility Wing',
    subtitle: 'Balanced corridors, pillar loops & flanking routes',
    theme: {
      name: 'facility',
      floorA: '#171c26',
      floorB: '#1a202b',
      floorSeam: 'rgba(130, 155, 190, 0.08)',
      quietA: '#131d25',
      quietStripe: 'rgba(56, 189, 248, 0.09)',
      wallTop: '#2a3342',
      wallFront: '#1b222e',
      wallHighlight: 'rgba(148, 179, 224, 0.22)',
      coverTop: '#323c4e',
      coverFront: '#202736',
      coverAccent: '#38bdf8',
      ambientTint: 'rgba(15, 23, 42, 0.26)',
      extractionColor: '#10b981',
    },
    map: [
      '############################',
      '#....#................#....#',
      '#.__.#..P..........P..#.__.#',
      '#....#................#....#',
      '#..###..P...####...P..###..#',
      '#...........#..#...........#',
      '#...P..###..#..#..###..P...#',
      '#...P..#............#..P...#',
      '#______#..P......P..#______#',
      '#______#..P......P..#______#',
      '#...P..#............#..P...#',
      '#...P..###..#..#..###..P...#',
      '#...........#..#...........#',
      '#..###..P...####...P..###..#',
      '#....#................#....#',
      '#.__.#..P..........P..#.__.#',
      '#....#................#....#',
      '############################',
    ],
    spawn: { x: 2, y: 8 },
    extraction: { x: 25, y: 8, radius: 1.35 },
    guards: [
      {
        id: 'G1',
        callsign: 'VIPER-1',
        accent: '#60a5fa',
        waypoints: [
          { x: 9, y: 3 },
          { x: 18, y: 3 },
          { x: 18, y: 7 },
          { x: 9, y: 7 },
        ],
      },
      {
        id: 'G2',
        callsign: 'ROOK-2',
        accent: '#a78bfa',
        waypoints: [
          { x: 18, y: 14 },
          { x: 9, y: 14 },
          { x: 9, y: 10 },
          { x: 18, y: 10 },
        ],
      },
      {
        id: 'G3',
        callsign: 'HAWK-3',
        accent: '#34d399',
        waypoints: [
          { x: 6, y: 1 },
          { x: 21, y: 1 },
          { x: 21, y: 5 },
          { x: 23, y: 5 },
          { x: 23, y: 1 },
          { x: 6, y: 1 },
        ],
      },
      {
        id: 'G4',
        callsign: 'ECHO-4',
        accent: '#fbbf24',
        waypoints: [
          { x: 21, y: 12 },
          { x: 21, y: 16 },
          { x: 14, y: 16 },
          { x: 6, y: 16 },
          { x: 6, y: 12 },
          { x: 21, y: 12 },
        ],
      },
    ],
    props: [
      { type: 'desk', x: 13.5, y: 8.5, rot: 0 },
      { type: 'camera', x: 5.1, y: 1.2, angle: 0.7 },
      { type: 'camera', x: 22.9, y: 16.8, angle: -2.4 },
      { type: 'floorLabel', x: 2.5, y: 8.5, text: 'ENTRY' },
      { type: 'floorLabel', x: 13.5, y: 7.2, text: 'ATRIUM' },
      { type: 'floorLabel', x: 25.0, y: 8.5, text: 'EXIT' },
    ],
  },
  {
    id: 'labyrinth',
    key: '2',
    name: 'Server Labyrinth',
    subtitle: 'Tight server racks, acoustic chokepoints & alcoves',
    theme: {
      name: 'server',
      floorA: '#131823',
      floorB: '#161c29',
      floorSeam: 'rgba(56, 189, 248, 0.08)',
      quietA: '#0f1b24',
      quietStripe: 'rgba(45, 212, 191, 0.11)',
      wallTop: '#242e3f',
      wallFront: '#151c29',
      wallHighlight: 'rgba(56, 189, 248, 0.24)',
      coverTop: '#1d2638',
      coverFront: '#111827',
      coverAccent: '#22d3ee',
      ambientTint: 'rgba(10, 16, 30, 0.30)',
      extractionColor: '#10b981',
    },
    map: [
      '############################',
      '#....____..................#',
      '#..PP...PPP..PPP...PP..PP..#',
      '#..PP...PPP..PPP...PP..PP..#',
      '#....___...........___.....#',
      '#..##...#...PP...#...##..#.#',
      '#..##...#...PP...#...##..#.#',
      '#..__...#........#...__....#',
      '#....PPP...####...PPP..__..#',
      '#....PPP...####...PPP..__..#',
      '#..__...#........#...__....#',
      '#..##...#...PP...#...##..#.#',
      '#..##...#...PP...#...##..#.#',
      '#....___...........___.....#',
      '#..PP...PPP..PPP...PP..PP..#',
      '#..PP...PPP..PPP...PP..PP..#',
      '#....____..................#',
      '############################',
    ],
    spawn: { x: 1, y: 8 },
    extraction: { x: 26, y: 1, radius: 1.3 },
    guards: [
      {
        id: 'G1',
        callsign: 'NODE-1',
        accent: '#38bdf8',
        waypoints: [
          { x: 6, y: 4 },
          { x: 16, y: 4 },
          { x: 16, y: 1 },
          { x: 6, y: 1 },
        ],
      },
      {
        id: 'G2',
        callsign: 'BYTE-2',
        accent: '#c084fc',
        waypoints: [
          { x: 20, y: 4 },
          { x: 20, y: 13 },
          { x: 24, y: 13 },
          { x: 24, y: 4 },
        ],
      },
      {
        id: 'G3',
        callsign: 'PING-3',
        accent: '#4ade80',
        waypoints: [
          { x: 10, y: 7 },
          { x: 15, y: 7 },
          { x: 15, y: 10 },
          { x: 10, y: 10 },
        ],
      },
      {
        id: 'G4',
        callsign: 'CORE-4',
        accent: '#fb923c',
        waypoints: [
          { x: 6, y: 13 },
          { x: 16, y: 13 },
          { x: 16, y: 16 },
          { x: 6, y: 16 },
        ],
      },
    ],
    props: [
      { type: 'camera', x: 1.3, y: 1.3, angle: 0.65 },
      { type: 'camera', x: 26.7, y: 16.7, angle: -2.45 },
      { type: 'floorLabel', x: 1.8, y: 8.5, text: 'IN' },
      { type: 'floorLabel', x: 25.8, y: 1.5, text: 'UPLINK' },
    ],
  },
  {
    id: 'vault',
    key: '3',
    name: 'Central Vault',
    subtitle: 'Open atrium sightlines & perimeter stealth vents',
    theme: {
      name: 'vault',
      floorA: '#191b22',
      floorB: '#1d2029',
      floorSeam: 'rgba(245, 198, 102, 0.08)',
      quietA: '#121821',
      quietStripe: 'rgba(251, 191, 36, 0.10)',
      wallTop: '#2e323e',
      wallFront: '#1b1e28',
      wallHighlight: 'rgba(251, 191, 36, 0.22)',
      coverTop: '#3a3f4f',
      coverFront: '#222633',
      coverAccent: '#f59e0b',
      ambientTint: 'rgba(18, 17, 26, 0.24)',
      extractionColor: '#10b981',
    },
    map: [
      '############################',
      '#__________________________#',
      '#_.####..#........#..####._#',
      '#_.......#..P..P..#......._#',
      '#_.P..P..............P..P._#',
      '#_..........####.........._#',
      '#_..###..P..#..#..P..###.._#',
      '#_..#..................#.._#',
      '#_..#..P...P....P...P..#.._#',
      '#_..#..P...P....P...P..#.._#',
      '#_..#..................#.._#',
      '#_..###..P..#..#..P..###.._#',
      '#_..........####.........._#',
      '#_.P..P..............P..P._#',
      '#_.......#..P..P..#......._#',
      '#_.####..#........#..####._#',
      '#__________________________#',
      '############################',
    ],
    spawn: { x: 1, y: 15 },
    extraction: { x: 26, y: 2, radius: 1.35 },
    guards: [
      {
        id: 'G1',
        callsign: 'AEGIS-1',
        accent: '#f59e0b',
        waypoints: [
          { x: 10, y: 4 },
          { x: 17, y: 4 },
          { x: 17, y: 13 },
          { x: 10, y: 13 },
        ],
      },
      {
        id: 'G2',
        callsign: 'GOLD-2',
        accent: '#60a5fa',
        waypoints: [
          { x: 1, y: 1 },
          { x: 13, y: 1 },
          { x: 13, y: 3 },
          { x: 26, y: 1 },
        ],
      },
      {
        id: 'G3',
        callsign: 'WARD-3',
        accent: '#f472b6',
        waypoints: [
          { x: 26, y: 16 },
          { x: 14, y: 16 },
          { x: 14, y: 14 },
          { x: 1, y: 16 },
        ],
      },
      {
        id: 'G4',
        callsign: 'SEAL-4',
        accent: '#34d399',
        waypoints: [
          { x: 8, y: 7 },
          { x: 19, y: 7 },
          { x: 19, y: 10 },
          { x: 8, y: 10 },
        ],
      },
    ],
    props: [
      { type: 'vaultRing', x: 14, y: 9 },
      { type: 'camera', x: 10.2, y: 2.2, angle: 0.7 },
      { type: 'camera', x: 17.8, y: 15.8, angle: -2.4 },
      { type: 'floorLabel', x: 1.8, y: 15.5, text: 'VENT' },
      { type: 'floorLabel', x: 14.0, y: 9.0, text: 'VAULT' },
      { type: 'floorLabel', x: 25.5, y: 2.2, text: 'EXIT' },
    ],
  },
];

export const LEVELS = RAW_LEVELS.map((lvl) => ({
  ...lvl,
  cols: COLS,
  rows: ROWS,
  tileSize: TILE_SIZE,
  grid: parseMap(lvl.map),
}));
