# Portfolio Dashboard

Modern multi-page portfolio site with:

- Home dashboard
- Projects catalog
- About page
- Interactive WebGL2 black-hole lab
- Interactive Snake lab (human + AI controllers)
- Animated page transitions

## Run Locally

From `c:\Users\nicho\Playground\Dashboard`:

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`.

Use the `Light Mode` / `Dark Mode` toggle in the top navigation to switch theme.

## Black Hole Lab Controls

- Drag mouse: orbit camera
- Mouse wheel: zoom
- `1` / `2` / `3`: quality preset
- `B`: spinning mode
- `K`: full Kerr mode (experimental)
- `G`: gravity grid
- `V`: voxel mode
- `Space`: pause/resume time

## Snake Lab Controls

- Arrow keys / `WASD`: move snake
- `Space`: pause/resume
- `R`: restart run
- UI controls: switch `human` / `random` / `algo` / `qlearn`, adjust speed, toggle wall wrapping
- `Load Project q_table`: loads `Dashboard/data/snake_q_table.json` so RL mode starts from pretrained values
  - This preset was trained with wall wrapping enabled.
- `Reset RL Training`: clears the browser-stored Q-table and epsilon progress

### Refresh Snake q_table Bundle

If you retrain `Snake/q_table.pkl`, regenerate the web bundle:

```powershell
python tools/export_snake_qtable.py
```

Run the command from the `Dashboard/` directory.

## Customize

- Project cards: `scripts/projects.js`
- Layout/style/theme: `styles.css`
- About copy: `about.html`
- Black-hole runtime + uniforms: `scripts/lab.js`
- Snake runtime: `scripts/snake-lab.js`
- Snake q_table exporter: `tools/export_snake_qtable.py`
- Snake q_table bundle: `data/snake_q_table.json`
- Shader sources: `shaders/blackhole.frag`, `shaders/fullscreen.vert`
