Battleship activate

Battleship activate is a web project designed to elevate Battleship play by helping the user choose high-probability shots and increase PvP win rate.

Project structure

- `frontend/`: React + Vite UI for board tracking, setup selection, heatmap display, reset, and sunk ship controls.
- `backend/`: Express API for ship setup loading and move recommendation.
- `backend/ship-setups/`: JSON setup files. Add more files here to offer more frontend choices.

Run locally

1. Install dependencies:

```bash
npm install
```

2. Start frontend and backend together:

```bash
npm run dev
```

3. Open the frontend:

```text
http://localhost:5173
```

The backend runs on `http://localhost:3001`. To point the frontend at another API, set `VITE_API_BASE` before running Vite.

API

- `GET /api/setups`: returns all ship setup configs from `backend/ship-setups`.
- `POST /api/move`: accepts `{ "setupId": "classic", "board": [["unknown"]], "sunkShipIds": [] }` and returns the active setup, heatmap, recommended move, top candidates, and remaining ships.

Board statuses

- `unknown`: cell has not been played.
- `miss`: played and no ship was there.
- `hit`: played and hit a ship that is not marked sunk yet.
- `sunk`: reserved backend status for cells known to belong to sunk ships.

Heatmap algorithm

The best first version is a placement-count probability heatmap with hit targeting bonuses:

1. Load the selected ship setup and remove ships marked as sunk.
2. For each remaining ship, enumerate every horizontal and vertical placement that fits the board.
3. Reject placements overlapping misses or known sunk cells.
4. Add score to each unknown cell inside every legal placement.
5. Strongly boost placements that cover known hit cells, so the algorithm switches from search mode to target mode automatically.
6. Pick randomly among cells with the highest score, avoiding deterministic play when multiple moves are equally strong.

This is stronger than a static checkerboard-only strategy because it uses all current evidence. Checkerboard behavior still emerges naturally while larger ships remain, because cells that participate in more legal placements score higher. As ships are sunk, the heatmap automatically adapts to the smallest remaining ship.

Adding ship setup configs

Create a new JSON file in `backend/ship-setups/`, for example `custom.json`:

```json
{
  "id": "custom",
  "name": "Custom Setup",
  "boardSize": 10,
  "ships": [
    { "id": "carrier", "name": "Carrier", "size": 5 },
    { "id": "destroyer", "name": "Destroyer", "size": 2 }
  ]
}
```

Restart the backend after adding a config. The frontend setup dropdown will include it automatically.
