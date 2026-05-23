import cors from 'cors';
import express from 'express';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const setupsDir = path.join(__dirname, '..', 'ship-setups');
const statsPath = path.join(__dirname, '..', 'stats.json');
const app = express();
const port = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

async function loadSetups() {
  const files = (await readdir(setupsDir)).filter((file) => file.endsWith('.json'));
  const setups = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(path.join(setupsDir, file), 'utf8'))),
  );
  return setups.sort((a, b) => {
    if (a.id === 'standard-shapes') return -1;
    if (b.id === 'standard-shapes') return 1;
    return a.name.localeCompare(b.name);
  });
}

async function loadStats() {
  try {
    return JSON.parse(await readFile(statsPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function saveStats(stats) {
  await writeFile(statsPath, `${JSON.stringify(stats, null, 2)}\n`);
}

function statsForSetup(stats, setupId) {
  const setupStats = stats[setupId] || { games: 0, moves: 0 };
  return {
    games: setupStats.games,
    moves: setupStats.moves,
    averageMoves: setupStats.games > 0 ? setupStats.moves / setupStats.games : 0,
  };
}

function emptyHeatmap(size) {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
}

function keyOf(row, col) {
  return `${row},${col}`;
}

function normalizeBoard(board, size) {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => board?.[row]?.[col] || 'unknown'),
  );
}

function getRemainingShips(setup, sunkShipIds = []) {
  const sunk = new Set(sunkShipIds);
  return setup.ships.filter((ship) => !sunk.has(ship.id));
}

function normalizeShape(ship) {
  if (ship.shape) return ship.shape.map((line) => line.split(''));
  return [Array.from({ length: ship.size }, () => 'x')];
}

function rotateShape(shape) {
  return Array.from({ length: shape[0].length }, (_, col) =>
    Array.from({ length: shape.length }, (_, row) => shape[shape.length - row - 1][col]),
  );
}

function shapeKey(shape) {
  return shape.map((line) => line.join('')).join('/');
}

function shipOrientations(ship) {
  const orientations = [];
  const seen = new Set();
  let shape = normalizeShape(ship);

  for (let index = 0; index < 4; index += 1) {
    const key = shapeKey(shape);
    if (!seen.has(key)) {
      seen.add(key);
      orientations.push(shape);
    }
    shape = rotateShape(shape);
  }

  return orientations;
}

function shapeCells(shape, startRow, startCol) {
  const cells = [];
  for (let row = 0; row < shape.length; row += 1) {
    for (let col = 0; col < shape[row].length; col += 1) {
      if (shape[row][col] === 'x') cells.push({ row: startRow + row, col: startCol + col });
    }
  }
  return cells;
}

function longestContiguousRun(line) {
  let longest = 0;
  let current = 0;

  for (const cell of line) {
    if (cell === 'x') {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 0;
    }
  }

  return longest;
}

function shapeGridStride(shape) {
  return Math.max(...shape.map(longestContiguousRun));
}

function placementCandidates(ship, size) {
  const candidates = [];
  for (const shape of shipOrientations(ship)) {
    for (let row = 0; row <= size - shape.length; row += 1) {
      for (let col = 0; col <= size - shape[0].length; col += 1) {
        candidates.push(shapeCells(shape, row, col));
      }
    }
  }
  return candidates;
}

function shipCellCount(ship) {
  return normalizeShape(ship).flat().filter((cell) => cell === 'x').length;
}

function smallestGridStride(ships) {
  if (!ships.length) return 1;

  return Math.min(
    ...ships.map((ship) => Math.max(...shipOrientations(ship).map(shapeGridStride))),
  );
}

function isLegalPlacement(cells, board, blockedCells) {
  return cells.every(({ row, col }) => board[row][col] !== 'miss' && !blockedCells.has(keyOf(row, col)));
}

function scorePlacement(cells, hitCells) {
  const hitsCovered = cells.filter(({ row, col }) => hitCells.has(keyOf(row, col))).length;
  return 1 + hitsCovered * hitsCovered * 6;
}

function coversAllHits(cells, hitCells) {
  if (hitCells.size === 0) return true;

  const cellKeys = new Set(cells.map(({ row, col }) => keyOf(row, col)));
  return [...hitCells].every((key) => cellKeys.has(key));
}

function sunkPlacementsToCells(sunkShips = []) {
  const cells = new Set();
  for (const sunkShip of sunkShips) {
    for (const cell of sunkShip.cells || []) {
      if (Number.isInteger(cell.row) && Number.isInteger(cell.col)) cells.add(keyOf(cell.row, cell.col));
    }
  }
  return cells;
}

function buildTargetGrid(size, ships, board, blockedCells) {
  const targetGrid = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const stride = smallestGridStride(ships);

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      targetGrid[row][col] = (row + col) % stride === 0
        && board[row][col] === 'unknown'
        && !blockedCells.has(keyOf(row, col));
    }
  }

  return targetGrid;
}

