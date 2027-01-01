/* The first screen shows a picture of the field, drawn with real light (src/world). This draws only what moves in front of it, on a clear canvas: the
   payments, and the keys under the pointer. It begins with the payments that are in the picture, while the page changes to the same picture without them.
   Colours and shadows of the floor come from the picture, so a moving key looks like the ones that rest. */
(() => {
  const ROWS = ['##.##.##.#######.#######.#######.##...##', '##.##.##.#######.#######.#######.##...##', '##.##....##......##...##.##......##...##', '##.#####.#######.#######.#######.#######', '##.#####.#######.#######.#######.#######', '##.......##......##...##......##.##...##', '########.#######.##...##.#######.##...##', '########.#######.##...##.#######.##...##']
  const LIME = 0, ORANGE = 1, BLUE = 2, PINK = 3, AGENTS = [[0.539, 0.913, 0.042], [1, 0.147, 0.025], [0.105, 0.198, 1], [1, 0.332, 0.597]] // in linear light
  const TALL = 2.4, LIFT = 0.8, LONG = 15 // the height of the letters, of a payment, and how many keys its trail has
  const COMMON = String.raw`#version 300 es
    precision highp float; precision highp sampler2D; uniform mat4 eye; uniform vec4 fit;
    vec4 board(vec3 p) { return eye * vec4(p, 1.); }
    vec4 screen(vec4 q) { return vec4(q.x * fit.x, q.y * fit.y + q.w * fit.z, q.zw); }`
  // A key in front of the picture. Its upper side takes the picture of the place where it rests.
  const KEY = [COMMON + String.raw`
    layout(location=0) in vec3 at; layout(location=1) in vec3 n; layout(location=2) in vec4 cell; layout(location=3) in vec4 tint; // cell: x, z, height, heat
    out vec3 rest, normal; out float low; flat out vec4 color;
    void main() {
      vec3 p = vec3(cell.x + .5 + at.x, max(0., cell.z + at.y), cell.y + .5 + at.z); if (at.y < -1.) p.y = 0.;
      rest = board(vec3(p.x, max(-.06, at.y), p.z)).xyw; normal = n; low = p.y; color = vec4(tint.rgb, cell.w); gl_Position = screen(board(p));
    }`, String.raw`#version 300 es
    precision highp float; uniform sampler2D picture; uniform vec4 crop; in vec3 rest, normal; in float low; flat in vec4 color; out vec4 o;
    void main() {
      vec3 floor_ = pow(texture(picture, (rest.xy / rest.z * vec2(.5, -.5) + .5) * crop.xy + crop.zw).rgb, vec3(2.2)), c; float heat = color.a, m = min(1., heat * 1.15), lum = dot(floor_, vec3(.33)), day = clamp(lum / .85, .3, 1.);
      if (lum < .2) { floor_ = mix(vec3(.8), floor_, smoothstep(.05, .2, lum)); day = 1.; } c = floor_; // a letter hides the place where this key rests
      if (normal.y > .5) c = mix(c, color.rgb * (.3 + .86 * c), m);
      else { bool front = normal.z > .5; vec3 w = front ? vec3(.50, .54, .62) : vec3(.80, .83, .88); c = mix(w * day, color.rgb * (front ? .74 : .92) * (.4 + .6 * day), m) * mix(.72, 1., smoothstep(0., .5, low)); }
      o = vec4(pow(c, vec3(1. / 2.2)), 1.);
    }`]
  // Light and shadow of a payment on the floor around it
  const POOL = [COMMON + String.raw`
    layout(location=2) in vec4 cell; layout(location=3) in vec4 tint; out vec2 p; flat out vec4 color; flat out float h;
    void main() { vec2 c = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2. - 1.; p = c * 3.4 + vec2(.5, .3); color = vec4(tint.rgb, cell.w); h = cell.z; gl_Position = screen(board(vec3(cell.x + .5 + p.x, 0., cell.y + .5 + p.y))); }`, String.raw`#version 300 es
    precision highp float; in vec2 p; flat in vec4 color; flat in float h; out vec4 o;
    void main() {
      float shade = 0.; for (int i = 0; i < 12; i++) { float t = (float(i) + .5) / 12. * h; vec2 q = abs(p - vec2(1.76, 1.) * t) - .46; shade = max(shade, (1. - smoothstep(-.06 - .12 * t, .1 + .42 * t, max(q.x, q.y))) * (1. - .25 * t)); }
      vec2 q = max(abs(p) - .45, 0.); float far = length(q), near = color.a * h / .8 * (.44 * exp(-far * 2.6) + .1 * exp(-far * 1.1)) * smoothstep(3., 1.4, far); shade *= .34 * smoothstep(0., .25, h);
      vec3 c = pow(color.rgb, vec3(1. / 2.2)); float a = near + shade * (1. - near); o = vec4(c * near + vec3(.30, .36, .50) * shade * (1. - near), a);
    }`]
  // The letters are in the picture. They hide what is behind them, and payments next to them colour their sides.
  const WALL = [COMMON + String.raw`
    layout(location=0) in vec3 at; layout(location=1) in vec3 n; layout(location=2) in vec4 cell; out vec3 p; flat out vec3 normal;
    void main() { p = vec3(cell.x + .5 + at.x, at.y < -1. ? 0. : cell.z + at.y, cell.y + .5 + at.z); normal = n; gl_Position = screen(board(p)); }`, String.raw`#version 300 es
    precision highp float; uniform sampler2D state; uniform vec4 area; in vec3 p; flat in vec3 normal; out vec4 o;
    // The sides are polished: a place on them shows the floor that the camera would see there in a mirror, a little blurred. state: the light of each key (square root) and how far it is raised
    void main() {
      o = vec4(0.); if (normal.y > .5) return; vec2 way = normal.z > .5 ? vec2(.41, 1.18) : vec2(-.41, -1.18); vec3 sum = vec3(0.);
      for (int i = 0; i < 9; i++) {
        vec2 j = vec2(i % 3 - 1, i / 3 - 1); float w = i == 4 ? .25 : j.x * j.y == 0. ? .125 : .0625;
        vec4 low = texture(state, (p.xz + way * p.y + j * (.34 + .2 * p.y) - area.xy) / area.zw), high = texture(state, (p.xz + way * max(0., p.y - .75) + normal.xz * .3 + j * (.3 + .16 * p.y) - area.xy) / area.zw);
        sum += w * (low.rgb * low.rgb + 1.3 * high.rgb * high.rgb * high.a * smoothstep(-.1, .5, p.y));
      }
      vec3 c = pow(min(sum * .62, vec3(1.)), vec3(1. / 2.2)); o = vec4(c, max(c.r, max(c.g, c.b)));
    }`]

  /** Triangles of one key: a flat top, a slanted edge and the sides that can be seen. */
  function shape() {
    const a = 0.43, b = 0.5, e = -0.055, low = -3, out = [], quad = (p, n) => { for (const i of [0, 1, 2, 0, 2, 3]) out.push(...p[i], ...n) }
    quad([[-a, 0, -a], [-a, 0, a], [a, 0, a], [a, 0, -a]], [0, 1, 0]); const s = 0.6, u = 0.8
    quad([[-a, 0, a], [-b, e, b], [b, e, b], [a, 0, a]], [0, u, s]); quad([[-a, 0, -a], [-b, e, -b], [-b, e, b], [-a, 0, a]], [-s, u, 0]); quad([[a, 0, a], [b, e, b], [b, e, -b], [a, 0, -a]], [s, u, 0]); quad([[a, 0, -a], [b, e, -b], [-b, e, -b], [-a, 0, -a]], [0, u, -s])
    quad([[-b, e, b], [-b, low, b], [b, low, b], [b, e, b]], [0, 0, 1]); quad([[-b, e, -b], [-b, low, -b], [-b, low, b], [-b, e, b]], [-1, 0, 0]); quad([[b, e, b], [b, low, b], [b, low, -b], [b, e, -b]], [1, 0, 0])
    return new Float32Array(out)
  }
  const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }

  /* The camera of the pictures. It sees a drawing board of 1600 x 1000 (wide) or 390 x 390 (phone), and the screen shows a part of it. units: how much of this the picture shows from left to right, and tall: from top to bottom.
     first: the payments of the picture, as [way, colour, x, z]. A way is a list of corners. gaps: the places between the letters, where a payment from the pointer goes to. */
  const T = -60, E = 70, L = -60, R = 110 // far outside of the screen
  const VIEWS = {
    wide: { size: [1600, 1000], half: 23, look: [18.3, 0, 8.5], from: [-0.35, 0.85, 1], rows: ROWS, units: (ratio) => 1000 * ratio, tall: 1000, most: 13, gaps: [8, 16, 24, 32],
      ways: [[[8, E], [8, 2]], [[16, E], [16, 12], [24, 12], [24, 4]], [[R, 14], [32, 14], [32, 4]], [[24, T], [24, 3]], [[36, E], [36, 5]], [[L, -3], [16, -3], [16, 3]], [[30, E], [30, 11], [16, 11], [16, 4]], [[L, 10], [8, 10], [8, 5]], [[R, -6], [32, -6], [32, 2]], [[20, E], [20, 5]], [[R, 9], [40, 9], [40, 4]], [[L, 3], [-1, 3]], [[12, T], [12, -1]], [[36, T], [36, 2]], [[R, -2], [40, -2], [40, 3]], [[3, E], [3, 8]]],
      first: [[0, LIME, 8, 11], [1, ORANGE, 17, 12], [2, BLUE, 33, 14], [3, PINK, 24, -3], [4, ORANGE, 36, 5], [5, BLUE, 3, -3], [6, PINK, 19, 11]] },
    phone: { size: [390, 390], half: 8.3, look: [4.4, 0, 3.9], from: [-0.35, 0.85, 1], rows: ROWS.map((r) => r.slice(0, 8)), units: () => 390, tall: 400, most: 5, gaps: [2, 8],
      ways: [[[8, E], [8, 2]], [[L, 10], [8, 10], [8, 5]], [[R, -3], [5, -3], [5, 2]], [[2, T], [2, 4]], [[R, 6], [8, 6]], [[L, 3], [-1, 3]], [[4, E], [4, 8]], [[R, 11], [8, 11], [8, 4]]],
      first: [[0, ORANGE, 8, 3], [1, BLUE, 1, 10], [2, PINK, 6, -3]] },
  }

  /** picture: the loaded picture without payments. Returns null if the device cannot do this with its graphics processor. */
  function start(canvas, picture, { area = canvas } = {}) {
    let ratio = Math.min(devicePixelRatio || 1, 2)
    const gl = canvas.getContext('webgl2', { antialias: true, failIfMajorPerformanceCaveat: true })
    if (!gl || /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) return null
    const program = ([vertex, fragment]) => {
      const p = gl.createProgram()
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
      gl.linkProgram(p); const at = {}; return { p, at: (n) => (at[n] ??= gl.getUniformLocation(p, n)) }
    }
    const keys = program(KEY), pools = program(POOL), walls = program(WALL), box = shape(), corners = box.length / 6, data = new Float32Array(8 * 1500)
    const list = (buffer) => { // the corners of a key, and a list with its places
      const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, solidBox); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12) }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer); for (const i of [2, 3]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 2) * 16); gl.vertexAttribDivisor(i, 1) } return a
    }
    const solidBox = gl.createBuffer(), moving = gl.createBuffer(), resting = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, solidBox); gl.bufferData(gl.ARRAY_BUFFER, box, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); const movers = list(moving), letters = list(resting)
    const texture = (at, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + at); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v) }
    let view, name, eye, frame, from, W, D, X0, Z0, state, solids, shown, k, crop, payments = [], next = 1
    const show = (img) => { shown = img; gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img); if (view) { resize(); draw(0) } }
    texture(0, gl.LINEAR); texture(1, gl.LINEAR); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); show(picture)
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0)

    const solid = (x, z) => view.rows[z]?.[x] === '#'
    function camera() {
      const { size, half, look } = view, tan = Math.tan(Math.PI / 20), aspect = size[0] / size[1], far = half / (tan * aspect)
      from = unit(view.from).map((v, i) => v * far + look[i]); const ahead = unit(sub(look, from)), right = unit(cross(ahead, [0, 1, 0])), up = cross(right, ahead)
      frame = { ahead, right, up, tan }; const a = 1 / (tan * aspect), b = 1 / tan, n = far * 0.3, f = far * 3, e = (v) => -dot(v, from), z = (f + n) / (f - n)
      eye = new Float32Array([right[0] * a, up[0] * b, ahead[0] * z, ahead[0], right[1] * a, up[1] * b, ahead[1] * z, ahead[1], right[2] * a, up[2] * b, ahead[2] * z, ahead[2], e(right) * a, e(up) * b, e(ahead) * z - (2 * f * n) / (f - n), e(ahead)])
    }
    /** From a place on the board to a place on the floor. */
    const floor = (x, y) => { const { size } = view, nx = (x / size[0]) * 2 - 1, ny = 1 - (y / size[1]) * 2, d = frame.ahead.map((v, i) => v + frame.right[i] * nx * frame.tan * (size[0] / size[1]) + frame.up[i] * ny * frame.tan), t = -from[1] / d[1]; return [from[0] + d[0] * t, from[2] + d[2] * t] }
    function build(w, h) {
      const now = w < 560 ? 'phone' : 'wide', changed = now !== name
      if (changed) {
        name = now; view = VIEWS[name]; camera(); const o = []; view.rows.forEach((r, z) => [...r].forEach((c, x) => { if (c === '#' || (z < 2 && (x === 6 || x === 7))) o.push(x, z, TALL, 0, 0, 0, 0, 0) }))
        solids = o.length / 8; gl.bindBuffer(gl.ARRAY_BUFFER, resting); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o), gl.STATIC_DRAW)
      }
      // k: how many pixels of the screen one unit of the board has. crop: where the board is in the picture.
      const [sw, sh] = view.size, units = view.units(shown.naturalWidth / shown.naturalHeight); k = shown.clientWidth / units; crop = [sw / units, sh / view.tall, (1 - sw / units) / 2, 0]
      // the keys that this screen can show
      const side = w / k / 2, low = (h / k) * 0.9, edge = [[sw / 2 - side, 0], [sw / 2 + side, 0], [sw / 2 - side, low], [sw / 2 + side, low]].map(([x, y]) => floor(x, y)), xs = edge.map((c) => c[0]), zs = edge.map((c) => c[1])
      X0 = Math.floor(Math.min(...xs)) - 2; Z0 = Math.floor(Math.min(...zs)) - 2; W = Math.ceil(Math.max(...xs)) + 2 - X0; D = Math.ceil(Math.max(...zs)) + 2 - Z0; state = new Uint8Array(W * D * 4)
      gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, D, 0, gl.RGBA, gl.UNSIGNED_BYTE, state)
      if (changed) { payments = []; for (const [way, color, x, z] of view.first) pay(view.ways[way], color, [x, z]) }
    }
    const inside = ([x, z]) => x >= X0 && z >= Z0 && x < X0 + W && z < Z0 + D
    /** Starts a payment outside of the screen or at the place 'at'. */
    function pay(way = view.ways[Math.floor(Math.random() * view.ways.length)], color = Math.floor(Math.random() * 4), at) {
      const cells = []; for (let i = 1; i < way.length; i++) { let [x, z] = way[i - 1]; const [a, b] = way[i], dx = Math.sign(a - x), dz = Math.sign(b - z); while (x !== a || z !== b) { cells.push([x, z]); x += dx; z += dz } } cells.push(way.at(-1))
      payments.push({ cells, color, at: at ? cells.findIndex(([x, z]) => x === at[0] && z === at[1]) : Math.max(0, cells.findIndex(inside) - 1), speed: at ? 7.5 : 7 + Math.random() * 4, rest: 0 })
    }
    function move(dt) {
      if ((next -= dt) < 0 && payments.length < view.most) { pay(); next = name === 'phone' ? 1.1 : 0.55 }
      for (const p of payments) { const end = p.cells.length - 1; if (p.at < end || p.rest > 1.4) p.at += p.speed * dt; if (p.at >= end && p.rest <= 1.4) { p.at = end; p.rest += dt } } // a payment that has arrived rests for a moment
      payments = payments.filter((p) => p.at < p.cells.length + LONG)
    }
    const hand = { x: 0, z: 0, to: [0, 0], strength: 0, inside: false }, rings = []
    function draw(dt) {
      hand.strength += ((hand.inside ? 1 : 0) - hand.strength) * Math.min(1, dt * 5); hand.x += (hand.to[0] - hand.x) * Math.min(1, dt * 10); hand.z += (hand.to[1] - hand.z) * Math.min(1, dt * 10)
      for (const r of rings) r.t += dt; while (rings[0]?.t > 2.2) rings.shift()
      // every key that does not look like in the picture: x, z, height, heat, colour
      const cells = new Map(), key = (x, z) => { if (!inside([x, z]) || solid(x, z) || (z < 2 && z >= 0 && (x === 6 || x === 7))) return null; const i = (z - Z0) * W + x - X0; let c = cells.get(i); if (!c) cells.set(i, (c = { x, z, h: 0, heat: 0, color: 0, lift: 0 })); return c }
      for (const p of payments) for (let i = Math.max(0, Math.floor(p.at) - LONG + 1); i <= Math.min(p.cells.length - 1, Math.floor(p.at) + 1); i++) {
        const u = p.at - i, heat = u < 0 ? Math.min(1, (1 + u) * 3) : 1 - u / LONG, lift = u < 0 ? 1 + u : Math.max(0, 1 - u / 2); if (heat <= 0) continue
        const c = key(...p.cells[i]); if (!c) continue; if (heat > c.heat) { c.heat = heat; c.color = p.color } c.lift = Math.max(c.lift, lift)
      }
      const hill = (x, z, r, height) => { for (let b = Math.ceil(z - r - 0.5); b <= z + r - 0.5; b++) for (let a = Math.ceil(x - r - 0.5); a <= x + r - 0.5; a++) { const h = height(Math.hypot(a + 0.5 - x, b + 0.5 - z)); if (h > 0.01) { const c = key(a, b); if (c) c.h += h } } }
      if (hand.strength > 0.01) hill(hand.x, hand.z, 5.5, (d) => (d < 5.5 ? 0.85 * hand.strength * (0.5 + 0.5 * Math.cos((d / 5.5) * Math.PI)) : 0))
      for (const r of rings) { const far = r.t * 15, soft = 0.8 * Math.max(0, 1 - r.t / 2.2); hill(r.x, r.z, far + 2, (d) => (Math.abs(d - far) < 2 ? soft * (0.5 + 0.5 * Math.cos(((d - far) / 2) * Math.PI)) : 0)) }
      state.fill(0); let n = 0, m = 0
      const put = (c, h, heat) => { const t = AGENTS[c.color], i = 8 * n++; data[i] = c.x; data[i + 1] = c.z; data[i + 2] = h; data[i + 3] = heat; data[i + 4] = t[0]; data[i + 5] = t[1]; data[i + 6] = t[2] }
      for (const c of cells.values()) if (c.lift > 0.02 && n < 200) put(c, c.lift * LIFT, c.heat); m = n // these give light and shadow
      for (const [i, c] of cells) { if (n >= 1500) break; put(c, c.h + c.lift * LIFT, c.heat); if (c.heat) { const s = Math.min(1, 0.42 * c.heat ** 2.2 + c.lift), t = AGENTS[c.color]; for (let j = 0; j < 3; j++) state[i * 4 + j] = 255 * Math.sqrt(t[j] * s); state[i * 4 + 3] = c.lift * 255 } }

      const w = canvas.clientWidth, h = canvas.clientHeight, y = (view.size[1] * k) / h
      gl.activeTexture(gl.TEXTURE0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, D, gl.RGBA, gl.UNSIGNED_BYTE, state)
      gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 8)
      gl.viewport(0, 0, canvas.width, canvas.height); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const use = (p) => { gl.useProgram(p.p); gl.uniformMatrix4fv(p.at('eye'), false, eye); gl.uniform4f(p.at('fit'), (view.size[0] * k) / w, y, 1 - y, 0) }
      const wall = () => { use(walls); gl.bindVertexArray(letters); gl.uniform1i(walls.at('state'), 0); gl.uniform4f(walls.at('area'), X0, Z0, W, D); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, solids) }
      gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2); wall(); gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true)
      gl.bindVertexArray(movers); gl.depthMask(false); use(pools); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m); gl.depthMask(true)
      use(keys); gl.uniform1i(keys.at('picture'), 1); gl.uniform4f(keys.at('crop'), ...crop); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, n)
      wall()
    }
    function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; build(w, h); canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio) }
    const place = (e) => { const b = canvas.getBoundingClientRect(); return floor(view.size[0] / 2 + (e.clientX - b.left - b.width / 2) / k, (e.clientY - b.top) / k) }
    const off = new AbortController(), on = (e, f) => area.addEventListener(e, f, { passive: true, signal: off.signal })
    on('pointermove', (e) => { if (e.pointerType === 'touch') return; hand.to = place(e); if (!hand.inside && hand.strength < 0.05) [hand.x, hand.z] = hand.to; hand.inside = e.clientY - canvas.getBoundingClientRect().top < 740 * k })
    on('pointerleave', () => { hand.inside = false })
    on('click', (e) => { // a click sends a payment
      if (e.target.closest('a, button') || !playing) return; const [x, z] = place(e), a = Math.floor(x), b = Math.floor(z); rings.push({ x, z, t: 0 }); const gap = view.gaps.reduce((p, q) => (Math.abs(q - a) < Math.abs(p - a) ? q : p))
      pay(b < 0 ? [[a, b], [gap, b], [gap, 3]] : b > 7 ? [[a, b], [gap, b], [gap, 4]] : [[a, b], [a, 9], [gap, 9], [gap, 4]], undefined, [a, b])
    })
    let playing = false, visible = true, last = 0, id = 0, sum = 0, frames = 0, gone = false
    resize(); draw(0)
    const field = { /** Takes another picture of the floor. */ show, play() { playing = true; wake() }, pause() { playing = false }, /** Called when the device is too slow for this. */ onslow: null, end() { gone = true; playing = false; off.abort(); gl.getExtension('WEBGL_lose_context')?.loseContext() } }
    // A slow device gets fewer pixels first. If that is not enough, the picture stays.
    const watch = (dt) => { if (dt > 0.25) return; sum += dt; if (++frames < 30) return; const mean = sum / frames; sum = frames = 0; if (mean > 0.021 && ratio > 1) { ratio = Math.max(1, ratio - 0.5); resize() } else if (mean > 0.034) field.onslow?.() }
    const loop = (now) => { id = 0; if (!playing || !visible || gone) return; const dt = (now - last) / 1000; last = now; watch(dt); move(Math.min(0.05, dt)); draw(Math.min(0.05, dt)); id = requestAnimationFrame(loop) }
    const wake = () => { if (playing && visible && !id && !gone) { last = performance.now(); id = requestAnimationFrame(loop) } }
    new ResizeObserver(() => requestAnimationFrame(() => { if (!gone) { resize(); draw(0) } })).observe(canvas)
    new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; wake() }).observe(canvas); document.addEventListener('visibilitychange', () => { visible = !document.hidden; wake() }, { signal: off.signal })
    canvas.addEventListener('webglcontextlost', () => { if (!gone) { gone = true; field.onslow?.() } })
    return field
  }
  window.LeashField = { start }
})()
