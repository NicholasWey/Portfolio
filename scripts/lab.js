(() => {
  const canvas = document.getElementById("blackhole-canvas");
  if (!canvas) {
    return;
  }

  const statusNode = document.getElementById("lab-status");
  const fpsNode = document.getElementById("lab-fps");
  const resNode = document.getElementById("lab-res");

  const qualityNode = document.getElementById("quality");
  const exposureNode = document.getElementById("exposure");
  const voxelSizeNode = document.getElementById("voxel-size");
  const spinNode = document.getElementById("spin-mode");
  const kerrNode = document.getElementById("kerr-mode");
  const gridNode = document.getElementById("grid-mode");
  const voxelNode = document.getElementById("voxel-mode");
  const pauseNode = document.getElementById("pause-time");
  const resetViewNode = document.getElementById("reset-view");

  const writeStatus = (message) => {
    if (statusNode) {
      statusNode.textContent = message;
    }
  };

  const qualityPresets = {
    "1": { stepSize: 0.08, maxSteps: 600, label: "performance" },
    "2": { stepSize: 0.06, maxSteps: 760, label: "balanced" },
    "3": { stepSize: 0.045, maxSteps: 960, label: "cinematic" }
  };

  const state = {
    target: [0, 0, 0],
    yaw: (215 * Math.PI) / 180,
    pitch: (-6 * Math.PI) / 180,
    radius: 16,
    zoomReferenceRadius: 16,
    fovY: (55 * Math.PI) / 180,

    blackHoleRadius: 1.0,
    spinningMode: false,
    blackHoleSpin: 0.38,
    useFullKerr: false,
    diskInnerRadius: 1.58,
    diskOuterRadius: 6.95,
    diskHalfThickness: 0.17,
    exposure: 1.52,
    farDistance: 2200.0,
    zoomFarDistanceScale: 34.0,
    maxRayStepsCap: 3072,

    showGrid: false,
    gridHeight: -2.9,
    gridDepth: 50.0,
    gridExtent: 52.0,
    gridSpacing: 1.6,
    gridLineWidth: 0.055,
    gridGlow: 2.15,

    sunPosition: [22.0, 10.0, 13.0],
    sunRadius: 5.2,
    sunColor: [1.0, 0.68, 0.84],
    sunIntensity: 7.4,

    voxelMode: false,
    voxelSize: 0.28,

    time: 0,
    paused: false,
    stepSize: qualityPresets["2"].stepSize,
    maxSteps: qualityPresets["2"].maxSteps
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const vecSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vecCross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
  const vecNorm = (v) => {
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len < 1e-8) {
      return v.slice();
    }
    return [v[0] / len, v[1] / len, v[2] / len];
  };

  const cameraVectors = () => {
    const cp = Math.cos(state.pitch);
    const sp = Math.sin(state.pitch);
    const cy = Math.cos(state.yaw);
    const sy = Math.sin(state.yaw);

    const camPos = [
      state.target[0] + state.radius * cp * cy,
      state.target[1] + state.radius * sp,
      state.target[2] + state.radius * cp * sy
    ];

    const forward = vecNorm(vecSub(state.target, camPos));
    const worldUp = [0, 1, 0];
    let right = vecNorm(vecCross(forward, worldUp));
    if (Math.hypot(right[0], right[1], right[2]) < 1e-6) {
      right = [1, 0, 0];
    }
    const up = vecNorm(vecCross(right, forward));
    return { camPos, forward, right, up };
  };

  const distanceBudget = () => {
    const extraRadius = Math.max(0, state.radius - state.zoomReferenceRadius);
    const dynamicFar = state.farDistance + extraRadius * state.zoomFarDistanceScale;
    const farRatio = dynamicFar / state.farDistance;
    const dynamicMaxSteps = clamp(
      Math.ceil(state.maxSteps * farRatio),
      state.maxSteps,
      state.maxRayStepsCap
    );
    return { dynamicFar, dynamicMaxSteps };
  };

  const setQuality = (key) => {
    const preset = qualityPresets[key] || qualityPresets["2"];
    state.stepSize = preset.stepSize;
    state.maxSteps = preset.maxSteps;
    if (qualityNode) {
      qualityNode.value = key;
    }
    writeStatus(`Quality: ${preset.label}`);
  };

  const toWebGL2Source = (source) => {
    let out = source.replace(/\r\n/g, "\n");
    out = out.replace(/#version\s+330\s+core/, "#version 300 es");
    if (!/precision\s+highp\s+float\s*;/.test(out)) {
      out = out.replace(
        "#version 300 es",
        "#version 300 es\nprecision highp float;\nprecision highp int;"
      );
    }
    return out;
  };

  const fetchFirst = async (paths) => {
    let lastError = null;
    for (const path of paths) {
      try {
        const response = await fetch(path);
        if (response.ok) {
          return await response.text();
        }
        lastError = new Error(`${path} -> HTTP ${response.status}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("Unable to fetch shader source.");
  };

  const createShader = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error("Failed to allocate shader.");
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "Unknown shader compile error";
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  };

  const createProgram = (gl, vertexSource, fragmentSource) => {
    const vert = createShader(gl, gl.VERTEX_SHADER, vertexSource);
    const frag = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) {
      throw new Error("Failed to allocate WebGL program.");
    }
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || "Unknown program link error";
      gl.deleteProgram(program);
      throw new Error(log);
    }
    return program;
  };

  const uniformNames = [
    "u_resolution",
    "u_time",
    "u_cam_pos",
    "u_cam_forward",
    "u_cam_right",
    "u_cam_up",
    "u_fov_y",
    "u_black_hole_radius",
    "u_black_hole_spin",
    "u_use_full_kerr",
    "u_disk_inner_radius",
    "u_disk_outer_radius",
    "u_disk_half_thickness",
    "u_step_size",
    "u_max_steps",
    "u_exposure",
    "u_far_distance",
    "u_show_grid",
    "u_grid_height",
    "u_grid_depth",
    "u_grid_extent",
    "u_grid_spacing",
    "u_grid_line_width",
    "u_grid_glow",
    "u_sun_position",
    "u_sun_radius",
    "u_sun_color",
    "u_sun_intensity",
    "u_voxel_mode",
    "u_voxel_size"
  ];

  const bootControls = () => {
    qualityNode?.addEventListener("change", () => setQuality(qualityNode.value));
    exposureNode?.addEventListener("input", () => {
      state.exposure = Number(exposureNode.value);
    });
    voxelSizeNode?.addEventListener("input", () => {
      state.voxelSize = Number(voxelSizeNode.value);
    });
    spinNode?.addEventListener("change", () => {
      state.spinningMode = spinNode.checked;
    });
    kerrNode?.addEventListener("change", () => {
      state.useFullKerr = kerrNode.checked;
    });
    gridNode?.addEventListener("change", () => {
      state.showGrid = gridNode.checked;
    });
    voxelNode?.addEventListener("change", () => {
      state.voxelMode = voxelNode.checked;
    });
    pauseNode?.addEventListener("change", () => {
      state.paused = pauseNode.checked;
    });
    resetViewNode?.addEventListener("click", () => {
      state.yaw = (215 * Math.PI) / 180;
      state.pitch = (-6 * Math.PI) / 180;
      state.radius = 16;
    });

    window.addEventListener("keydown", (event) => {
      if (event.repeat) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "1" || key === "2" || key === "3") {
        setQuality(key);
      } else if (key === "b") {
        state.spinningMode = !state.spinningMode;
        if (spinNode) {
          spinNode.checked = state.spinningMode;
        }
      } else if (key === "k") {
        state.useFullKerr = !state.useFullKerr;
        if (kerrNode) {
          kerrNode.checked = state.useFullKerr;
        }
      } else if (key === "g") {
        state.showGrid = !state.showGrid;
        if (gridNode) {
          gridNode.checked = state.showGrid;
        }
      } else if (key === "v") {
        state.voxelMode = !state.voxelMode;
        if (voxelNode) {
          voxelNode.checked = state.voxelMode;
        }
      } else if (event.code === "Space") {
        event.preventDefault();
        state.paused = !state.paused;
        if (pauseNode) {
          pauseNode.checked = state.paused;
        }
      }
    });
  };

  const bootPointerCamera = () => {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onMove = (x, y) => {
      if (!dragging) {
        return;
      }
      const dx = x - lastX;
      const dy = y - lastY;
      lastX = x;
      lastY = y;
      const sensitivity = 0.0038;
      state.yaw += dx * sensitivity;
      state.pitch = clamp(state.pitch - dy * sensitivity, (-88 * Math.PI) / 180, (88 * Math.PI) / 180);
    };

    canvas.addEventListener("pointerdown", (event) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => onMove(event.clientX, event.clientY));
    canvas.addEventListener("pointerup", (event) => {
      dragging = false;
      canvas.releasePointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointercancel", () => {
      dragging = false;
    });

    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const zoomScale = Math.exp(event.deltaY * 0.0012);
        state.radius = clamp(state.radius * zoomScale, 3.0, 180.0);
      },
      { passive: false }
    );
  };

  const init = async () => {
    writeStatus("Initializing WebGL2 context...");
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false
    });
    if (!gl) {
      throw new Error("WebGL2 not available in this browser.");
    }

    const [vertexRaw, fragmentRaw] = await Promise.all([
      fetchFirst(["./shaders/fullscreen.vert", "../BlackHoleSim/shaders/fullscreen.vert"]),
      fetchFirst(["./shaders/blackhole.frag", "../BlackHoleSim/shaders/blackhole.frag"])
    ]);

    const program = createProgram(gl, toWebGL2Source(vertexRaw), toWebGL2Source(fragmentRaw));
    const vao = gl.createVertexArray();
    if (!vao) {
      throw new Error("Failed to create vertex array.");
    }
    gl.bindVertexArray(vao);
    gl.useProgram(program);

    const uniforms = {};
    uniformNames.forEach((name) => {
      uniforms[name] = gl.getUniformLocation(program, name);
    });

    const set1f = (name, v) => {
      const loc = uniforms[name];
      if (loc !== null) {
        gl.uniform1f(loc, v);
      }
    };
    const set1i = (name, v) => {
      const loc = uniforms[name];
      if (loc !== null) {
        gl.uniform1i(loc, v);
      }
    };
    const set2f = (name, a, b) => {
      const loc = uniforms[name];
      if (loc !== null) {
        gl.uniform2f(loc, a, b);
      }
    };
    const set3f = (name, a, b, c) => {
      const loc = uniforms[name];
      if (loc !== null) {
        gl.uniform3f(loc, a, b, c);
      }
    };

    bootControls();
    bootPointerCamera();
    setQuality("2");
    writeStatus("Running. Drag to orbit, scroll to zoom.");

    let prev = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let fpsTimer = 0;

    const render = (now) => {
      const dt = Math.min((now - prev) * 0.001, 0.05);
      prev = now;
      if (!state.paused) {
        state.time += dt;
      }

      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      gl.viewport(0, 0, width, height);
      gl.useProgram(program);

      const { camPos, forward, right, up } = cameraVectors();
      const { dynamicFar, dynamicMaxSteps } = distanceBudget();

      set2f("u_resolution", width, height);
      set1f("u_time", state.time);
      set3f("u_cam_pos", camPos[0], camPos[1], camPos[2]);
      set3f("u_cam_forward", forward[0], forward[1], forward[2]);
      set3f("u_cam_right", right[0], right[1], right[2]);
      set3f("u_cam_up", up[0], up[1], up[2]);
      set1f("u_fov_y", state.fovY);

      set1f("u_black_hole_radius", state.blackHoleRadius);
      set1f("u_black_hole_spin", state.spinningMode ? state.blackHoleSpin : 0.0);
      set1i("u_use_full_kerr", state.useFullKerr ? 1 : 0);
      set1f("u_disk_inner_radius", state.diskInnerRadius);
      set1f("u_disk_outer_radius", state.diskOuterRadius);
      set1f("u_disk_half_thickness", state.diskHalfThickness);

      set1f("u_step_size", state.stepSize);
      set1i("u_max_steps", dynamicMaxSteps);
      set1f("u_exposure", state.exposure);
      set1f("u_far_distance", dynamicFar);

      set1i("u_show_grid", state.showGrid ? 1 : 0);
      set1f("u_grid_height", state.gridHeight);
      set1f("u_grid_depth", state.gridDepth);
      set1f("u_grid_extent", state.gridExtent);
      set1f("u_grid_spacing", state.gridSpacing);
      set1f("u_grid_line_width", state.gridLineWidth);
      set1f("u_grid_glow", state.gridGlow);

      set3f("u_sun_position", state.sunPosition[0], state.sunPosition[1], state.sunPosition[2]);
      set1f("u_sun_radius", state.sunRadius);
      set3f("u_sun_color", state.sunColor[0], state.sunColor[1], state.sunColor[2]);
      set1f("u_sun_intensity", state.sunIntensity);

      set1i("u_voxel_mode", state.voxelMode ? 1 : 0);
      set1f("u_voxel_size", state.voxelSize);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      fpsFrames += 1;
      fpsAccum += dt;
      fpsTimer += dt;
      if (fpsTimer >= 0.4) {
        const fps = fpsFrames / Math.max(fpsAccum, 1e-6);
        if (fpsNode) {
          fpsNode.textContent = `FPS: ${fps.toFixed(1)}`;
        }
        if (resNode) {
          resNode.textContent = `Resolution: ${width} x ${height}`;
        }
        fpsFrames = 0;
        fpsAccum = 0;
        fpsTimer = 0;
      }

      requestAnimationFrame(render);
    };

    requestAnimationFrame(render);
  };

  init().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    writeStatus(`WebGL init failed: ${message}`);
    // Keep details in console for shader debugging.
    console.error(error);
  });
})();