function calculateRecommendation(setup, boardInput, sunkShips) {
  const size = setup.boardSize;
  const board = normalizeBoard(boardInput, size);
  const sunkShipIds = sunkShips.map((ship) => ship.shipId);
  const remainingShips = getRemainingShips(setup, sunkShipIds);
  const heatmap = emptyHeatmap(size);
  const hitCells = new Set();
  const boardSunkCells = new Set();

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (board[row][col] === 'hit') hitCells.add(keyOf(row, col));
      if (board[row][col] === 'sunk') boardSunkCells.add(keyOf(row, col));
    }
  }

  const sunkCells = new Set([...boardSunkCells, ...sunkPlacementsToCells(sunkShips)]);
  const blockedCells = sunkCells;
  const activeHitCells = new Set([...hitCells].filter((key) => !sunkCells.has(key)));
  const targetGrid = buildTargetGrid(size, remainingShips, board, blockedCells);

  for (const ship of remainingShips) {
    for (const cells of placementCandidates(ship, size)) {
      if (!isLegalPlacement(cells, board, blockedCells)) continue;
      if (!coversAllHits(cells, activeHitCells)) continue;

      const placementScore = scorePlacement(cells, activeHitCells);
      for (const cell of cells) {
        if (board[cell.row][cell.col] !== 'unknown' || blockedCells.has(keyOf(cell.row, cell.col))) continue;

        if (activeHitCells.size > 0 || targetGrid[cell.row][cell.col]) {
          heatmap[cell.row][cell.col] += placementScore;
        }
      }
    }
  }

  const maxScore = Math.max(0, ...heatmap.flat());
  const candidates = [];
  if (maxScore > 0) {
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        if (heatmap[row][col] === maxScore) candidates.push({ row, col });
      }
    }
  }

  const recommendedMove = candidates.length
    ? candidates[Math.floor(Math.random() * candidates.length)]
    : null;

  return { heatmap, targetGrid, recommendedMove, candidates, remainingShips };
}

app.get('/api/setups', async (_req, res, next) => {
  try {
    res.json(await loadSetups());
  } catch (error) {
    next(error);
  }
});

app.get('/api/stats/:setupId', async (req, res, next) => {
  try {
    const stats = await loadStats();
    res.json(statsForSetup(stats, req.params.setupId));
  } catch (error) {
    next(error);
  }
});

app.post('/api/stats/:setupId/finish', async (req, res, next) => {
  try {
    const moves = Number(req.body.moves);
    if (!Number.isInteger(moves) || moves <= 0) {
      res.status(400).json({ error: 'A positive integer move count is required.' });
      return;
    }

    const stats = await loadStats();
    const current = statsForSetup(stats, req.params.setupId);
    stats[req.params.setupId] = {
      games: current.games + 1,
      moves: current.moves + moves,
    };
    await saveStats(stats);

    res.json(statsForSetup(stats, req.params.setupId));
  } catch (error) {
    next(error);
  }
});

app.post('/api/move', async (req, res, next) => {
  try {
    const { setupId, board, sunkShipIds = [], sunkShips = [] } = req.body;
    const setups = await loadSetups();
    const setup = setups.find((item) => item.id === setupId) || setups[0];

    if (!setup) {
      res.status(400).json({ error: 'No ship setup configs are available.' });
      return;
    }

    const normalizedSunkShips = sunkShips.length
      ? sunkShips
      : sunkShipIds.map((shipId) => ({ shipId, cells: [] }));

    res.json({ setup, ...calculateRecommendation(setup, board, normalizedSunkShips) });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Unexpected server error.' });
});

app.listen(port, () => {
  console.log(`Battleship Activate API running on http://localhost:${port}`);
});
