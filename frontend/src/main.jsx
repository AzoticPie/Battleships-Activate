import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const apiBase = import.meta.env.VITE_API_BASE || 'http://localhost:3001';
const statusCycle = ['unknown', 'miss', 'hit'];
const numberStatuses = ['unknown', 'miss', 'hit', 'sunk'];
const columnLabels = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function createBoard(size) {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => 'unknown'));
}

function shipShape(ship) {
  return ship.shape || ['x'.repeat(ship.size)];
}

function App() {
  const [setups, setSetups] = useState([]);
  const [setupId, setSetupId] = useState('');
  const selectedSetup = setups.find((setup) => setup.id === setupId);
  const [board, setBoard] = useState([]);
  const [sunkShips, setSunkShips] = useState([]);
  const [selectingSunkShipId, setSelectingSunkShipId] = useState('');
  const [moveData, setMoveData] = useState(null);
  const [stats, setStats] = useState(null);
  const [gameFinished, setGameFinished] = useState(false);
  const [focusedCell, setFocusedCell] = useState({ row: 0, col: 0 });
  const [error, setError] = useState('');
  const boardRef = useRef(null);

  useEffect(() => {
    fetch(`${apiBase}/api/setups`)
      .then((response) => response.json())
      .then((data) => {
        setSetups(data);
        setSetupId(data[0]?.id || '');
        setBoard(createBoard(data[0]?.boardSize || 10));
      })
      .catch(() => setError('Could not load ship setups. Is the backend running?'));
  }, []);

  useEffect(() => {
    if (!selectedSetup) return;
    setBoard(createBoard(selectedSetup.boardSize));
    setSunkShips([]);
    setSelectingSunkShipId('');
    setGameFinished(false);
    setFocusedCell({ row: 0, col: 0 });
  }, [selectedSetup?.id]);

  useEffect(() => {
    if (!selectedSetup || board.length === 0) return;
    boardRef.current?.focus();
  }, [selectedSetup, board.length]);

  useEffect(() => {
    if (!setupId) return;

    fetch(`${apiBase}/api/stats/${setupId}`)
      .then((response) => response.json())
      .then(setStats)
      .catch(() => setError('Could not load average move stats.'));
  }, [setupId]);

  useEffect(() => {
    if (!selectedSetup || board.length === 0) return;

    fetch(`${apiBase}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupId, board, sunkShips }),
    })
      .then((response) => response.json())
      .then((data) => {
        setMoveData(data);
        setError('');
      })
      .catch(() => setError('Could not calculate the next move.'));
  }, [setupId, board, sunkShips, selectedSetup]);

  const maxHeat = useMemo(() => Math.max(1, ...(moveData?.heatmap?.flat() || [1])), [moveData]);
  const totalMoves = useMemo(() => board.flat().filter((status) => ['hit', 'miss', 'sunk'].includes(status)).length, [board]);

  function updateCell(row, col) {
    setBoard((current) => current.map((line, rowIndex) =>
      line.map((cell, colIndex) => {
        if (rowIndex !== row || colIndex !== col) return cell;
        return statusCycle[(statusCycle.indexOf(cell) + 1) % statusCycle.length];
      }),
    ));
  }

  function resetBoard() {
    if (!selectedSetup) return;
    setBoard(createBoard(selectedSetup.boardSize));
    setSunkShips([]);
    setSelectingSunkShipId('');
    setGameFinished(false);
    setFocusedCell({ row: 0, col: 0 });
  }

  function finishGame() {
    if (!setupId || totalMoves <= 0 || gameFinished) return;

    fetch(`${apiBase}/api/stats/${setupId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moves: totalMoves }),
    })
      .then((response) => response.json())
      .then((data) => {
        setStats(data);
        setGameFinished(true);
        setError('');
      })
      .catch(() => setError('Could not save finished game stats.'));
  }

  function sunkShipFor(shipId) {
    return sunkShips.find((ship) => ship.shipId === shipId);
  }

  function selectedSunkCell(row, col) {
    return sunkShips.some((ship) => ship.cells.some((cell) => cell.row === row && cell.col === col));
  }

  function toggleSunkShip(shipId) {
    if (sunkShipFor(shipId)) {
      setSunkShips((current) => current.filter((ship) => ship.shipId !== shipId));
      return;
    }

    setSunkShips((current) => [...current, { shipId, cells: [] }]);
  }

  function updateSunkSelection(row, col) {
    if (!selectingSunkShipId || board[row][col] !== 'hit') return false;

    setSunkShips((current) => current.map((ship) => {
      if (ship.shipId !== selectingSunkShipId) return ship;
      const selected = ship.cells.some((cell) => cell.row === row && cell.col === col);
      return {
        ...ship,
        cells: selected
          ? ship.cells.filter((cell) => cell.row !== row || cell.col !== col)
          : [...ship.cells, { row, col }],
      };
    }));

    return true;
  }

  function handleCellClick(row, col) {
    setFocusedCell({ row, col });
    if (updateSunkSelection(row, col)) return;
    updateCell(row, col);
  }

  function setCellStatus(row, col, status) {
    setBoard((current) => current.map((line, rowIndex) =>
      line.map((cell, colIndex) => (rowIndex === row && colIndex === col ? status : cell)),
    ));
  }

  function handleBoardKeyDown(event) {
    if (!selectedSetup) return;

    const keyMoves = {
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
    };

    if (keyMoves[event.key]) {
      event.preventDefault();
      const [rowChange, colChange] = keyMoves[event.key];
      setFocusedCell(({ row, col }) => ({
        row: Math.min(Math.max(row + rowChange, 0), selectedSetup.boardSize - 1),
        col: Math.min(Math.max(col + colChange, 0), selectedSetup.boardSize - 1),
      }));
      return;
    }

    if (/^[0-3]$/.test(event.key)) {
      event.preventDefault();
      setCellStatus(focusedCell.row, focusedCell.col, numberStatuses[Number(event.key)]);
    }
  }

  function cellClass(row, col, status) {
    const recommended = moveData?.recommendedMove?.row === row && moveData?.recommendedMove?.col === col;
    const topCandidate = moveData?.candidates?.some((cell) => cell.row === row && cell.col === col);
    const focused = focusedCell.row === row && focusedCell.col === col;
    const offGrid = status === 'unknown' && moveData?.targetGrid && !moveData.targetGrid[row]?.[col];
    const onGrid = status === 'unknown' && moveData?.targetGrid?.[row]?.[col];
    return [
      'cell',
      status,
      onGrid ? 'on-grid' : '',
      offGrid ? 'off-grid' : '',
      selectedSunkCell(row, col) ? 'wall' : '',
      selectingSunkShipId && status === 'hit' ? 'selectable-sunk' : '',
      topCandidate ? 'recommended' : '',
      recommended ? 'starred' : '',
      focused ? 'focused' : '',
    ].filter(Boolean).join(' ');
  }

  return (
    <main className="app-shell">
      <section className="hero">
        <div>
          <p className="eyebrow">Battleship Activate</p>
          <h1>Find the strongest next shot.</h1>
          <p>Track hits, misses, and sunk ships. The API recalculates a probability heatmap after every move.</p>
          <p className="stats-line">
            Average for this setup: {stats?.games ? stats.averageMoves.toFixed(1) : 'No finished games yet'}
            {stats?.games ? ` across ${stats.games} game${stats.games === 1 ? '' : 's'}` : ''}
          </p>
        </div>
        <div className="hero-actions">
          <button onClick={finishGame} disabled={gameFinished || totalMoves === 0}>{gameFinished ? 'Game Saved' : 'Mark Finished'}</button>
          <button onClick={resetBoard}>Reset Board</button>
        </div>
      </section>

      {error && <div className="error">{error}</div>}

      <section className="layout">
        <div className="panel board-panel">
          <div className="toolbar">
            <label>
              Ship setup
              <select value={setupId} onChange={(event) => setSetupId(event.target.value)}>
                {setups.map((setup) => <option key={setup.id} value={setup.id}>{setup.name}</option>)}
              </select>
            </label>
            <div className="move-card">
              <span>Recommended</span>
              <strong>{moveData?.recommendedMove ? `${columnLabels[moveData.recommendedMove.col]}${moveData.recommendedMove.row + 1}` : 'No legal move'}</strong>
              <span>Total moves: {totalMoves}</span>
            </div>
          </div>

          <div
            className="board-wrap"
            onKeyDown={handleBoardKeyDown}
            ref={boardRef}
            role="grid"
            style={{ '--board-size': selectedSetup?.boardSize || 10 }}
            tabIndex={0}
          >
            <div className="corner-label" />
            {Array.from({ length: selectedSetup?.boardSize || 10 }, (_, col) => (
              <div key={`col-${col}`} className="axis-label column-label">{columnLabels[col]}</div>
            ))}
            {board.map((line, row) => line.map((status, col) => {
              const heat = moveData?.heatmap?.[row]?.[col] || 0;
              const intensity = status === 'unknown' ? heat / maxHeat : 0;
              return (
                <React.Fragment key={`${row}-${col}`}>
                  {col === 0 && <div className="axis-label row-label">{row + 1}</div>}
                  <button
                    className={cellClass(row, col, status)}
                    onClick={() => handleCellClick(row, col)}
                    style={{ '--heat': intensity }}
                    title={`${columnLabels[col]}${row + 1}: ${status}, heat ${heat}`}
                  >
                    <span>{selectedSunkCell(row, col) || status === 'sunk' ? 'S' : status === 'miss' ? 'M' : status === 'hit' ? 'H' : heat || ''}</span>
                  </button>
                </React.Fragment>
              );
            }))}
          </div>
        </div>

        <aside className="panel side-panel">
          <h2>Enemy Ships</h2>
          <p>Click a ship once when it has been sunk. Use keyboard key 3 on board cells to mark exact sunk squares as walls when needed.</p>
          <div className="ships">
            {selectedSetup?.ships.map((ship) => {
              const sunkShip = sunkShipFor(ship.id);
              return (
              <button
                key={ship.id}
                className={[sunkShip ? 'ship sunk' : 'ship', selectingSunkShipId === ship.id ? 'selecting' : ''].join(' ')}
                onClick={() => toggleSunkShip(ship.id)}
              >
                <span
                  className="ship-shape"
                  aria-label={`${ship.size} cell ship`}
                  style={{ '--ship-columns': shipShape(ship)[0].length }}
                >
                  {shipShape(ship).flatMap((line, row) => line.split('').map((cell, col) => (
                    <span key={`${row}-${col}`} className={cell === 'x' ? 'ship-cell filled' : 'ship-cell empty'} />
                  )))}
                </span>
                <strong>{sunkShip ? `${sunkShip.cells.length}/${ship.size}` : ship.size}</strong>
              </button>
              );
            })}
          </div>

          <h2>Algorithm</h2>
          <p>The backend evaluates every legal placement for every remaining ship. Legal placements add heat to unknown cells, and placements covering known hits receive a strong bonus. The next shot is randomly chosen from the highest-scoring cells.</p>
        </aside>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
