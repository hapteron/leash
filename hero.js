/* The field of keys on the first screen. The page shows a picture of its first moment, hero-wide or hero-phone, and this draws the same moment and goes on
   from there, if the device can do it. About 6,000 keys are drawn at once; only the few that carry a payment are touched by the program. */
(() => {
  const ROWS = ['##.##.##.#######.#######.#######.##...##', '##.##.##.#######.#######.#######.##...##', '##.##....##......##...##.##......##...##', '##.#####.#######.#######.#######.#######', '##.#####.#######.#######.#######.#######', '##.......##......##...##......##.##...##', '########.#######.##...##.#######.##...##', '########.#######.##...##.#######.##...##']
  const AGENTS = [[0.539, 0.913, 0.042], [1, 0.147, 0.025], [0.105, 0.198, 1], [1, 0.332, 0.597]] // lime, orange, blue, pink in linear light
  const VERTEX = String.raw`#version 300 es
    layout(location=0) in vec3 at; layout(location=1) in vec3 n; layout(location=2) in vec3 cell; // cell: x, z, and 1 for a key of the logo
    uniform mat4 eye; uniform vec4 fit, hand, ring[3]; uniform float time; uniform vec2 corner; uniform highp sampler2D state;
    out vec3 p, normal; out vec2 key; flat out vec4 lit; flat out float solid, h;
    void main() {
      vec2 c = cell.xy + .5; lit = texelFetch(state, ivec2(cell.xy - corner), 0); solid = cell.z;
      float wave = sin(c.x * .16 + time * .55) * cos(c.y * .21 - time * .4) + .6 * sin(c.x * .07 - c.y * .13 + time * .35);
      h = mix(wave * .34, 1.7 + wave * .1, solid) + lit.b * .8;
      float d = distance(c, hand.xy); if (d < 7.) h += mix(.95, -.85, solid) * (.5 + .5 * cos(d / 7. * 3.14159)) * hand.z;
      for (int i = 0; i < 3; i++) { float r = distance(c, ring[i].xy) - ring[i].z * 15.; if (r > -5. && r < 2.) h += cos(r * .9) * .55 * max(0., 1. - ring[i].z / 3.) * ring[i].w; }
      key = at.xz; normal = n; p = vec3(c.x + at.x, h + at.y, c.y + at.z);
      vec4 q = eye * vec4(p, 1.); gl_Position = vec4(q.x * fit.x, q.y * fit.y + q.w * fit.z, q.zw);
    }`
  const FRAGMENT = String.raw`#version 300 es
    precision highp float; precision highp sampler2D;
    in vec3 p, normal; in vec2 key; flat in vec4 lit; flat in float solid, h;
    uniform sampler2D light, state; uniform vec4 area; uniform vec2 corner; uniform vec3 agent[4], from; out vec4 color;
    vec3 tint(vec4 s) { return agent[int(s.r * 3. + .5)]; }
    void main() {
      vec3 n = normalize(normal), sun = normalize(vec3(-.7, .72, .2)); float y = p.y - h;
      vec2 l = texture(light, (p.xz - area.xy) / area.zw).rg; float direct = max(0., dot(n, sun)), sky = .5 + .5 * n.y;
      vec3 c;
      if (solid > .5) {
        // black keys: the sky shines on their edges, and a payment next to them colours their sides
        vec3 look = normalize(from - p), r = reflect(-look, n);
        float soft = smoothstep(.62, .97, dot(r, vec3(-.503, .704, -.503))), rim = smoothstep(.72, .98, n.y) * (1. - step(.995, n.y));
        c = vec3(.0042) + vec3(.020, .0205, .0215) * soft + vec3(.040, .041, .045) * rim * (.3 + direct);
        if (n.y < .5) c = vec3(.0016) + vec3(.0045) * smoothstep(-1.7, 0., y) + vec3(.02) * smoothstep(-.16, -.12, y);
        if (n.y < .5) { ivec2 q = ivec2(floor(p.xz + n.xz * .6) - corner); vec4 s = texelFetch(state, clamp(q, ivec2(0), textureSize(state, 0) - 1), 0); c += tint(s) * s.g * .42 * exp(-max(0., p.y) * 1.7); }
      } else {
        vec3 base = mix(vec3(.80, .815, .842), tint(lit), lit.g);
        vec3 day = vec3(1., .985, .955) * l.r * direct * .66 + vec3(.57, .583, .612) * (.62 + .5 * sky) * l.g;
        c = base * day * mix(1., .74, smoothstep(-.01, -.1, y) * step(n.y, .95));
        c *= mix(1., mix(.45, .9, smoothstep(-1., .05, y)), step(n.y, .5)); // sides of raised keys
        c += tint(lit) * lit.g * .12;
      }
      color = vec4(pow(c, vec3(1. / 2.2)), 1.);
    }`
  // The shadows of the logo on the floor, drawn once: how much of the sun (r) and of the sky (g) a place can see.
  const LIGHT = String.raw`#version 300 es
    precision highp float; precision highp sampler2D; uniform sampler2D mask; uniform vec4 area; uniform vec2 size; out vec4 color;
    float full(vec2 q) { return smoothstep(.38, .62, texture(mask, (q + 1.) / (size + 2.)).r); }
    void main() {
      vec2 q = area.xy + gl_FragCoord.xy / vec2(768., 384.) * area.zw; float sun = 0., sky = 0.;
      for (int a = 0; a < 6; a++) for (int b = 0; b < 6; b++) { // a sun with an extent, so that shadows get softer with the distance
        vec2 go = vec2(-.7, .2) + .3 * (vec2(a, b) / 5. - .5); float open = 1.;
        for (int k = 1; k < 13; k++) { float t = float(k) * .2; open = min(open, 1. - full(q + go * t)); }
        sun += open / 36.;
      }
      for (int a = 0; a < 16; a++) { float w = float(a) * .3927 + .2, shut = 0.; for (int k = 1; k < 13; k++) { float t = float(k) * .25; shut = max(shut, full(q + vec2(cos(w), sin(w)) * t) * 1.45 / sqrt(t * t + 2.9)); } sky += (1. - shut) / 16.; }
      color = vec4(sun, sky, 0., 1.);
    }`
  const MAP = [768, 384]

  /** Triangles of one key: a flat top, a slanted edge and the two sides that can be seen. */
  function shape() {
    const a = 0.445, b = 0.5, low = -0.1, out = []
    const quad = (p, n, m = n) => { const v = [p[0], n, p[1], n, p[2], m, p[0], n, p[2], m, p[3], m]; for (const x of v) out.push(...x) }
    quad([[-a, 0, -a], [-a, 0, a], [a, 0, a], [a, 0, -a]], [0, 1, 0])
    const s = 0.62, u = 0.78
    quad([[-a, 0, a], [-b, low, b], [b, low, b], [a, 0, a]], [0, u, s]); quad([[a, 0, -a], [b, low, -b], [-b, low, -b], [-a, 0, -a]], [0, u, -s])
    quad([[-a, 0, -a], [-b, low, -b], [-b, low, b], [-a, 0, a]], [-s, u, 0]); quad([[a, 0, a], [b, low, b], [b, low, -b], [a, 0, -a]], [s, u, 0])
    quad([[-b, low, b], [-b, -3, b], [b, -3, b], [b, low, b]], [0, 0, 1]); quad([[-b, low, -b], [-b, -3, -b], [-b, -3, b], [-b, low, b]], [-1, 0, 0]); quad([[b, low, b], [b, -3, b], [b, -3, -b], [b, low, -b]], [1, 0, 0])
    return new Float32Array(out)
  }

  const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }

  /** The camera sees a drawing board of 1600 x 1000 (wide) or 390 x 390 (phone). The screen shows a part of it, as the picture in the page does. */
  const VIEWS = {
    wide: { size: [1600, 1000], half: 24.6, look: [20.4, 0, 9.8], from: [-0.22, 1.2, 1], rows: ROWS, fit: (w, h) => Math.min(w / 1600, h / 760) },
    phone: { size: [390, 390], half: 8.5, look: [4.4, 0, 3.7], from: [-0.42, 1.12, 1], rows: ROWS.map((r) => r.slice(0, 8)), fit: (w, h) => w / 390 },
  }

  function start(canvas, { area = canvas, ratio = Math.min(devicePixelRatio || 1, 2), keep = false, scale } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !keep, preserveDrawingBuffer: keep })
    const soft = (gl) => /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
    if (!gl || (!keep && soft(gl))) return null // drawing with the main processor alone would make the page slow
    const program = (vertex, fragment) => {
      const p = gl.createProgram()
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
      gl.linkProgram(p); const at = {}; return { p, at: (n) => (at[n] ??= gl.getUniformLocation(p, n)) }
    }
    const texture = (unit, w, h, data, format = [gl.RGBA8, gl.RGBA], smooth) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, format[0], w, h, 0, format[1], gl.UNSIGNED_BYTE, data); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t }
    const main = program(VERTEX, FRAGMENT), box = shape(), count = box.length / 6
    const array = gl.createVertexArray(), cells = gl.createBuffer(); gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, box, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
    gl.bindBuffer(gl.ARRAY_BUFFER, cells); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.SHORT, false, 6, 0); gl.vertexAttribDivisor(2, 1)
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.clearColor(0.933, 0.941, 0.953, 1)

    let view, name, eye, frame, W, D, X0, Z0, state, instances, payments, active, routes, lightmap, from, time
    const solid = (x, z) => view.rows[z]?.[x] === '#'

    function light() { // once for each view
      const w = view.rows[0].length, dots = new Uint8Array((w + 2) * 10); view.rows.forEach((r, z) => [...r].forEach((c, x) => { if (c === '#') dots[(z + 1) * (w + 2) + x + 1] = 255 }))
      const mask = texture(2, w + 2, 10, dots, [gl.R8, gl.RED], true)
      lightmap = [-6, -6, w + 12, 20]; const map = texture(1, MAP[0], MAP[1], null, undefined, true), f = gl.createFramebuffer(), p = program('#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.,0.,1.);}', LIGHT)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0)
      gl.useProgram(p.p); gl.uniform1i(p.at('mask'), 2); gl.uniform4fv(p.at('area'), lightmap); gl.uniform2f(p.at('size'), w, 8); gl.viewport(0, 0, ...MAP); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(mask); gl.deleteProgram(p.p)
    }
    /** From a place on the board to a place on the floor. */
    function floor(x, y) { const { size, half } = view, nx = (x / size[0]) * 2 - 1, ny = 1 - (y / size[1]) * 2, d = frame.ahead.map((v, i) => v + frame.right[i] * nx * frame.tan * (size[0] / size[1]) + frame.up[i] * ny * frame.tan), t = -from[1] / d[1]; return [from[0] + d[0] * t, from[2] + d[2] * t] }
    function camera() {
      const { size, half, look } = view, tan = Math.tan(Math.PI / 20), aspect = size[0] / size[1], far = half / (tan * aspect)
      from = unit(view.from).map((v, i) => v * far + look[i]); const ahead = unit(sub(look, from)), right = unit(cross(ahead, [0, 1, 0])), up = cross(right, ahead)
      frame = { ahead, right, up, tan }; const a = 1 / (tan * aspect), b = 1 / tan, n = 10, f = 400, e = (v) => -dot(v, from)
      eye = new Float32Array([right[0] * a, up[0] * b, -ahead[0] * -((f + n) / (n - f)), ahead[0], right[1] * a, up[1] * b, -ahead[1] * -((f + n) / (n - f)), ahead[1], right[2] * a, up[2] * b, -ahead[2] * -((f + n) / (n - f)), ahead[2], e(right) * a, e(up) * b, 0, e(ahead)])
      const z = (f + n) / (f - n); for (let i = 0; i < 3; i++) eye[i * 4 + 2] = ahead[i] * z; eye[14] = e(ahead) * z - (2 * f * n) / (f - n)
    }
    function build(w, h) {
      const next = w < 560 ? 'phone' : 'wide', k = scale ?? VIEWS[next].fit(w, h), changed = next !== name
      if (changed) { name = next; view = VIEWS[name]; camera(); light() }
      // the keys that this screen can show
      const [sw] = view.size, side = w / k / 2, low = (h / k) * 0.9, corners = [[sw / 2 - side, 0], [sw / 2 + side, 0], [sw / 2 - side, low], [sw / 2 + side, low]].map(([x, y]) => floor(x, y)), xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1])
      const x0 = Math.floor(Math.min(...xs)) - 3, x1 = Math.ceil(Math.max(...xs)) + 3, z0 = Math.floor(Math.min(...zs)) - 3, z1 = Math.ceil(Math.max(...zs)) + 3
      if (!changed && x0 >= X0 && z0 >= Z0 && x1 <= X0 + W && z1 <= Z0 + D) return
      X0 = x0; Z0 = z0; W = x1 - x0; D = z1 - z0; state = new Uint8Array(W * D * 4); active = new Map()
      const list = []; for (let z = z1 - 1; z >= z0; z--) for (let x = x0; x < x1; x++) list.push(x, z, solid(x, z) ? 1 : 0)
      instances = list.length / 3; gl.bindBuffer(gl.ARRAY_BUFFER, cells); gl.bufferData(gl.ARRAY_BUFFER, new Int16Array(list), gl.STATIC_DRAW); texture(0, W, D, state)
      // Payments run along the gaps of the logo. A way is a list of corners.
      const top = -40, end = 44, left = -48, right = 88
      routes = [[[2, top], [2, 5], [8, 5], [8, end]], [[5, top], [5, 2], [8, 2], [8, end]], [[left, 10], [8, 10], [8, top]], [[left, -3], [right, -3]], [[right, 11], [left, 11]], [[left, 14], [right, 14]], [[right, -6], [left, -6]]]
      if (name === 'wide') routes.push([[16, end], [16, 5], [11, 5]], [[16, top], [16, 2], [11, 2]], [[24, top], [24, 5], [29, 5]], [[32, end], [32, 2], [27, 2]], [[16, top], [16, 9], [36, 9], [36, 5]], [[24, end], [24, top]], [[32, top], [32, 9], [right, 9]], [[right, -2], [36, -2], [36, 2]], [[20, end], [20, 5]], [[left, 9], [20, 9], [20, 5]], [[right, 6], [40, 6], [40, -4], [left, -4]])
      payments = []; time = 0
      // The first moment is always the same, because the picture in the page shows it.
      // way, colour, and the place where the payment is in this moment
      const first = name === 'wide' ? [[0, 0, 8, 12], [7, 1, 11, 5], [8, 2, 11, 2], [10, 3, 28, 2], [15, 0, 20, 5], [5, 2, 35, 14], [4, 1, 19, 11], [14, 1, 36, 1], [3, 3, 6, -3], [6, 0, 34, -6]] : [[0, 0, 8, 9], [1, 2, 5, -3], [3, 3, -1, -3], [2, 1, 4, 10]]
      first.forEach(([route, color, x, z]) => pay(route, color, [x, z])); for (let i = 0; i < 40; i++) move(1 / 30, true); time = 0
    }
    /** Starts a payment outside of the screen, or so that it reaches the place 'to' after 40 steps. */
    function pay(route = Math.floor(Math.random() * routes.length), color = Math.floor(Math.random() * 4), to) {
      const way = routes[route % routes.length], cells = [], seen = ([x, z]) => x >= X0 && z >= Z0 && x < X0 + W && z < Z0 + D
      for (let i = 1; i < way.length; i++) { let [x, z] = way[i - 1]; const [a, b] = way[i], dx = Math.sign(a - x), dz = Math.sign(b - z); while (x !== a || z !== b) { cells.push([x, z]); x += dx; z += dz } }
      cells.push(way.at(-1)); const begin = to ? cells.findIndex(([x, z]) => x === to[0] && z === to[1]) - 13 : Math.max(0, cells.findIndex(seen) - 1)
      payments.push({ cells: cells.slice(0, cells.findLastIndex(seen) + 2), at: begin, color, speed: to ? 9.76 : 9 + Math.random() * 5, rest: 0, last: begin - 1 })
    }
    let next = 0
    function move(dt, still) {
      const light = (x, z, color, heat, lift) => { if (x < X0 || z < Z0 || x >= X0 + W || z >= Z0 + D || solid(x, z)) return; const i = (z - Z0) * W + x - X0, a = active.get(i) ?? { heat: 0, lift: 0 }; a.color = color; a.heat = Math.max(a.heat, heat); a.up = lift; active.set(i, a) }
      if (!still && (next -= dt) < 0 && payments.length < (name === 'phone' ? 6 : 16)) { pay(); next = name === 'phone' ? 0.7 : 0.3 }
      for (const a of active.values()) a.up = 0
      for (let k = payments.length - 1; k >= 0; k--) {
        const p = payments[k]; p.at = Math.min(p.at + p.speed * dt, p.cells.length - 1); const c = Math.floor(p.at)
        for (let j = Math.max(p.last + 1, c - 14, 0); j <= c; j++) light(...p.cells[j], p.color, 1 - (c - j) * 0.06, 0)
        light(...p.cells[c], p.color, 1, 1); p.last = c
        if (c === p.cells.length - 1 && (p.rest += dt) > 2.6) payments.splice(k, 1)
      }
      const fade = Math.exp(-dt * 1.55), follow = Math.min(1, dt * 12)
      for (const [i, a] of active) {
        a.heat *= fade; a.lift += (a.up - a.lift) * follow; const s = Math.min(1, a.heat * 1.25), g = s * s * (3 - 2 * s)
        if (a.heat < 0.012 && a.lift < 0.01) { active.delete(i); state[i * 4 + 1] = state[i * 4 + 2] = 0 } else { state[i * 4] = a.color * 85; state[i * 4 + 1] = g * 255; state[i * 4 + 2] = a.lift * 255 }
      }
    }
    const hand = { x: 99, z: 99, to: [99, 99], strength: 0, inside: false }, rings = []
    function draw(dt) {
      time += dt; hand.strength += ((hand.inside ? 1 : 0) - hand.strength) * Math.min(1, dt * 5); hand.x += (hand.to[0] - hand.x) * Math.min(1, dt * 9); hand.z += (hand.to[1] - hand.z) * Math.min(1, dt * 9)
      for (const r of rings) r.t += dt; while (rings[0]?.t > 3) rings.shift()
      const w = canvas.clientWidth, h = canvas.clientHeight, k = scale ?? view.fit(w, h), u = (n) => main.at(n), y = (view.size[1] * k) / h
      gl.activeTexture(gl.TEXTURE0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, D, gl.RGBA, gl.UNSIGNED_BYTE, state)
      gl.useProgram(main.p); gl.bindVertexArray(array); gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(u('eye'), false, eye); gl.uniform4f(u('fit'), (view.size[0] * k) / w, y, 1 - y, 0); gl.uniform1f(u('time'), time); gl.uniform2f(u('corner'), X0, Z0); gl.uniform4f(u('hand'), hand.x, hand.z, hand.strength, 0)
      const r = new Float32Array(12); rings.slice(-3).forEach((o, i) => r.set([o.x, o.z, o.t, 1], i * 4)); gl.uniform4fv(u('ring'), r)
      gl.uniform1i(u('state'), 0); gl.uniform1i(u('light'), 1); gl.uniform4fv(u('area'), lightmap); gl.uniform3fv(u('agent'), AGENTS.flat()); gl.uniform3fv(u('from'), from)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, count, instances)
    }
    function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; build(w, h); canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio) }
    const place = (e) => { const b = canvas.getBoundingClientRect(), k = view.fit(b.width, b.height); return floor(view.size[0] / 2 + (e.clientX - b.left - b.width / 2) / k, (e.clientY - b.top) / k) }
    if (!keep) {
      area.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; hand.to = place(e); if (!hand.inside) [hand.x, hand.z] = hand.to; hand.inside = true }, { passive: true })
      area.addEventListener('pointerleave', () => { hand.inside = false })
      area.addEventListener('pointerdown', (e) => { if (!e.target.closest('a, button')) { const [x, z] = place(e); rings.push({ x, z, t: 0 }) } }, { passive: true })
    }
    resize(); draw(0)
    let playing = false, visible = true, last = 0, id = 0, sum = 0, frames = 0, gone = false
    const field = {
      play() { playing = true; wake() }, pause() { playing = false }, draw, time: () => time,
      /** Called when the device is too slow for this. */
      onslow: null, end() { gone = true; playing = false; gl.getExtension('WEBGL_lose_context')?.loseContext() },
    }
    // A slow device gets fewer pixels first. If that is not enough, the picture stays.
    const watch = (dt) => { if (dt > 0.25) return; sum += dt; if (++frames < 30) return; const mean = sum / frames; sum = frames = 0; if (mean > 0.021 && ratio > 1) { ratio = Math.max(1, ratio - 0.5); resize() } else if (mean > 0.034) field.onslow?.() }
    const loop = (now) => { id = 0; if (!playing || !visible || gone) return; const dt = (now - last) / 1000; last = now; watch(dt); move(Math.min(0.05, dt)); draw(Math.min(0.05, dt)); id = requestAnimationFrame(loop) }
    const wake = () => { if (playing && visible && !id && !gone) { last = performance.now(); id = requestAnimationFrame(loop) } }
    if (!keep) {
      new ResizeObserver(() => requestAnimationFrame(() => { if (!gone) { resize(); draw(0) } })).observe(canvas)
      new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; wake() }).observe(canvas); document.addEventListener('visibilitychange', () => { visible = !document.hidden; wake() })
      canvas.addEventListener('webglcontextlost', () => { if (!gone) { gone = true; field.onslow?.() } })
    }
    return field
  }
  window.LeashField = { start }
})()
