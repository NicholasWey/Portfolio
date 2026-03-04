(() => {
  const canvas = document.getElementById("snake-canvas");
  if (!canvas) {
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  const scoreNode = document.getElementById("snake-score");
  const highScoreNode = document.getElementById("snake-highscore");
  const statusNode = document.getElementById("snake-status");
  const modeNode = document.getElementById("snake-mode");
  const speedNode = document.getElementById("snake-speed");
  const wrapNode = document.getElementById("snake-wrap");
  const pauseNode = document.getElementById("snake-pause");
  const restartNode = document.getElementById("snake-restart");
  const rlLoadNode = document.getElementById("snake-rl-load");
  const rlStatsNode = document.getElementById("snake-rl-stats");
  const rlResetNode = document.getElementById("snake-rl-reset");
  const helpNode = document.getElementById("snake-help");
  const dpad = document.querySelector(".dpad");

  const GRID_SIZE = 20;
  const GRID_W = canvas.width / GRID_SIZE;
  const GRID_H = canvas.height / GRID_SIZE;
  const RL_STORAGE_KEY = "snake_lab_qtable_v1";
  const RL_META_KEY = "snake_lab_qmeta_v1";
  const RL_PRESET_URL = "data/snake_q_table.json";

  const DIR = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 }
  };
  const DIR_ORDER = ["up", "down", "left", "right"];
  const OPP = { up: "down", down: "up", left: "right", right: "left" };

  const state = {
    snake: [],
    dir: "right",
    queuedDir: "right",
    food: { x: 10, y: 10 },
    mode: "human",
    speed: 12,
    wrapWalls: true,
    alive: true,
    paused: false,
    score: 0,
    highScore: 0,
    lastStepAt: 0,
    lastFrameAt: 0
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const cellKey = (x, y) => `${x},${y}`;
  const sameCell = (a, b) => a.x === b.x && a.y === b.y;
  const randInt = (n) => Math.floor(Math.random() * n);

  class QLearningAgent {
    constructor() {
      this.qTable = {};
      this.learningRate = 0.1;
      this.discountFactor = 0.9;
      this.epsilon = 1.0;
      this.epsilonDecay = 0.995;
      this.minEpsilon = 0.001;
      this.stepsWithoutFood = 0;
      this.maxStepsWithoutFood = 2000;
      this.previousDistanceToFood = null;
      this.episodes = 0;
      this._learnSteps = 0;

      this.load();
    }

    load() {
      try {
        const tableRaw = window.localStorage.getItem(RL_STORAGE_KEY);
        const metaRaw = window.localStorage.getItem(RL_META_KEY);
        if (tableRaw) {
          const parsed = JSON.parse(tableRaw);
          if (parsed && typeof parsed === "object") {
            this.qTable = parsed;
          }
        }
        if (metaRaw) {
          const meta = JSON.parse(metaRaw);
          if (meta && typeof meta === "object") {
            this.epsilon = clamp(Number(meta.epsilon ?? this.epsilon), this.minEpsilon, 1);
            this.episodes = Math.max(0, Number(meta.episodes ?? this.episodes));
          }
        }
      } catch (_error) {
        this.qTable = {};
      }
    }

    save() {
      try {
        window.localStorage.setItem(RL_STORAGE_KEY, JSON.stringify(this.qTable));
        window.localStorage.setItem(
          RL_META_KEY,
          JSON.stringify({ epsilon: this.epsilon, episodes: this.episodes })
        );
      } catch (_error) {
        // No-op if storage is unavailable.
      }
    }

    loadPresetFromPayload(payload) {
      if (!payload || typeof payload !== "object") {
        throw new Error("Invalid preset payload.");
      }

      const candidate =
        payload.format === "snake-lab-qtable-v1" && payload.q_table && typeof payload.q_table === "object"
          ? payload.q_table
          : payload;

      const normalized = {};
      Object.entries(candidate).forEach(([stateKey, row]) => {
        if (!row || typeof row !== "object") {
          return;
        }
        normalized[stateKey] = {
          up: Number(row.up ?? 0),
          down: Number(row.down ?? 0),
          left: Number(row.left ?? 0),
          right: Number(row.right ?? 0)
        };
      });

      const count = Object.keys(normalized).length;
      if (count === 0) {
        throw new Error("Preset contained zero valid states.");
      }

      this.qTable = normalized;
      this.epsilon = clamp(Number(payload.recommended_epsilon ?? 0.05), this.minEpsilon, 1);
      this.episodes = Math.max(0, Number(payload.episodes ?? this.episodes));
      this.resetEpisodeState();
      this.save();
      return count;
    }

    async loadPresetFromUrl(url) {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Failed to load preset (${response.status})`);
      }
      const payload = await response.json();
      return this.loadPresetFromPayload(payload);
    }

    resetTraining() {
      this.qTable = {};
      this.epsilon = 1.0;
      this.episodes = 0;
      this.resetEpisodeState();
      this.save();
    }

    resetEpisodeState() {
      this.stepsWithoutFood = 0;
      this.previousDistanceToFood = null;
      this._learnSteps = 0;
    }

    finishEpisode() {
      this.episodes += 1;
      if (this.epsilon > this.minEpsilon) {
        this.epsilon = Math.max(this.minEpsilon, this.epsilon * this.epsilonDecay);
      }
      this.resetEpisodeState();
      this.save();
    }

    stateCount() {
      return Object.keys(this.qTable).length;
    }

    ensureState(stateKey) {
      if (!this.qTable[stateKey]) {
        this.qTable[stateKey] = { up: 0, down: 0, left: 0, right: 0 };
      }
      return this.qTable[stateKey];
    }

    getValidActions(currentDir, snakeLength) {
      if (snakeLength <= 1) {
        return DIR_ORDER.slice();
      }
      return DIR_ORDER.filter((name) => name !== OPP[currentDir]);
    }

    getState(game) {
      const head = game.snake[0];
      const food = game.food;
      const tail = game.snake[game.snake.length - 1];
      const bodySet = new Set(game.snake.slice(1).map((c) => cellKey(c.x, c.y)));

      const foodDirX = food.x > head.x ? "right" : food.x < head.x ? "left" : "same";
      const foodDirY = food.y > head.y ? "down" : food.y < head.y ? "up" : "same";

      const occupiedInDirection = (dirName) => {
        const d = DIR[dirName];
        let nx = head.x + d.x;
        let ny = head.y + d.y;
        if (game.wrapWalls) {
          nx = (nx + GRID_W) % GRID_W;
          ny = (ny + GRID_H) % GRID_H;
        } else if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
          return 1;
        }
        return bodySet.has(cellKey(nx, ny)) ? 1 : 0;
      };

      const surroundings = [
        occupiedInDirection("up"),
        occupiedInDirection("down"),
        occupiedInDirection("left"),
        occupiedInDirection("right")
      ].join("");

      const tailDistance = Math.abs(head.x - tail.x) + Math.abs(head.y - tail.y);
      const tailState = tailDistance <= 2 ? "close" : "far";

      return `${foodDirX}|${foodDirY}|${surroundings}|${game.dir}|${tailState}`;
    }

    chooseAction(stateKey, currentDir, snakeLength) {
      const validActions = this.getValidActions(currentDir, snakeLength);
      const stateRow = this.ensureState(stateKey);

      if (Math.random() < this.epsilon) {
        return validActions[randInt(validActions.length)];
      }

      let maxQ = -Infinity;
      let best = [];
      validActions.forEach((action) => {
        const q = Number(stateRow[action] ?? 0);
        if (q > maxQ) {
          maxQ = q;
          best = [action];
        } else if (q === maxQ) {
          best.push(action);
        }
      });
      return best[randInt(best.length)];
    }

    updateQ(stateKey, action, reward, nextStateKey, nextDir, nextSnakeLength) {
      const row = this.ensureState(stateKey);
      const nextRow = this.ensureState(nextStateKey);
      const validNext = this.getValidActions(nextDir, nextSnakeLength);
      const nextMax = Math.max(...validNext.map((name) => Number(nextRow[name] ?? 0)));

      const oldVal = Number(row[action] ?? 0);
      const newVal =
        (1 - this.learningRate) * oldVal + this.learningRate * (reward + this.discountFactor * nextMax);
      row[action] = newVal;

      this._learnSteps += 1;
      if (this._learnSteps % 400 === 0) {
        this.save();
      }
    }

    updateTerminalQ(stateKey, action, reward) {
      const row = this.ensureState(stateKey);
      const oldVal = Number(row[action] ?? 0);
      const newVal = (1 - this.learningRate) * oldVal + this.learningRate * reward;
      row[action] = newVal;

      this._learnSteps += 1;
      if (this._learnSteps % 400 === 0) {
        this.save();
      }
    }

    computeReward(game, ateFood, alive) {
      let reward = -0.1;
      this.stepsWithoutFood += 1;

      const head = game.snake[0];
      const food = game.food;
      const tail = game.snake[game.snake.length - 1];
      const distanceToFood = Math.abs(head.x - food.x) + Math.abs(head.y - food.y);
      const distanceToTail = Math.abs(head.x - tail.x) + Math.abs(head.y - tail.y);

      if (distanceToTail < 2) {
        reward -= 20.0;
      }

      if (ateFood) {
        reward = 100.0;
        this.stepsWithoutFood = 0;
      } else if (!alive) {
        reward = -500.0;
      } else if (this.stepsWithoutFood >= this.maxStepsWithoutFood) {
        reward = -50.0;
      } else if (this.previousDistanceToFood !== null) {
        reward += distanceToFood < this.previousDistanceToFood ? 2.0 : -2.0;
      }

      this.previousDistanceToFood = distanceToFood;
      return reward;
    }
  }

  const rlAgent = new QLearningAgent();

  const randomSpawnFood = () => {
    const occupied = new Set(state.snake.map((c) => cellKey(c.x, c.y)));
    let tries = 0;
    while (tries < 1000) {
      const p = { x: randInt(GRID_W), y: randInt(GRID_H) };
      if (!occupied.has(cellKey(p.x, p.y))) {
        state.food = p;
        return;
      }
      tries += 1;
    }
    state.food = { x: 0, y: 0 };
  };

  const setHelpText = (text) => {
    if (helpNode) {
      helpNode.textContent = text;
    }
  };

  const updateUi = () => {
    if (scoreNode) {
      scoreNode.textContent = `Score: ${state.score}`;
    }
    if (highScoreNode) {
      highScoreNode.textContent = `High Score: ${state.highScore}`;
    }
    if (statusNode) {
      if (!state.alive) {
        statusNode.textContent = "Game Over";
      } else if (state.paused) {
        statusNode.textContent = "Paused";
      } else if (state.mode === "human") {
        statusNode.textContent = "Running";
      } else if (state.mode === "algo") {
        statusNode.textContent = "AI: Algorithmic";
      } else if (state.mode === "random") {
        statusNode.textContent = "AI: Random";
      } else {
        statusNode.textContent = "AI: Q-Learning";
      }
    }
    if (pauseNode) {
      pauseNode.textContent = state.paused ? "Resume" : "Pause";
    }
    if (rlLoadNode) {
      rlLoadNode.hidden = state.mode !== "qlearn";
    }
    if (rlStatsNode) {
      rlStatsNode.textContent = `RL: episodes ${rlAgent.episodes}, epsilon ${rlAgent.epsilon.toFixed(
        3
      )}, q-states ${rlAgent.stateCount()}`;
    }
  };

  const resetSnake = () => {
    const center = { x: Math.floor(GRID_W / 2), y: Math.floor(GRID_H / 2) };
    state.snake = [center];
    state.dir = "right";
    state.queuedDir = "right";
    state.alive = true;
    state.paused = false;
    state.score = 0;
    state.lastStepAt = performance.now();
    randomSpawnFood();
    if (state.mode === "qlearn") {
      rlAgent.resetEpisodeState();
    }
    updateUi();
  };

  const projectedHead = (dirName) => {
    const head = state.snake[0];
    let nx = head.x + DIR[dirName].x;
    let ny = head.y + DIR[dirName].y;
    if (state.wrapWalls) {
      nx = (nx + GRID_W) % GRID_W;
      ny = (ny + GRID_H) % GRID_H;
      return { x: nx, y: ny, outOfBounds: false };
    }
    const outOfBounds = nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H;
    return { x: nx, y: ny, outOfBounds };
  };

  const safeMove = (dirName) => {
    if (!dirName) {
      return false;
    }
    if (state.snake.length > 1 && dirName === OPP[state.dir]) {
      return false;
    }
    const next = projectedHead(dirName);
    if (next.outOfBounds) {
      return false;
    }
    for (let i = 0; i < state.snake.length - 1; i += 1) {
      const b = state.snake[i];
      if (b.x === next.x && b.y === next.y) {
        return false;
      }
    }
    return true;
  };

  const chooseRandomMove = () => {
    const candidates = DIR_ORDER.filter((name) => {
      if (state.snake.length > 1 && name === OPP[state.dir]) {
        return false;
      }
      return safeMove(name);
    });
    if (candidates.length === 0) {
      return state.dir;
    }
    return candidates[randInt(candidates.length)];
  };

  const chooseAlgoMove = () => {
    const head = state.snake[0];
    const food = state.food;
    const preferred = [];
    if (food.x > head.x) preferred.push("right");
    if (food.x < head.x) preferred.push("left");
    if (food.y > head.y) preferred.push("down");
    if (food.y < head.y) preferred.push("up");

    const used = new Set(preferred);
    DIR_ORDER.forEach((name) => {
      if (!used.has(name)) {
        preferred.push(name);
      }
    });

    for (const name of preferred) {
      if (state.snake.length > 1 && name === OPP[state.dir]) {
        continue;
      }
      if (safeMove(name)) {
        return name;
      }
    }
    return state.dir;
  };

  const resolveControllerDirection = () => {
    if (state.mode === "random") {
      return chooseRandomMove();
    }
    if (state.mode === "algo") {
      return chooseAlgoMove();
    }
    if (state.mode === "qlearn") {
      const currentState = rlAgent.getState(state);
      return rlAgent.chooseAction(currentState, state.dir, state.snake.length);
    }
    return state.queuedDir;
  };

  const lose = () => {
    state.alive = false;
    state.highScore = Math.max(state.highScore, state.score);
    updateUi();
    window.setTimeout(() => {
      resetSnake();
    }, 850);
  };

  const step = () => {
    if (!state.alive || state.paused) {
      return;
    }

    const qStateBefore = state.mode === "qlearn" ? rlAgent.getState(state) : null;
    const nextDir = resolveControllerDirection();
    if (nextDir && !(state.snake.length > 1 && nextDir === OPP[state.dir])) {
      state.dir = nextDir;
    }

    const next = projectedHead(state.dir);
    if (next.outOfBounds) {
      if (state.mode === "qlearn" && qStateBefore) {
        const reward = rlAgent.computeReward(state, false, false);
        rlAgent.updateTerminalQ(qStateBefore, state.dir, reward);
        rlAgent.finishEpisode();
      }
      lose();
      return;
    }

    const nextHead = { x: next.x, y: next.y };
    for (let i = 0; i < state.snake.length - 1; i += 1) {
      if (sameCell(nextHead, state.snake[i])) {
        if (state.mode === "qlearn" && qStateBefore) {
          const reward = rlAgent.computeReward(state, false, false);
          rlAgent.updateTerminalQ(qStateBefore, state.dir, reward);
          rlAgent.finishEpisode();
        }
        lose();
        return;
      }
    }

    state.snake.unshift(nextHead);
    let ateFood = false;
    if (sameCell(nextHead, state.food)) {
      state.score += 1;
      state.highScore = Math.max(state.highScore, state.score);
      ateFood = true;
      randomSpawnFood();
    } else {
      state.snake.pop();
    }

    if (state.mode === "qlearn" && qStateBefore) {
      const reward = rlAgent.computeReward(state, ateFood, true);
      const qStateAfter = rlAgent.getState(state);
      rlAgent.updateQ(qStateBefore, state.dir, reward, qStateAfter, state.dir, state.snake.length);
      if (rlAgent.stepsWithoutFood >= rlAgent.maxStepsWithoutFood) {
        rlAgent.finishEpisode();
        lose();
        return;
      }
    }

    updateUi();
  };

  const roundRect = (context, x, y, w, h, r, fill, stroke) => {
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + w - r, y);
    context.quadraticCurveTo(x + w, y, x + w, y + r);
    context.lineTo(x + w, y + h - r);
    context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    context.lineTo(x + r, y + h);
    context.quadraticCurveTo(x, y + h, x, y + h - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
    if (fill) context.fill();
    if (stroke) context.stroke();
  };

  const drawGrid = () => {
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let x = 1; x < GRID_W; x += 1) {
      const px = x * GRID_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, canvas.height);
      ctx.stroke();
    }
    for (let y = 1; y < GRID_H; y += 1) {
      const py = y * GRID_SIZE + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(canvas.width, py);
      ctx.stroke();
    }
  };

  const drawFood = () => {
    const x = state.food.x * GRID_SIZE;
    const y = state.food.y * GRID_SIZE;
    ctx.fillStyle = "#71f783";
    roundRect(ctx, x + 2, y + 2, GRID_SIZE - 4, GRID_SIZE - 4, 8, true, false);
    ctx.strokeStyle = "rgba(3, 16, 8, 0.8)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 2, y + 2, GRID_SIZE - 4, GRID_SIZE - 4, 8, false, true);
  };

  const drawSnake = () => {
    const len = state.snake.length;
    state.snake.forEach((segment, idx) => {
      const taper = 1 - (idx / Math.max(1, len)) * 0.25;
      const size = Math.max(8, GRID_SIZE * taper);
      const inset = (GRID_SIZE - size) * 0.5;
      const x = segment.x * GRID_SIZE + inset;
      const y = segment.y * GRID_SIZE + inset;
      const hue = 205 + Math.floor((idx / Math.max(1, len)) * 18);
      ctx.fillStyle = `hsl(${hue} 92% 70%)`;
      roundRect(ctx, x, y, size, size, 5, true, false);
      ctx.strokeStyle = "rgba(4, 15, 27, 0.88)";
      ctx.lineWidth = 1;
      roundRect(ctx, x, y, size, size, 5, false, true);
    });
  };

  const draw = () => {
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, "#182636");
    gradient.addColorStop(1, "#0b1420");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawGrid();
    drawFood();
    drawSnake();

    if (!state.alive) {
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 30px Space Grotesk, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Game Over", canvas.width * 0.5, canvas.height * 0.5);
    }
  };

  const frame = (now) => {
    if (!state.lastFrameAt) {
      state.lastFrameAt = now;
      state.lastStepAt = now;
    }
    const stepMs = 1000 / Math.max(1, state.speed);
    if (state.paused || !state.alive) {
      state.lastStepAt = now;
    } else {
      while (now - state.lastStepAt >= stepMs) {
        step();
        state.lastStepAt += stepMs;
      }
    }

    draw();
    state.lastFrameAt = now;
    requestAnimationFrame(frame);
  };

  const onDirectionInput = (name) => {
    if (!DIR[name]) {
      return;
    }
    state.mode = "human";
    if (modeNode) {
      modeNode.value = "human";
    }
    if (state.snake.length > 1 && name === OPP[state.dir]) {
      return;
    }
    state.queuedDir = name;
    updateUi();
  };

  window.addEventListener("keydown", (event) => {
    const map = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "up",
      a: "left",
      s: "down",
      d: "right",
      W: "up",
      A: "left",
      S: "down",
      D: "right"
    };
    if (event.key in map) {
      event.preventDefault();
      onDirectionInput(map[event.key]);
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      state.paused = !state.paused;
      updateUi();
    } else if (event.key.toLowerCase() === "r") {
      resetSnake();
    }
  });

  modeNode?.addEventListener("change", () => {
    state.mode = modeNode.value;
    if (state.mode === "qlearn") {
      rlAgent.resetEpisodeState();
    }
    updateUi();
  });
  speedNode?.addEventListener("input", () => {
    state.speed = Number(speedNode.value);
  });
  wrapNode?.addEventListener("change", () => {
    state.wrapWalls = Boolean(wrapNode.checked);
  });
  pauseNode?.addEventListener("click", () => {
    state.paused = !state.paused;
    updateUi();
  });
  restartNode?.addEventListener("click", resetSnake);
  rlLoadNode?.addEventListener("click", async () => {
    rlLoadNode.disabled = true;
    const previousText = rlLoadNode.textContent;
    rlLoadNode.textContent = "Loading...";
    try {
      const loadedStates = await rlAgent.loadPresetFromUrl(RL_PRESET_URL);
      state.mode = "qlearn";
      if (modeNode) {
        modeNode.value = "qlearn";
      }
      state.wrapWalls = true;
      if (wrapNode) {
        wrapNode.checked = true;
      }
      rlAgent.resetEpisodeState();
      setHelpText(`Loaded project q_table with ${loadedStates} states. Wrap Walls enabled for compatibility.`);
      updateUi();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setHelpText(`Preset load failed: ${message}`);
    } finally {
      rlLoadNode.disabled = false;
      rlLoadNode.textContent = previousText || "Load Project q_table";
    }
  });
  rlResetNode?.addEventListener("click", () => {
    rlAgent.resetTraining();
    setHelpText("RL training reset. Use Load Project q_table to restore the pretrained policy.");
    updateUi();
  });

  dpad?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const dir = target.dataset.dir;
    if (dir) {
      onDirectionInput(dir);
    }
  });

  window.addEventListener("beforeunload", () => {
    rlAgent.save();
  });

  resetSnake();
  setHelpText("Keyboard: Arrow keys / WASD");
  updateUi();
  requestAnimationFrame(frame);
})();
