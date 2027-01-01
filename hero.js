/* The first screen shows a picture of the field, drawn with real light (src/world). At rest, this draws only what moves in front of it, on a clear canvas: the
   payments, and the keys under the pointer. It begins with the payments that are in the picture, while the page changes to the same picture without them.
   When the page is scrolled, the camera goes up until it looks straight down on the first letter, which is the logo. Then the picture lies on the floor and on the
   letters like a slide. What it does not show comes from a second, small picture: the light on the floor seen from above, and one key of each colour. */
(() => {
  const ROWS = ['##.##.##.#######.#######.#######.##...##', '##.##.##.#######.#######.#######.##...##', '##.##....##......##...##.##......##...##', '##.#####.#######.#######.#######.#######', '##.#####.#######.#######.#######.#######', '##.......##......##...##......##.##...##', '########.#######.##...##.#######.##...##', '########.#######.##...##.#######.##...##']
  const LIME = 0, ORANGE = 1, BLUE = 2, PINK = 3, AGENTS = [[0.539, 0.913, 0.042], [1, 0.147, 0.025], [0.105, 0.198, 1], [1, 0.332, 0.597]] // in linear light
  const TALL = 2.4, LIFT = 0.8, LONG = 15 // the height of the letters, of a payment, and how many keys its trail has
  // eye: from the field to the screen. base: from the field to the picture. real: how much of the picture is used, how far the other letters have gone down, how far the first one has come up, and how white everything still is.
  const COMMON = String.raw`#version 300 es
    precision highp float; precision highp sampler2D; precision highp sampler2DArray; uniform mat4 eye, base; uniform vec4 real;
    float away(float x) { return smoothstep(0., 1., clamp((real.y * 1.4 - (39. - x) / 31.) / .4, 0., 1.)); }`
  // A place for words: there the field goes into the white of the page. tall: the height of the canvas, how much of this can be seen, and the line from which on the words always have it, because they come from below while the camera moves.
  const FOG = COMMON + String.raw`
    uniform vec4 clear; uniform vec3 tall; float fog() { vec2 at = vec2(gl_FragCoord.x, tall.x - gl_FragCoord.y); float side = smoothstep(clear.x, clear.x + clear.y, at.x); return max(real.w, max(tall.y * max(side, smoothstep(clear.z, clear.z + clear.w, at.y)), side * smoothstep(tall.z - .7 * clear.y, tall.z, at.y))); }`
  const LOOK = FOG + String.raw`
    uniform sampler2D picture, above; uniform sampler2DArray tiles; uniform vec4 crop; out vec4 o;
    vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
    vec4 shown(vec3 p) { vec4 q = base * vec4(p, 1.); vec2 uv = (q.xy / q.w * vec2(.5, -.5) + .5) * crop.xy + crop.zw, on = step(vec2(0.), uv) * step(uv, vec2(1.)); return vec4(lin(texture(picture, uv).rgb), on.x * on.y); }
    vec3 light(vec2 p) { vec2 uv = clamp((p + 16.) / vec2(72., 42.), .004, .996) * vec2(1., .42); vec3 l = mix(lin(texture(above, uv).rgb), lin(texture(above, uv + vec2(0., .42)).rgb), away(max(p.x, 9.))); return mix(lin(texture(above, vec2(.95, .44)).rgb), l, real.z) * vec3(1.79, 1.63, 1.4); }
    float hash(vec2 c) { vec3 q = fract(vec3(c.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 key(float kind, vec2 p) { return lin(texture(tiles, vec3(p, kind)).rgb); }
    vec3 ground(vec2 p) { return key(0., p) * light(p) * (.975 + .05 * hash(floor(p))); }
    void show(vec3 c) { o = vec4(pow(mix(c, vec3(1.), fog()), vec3(1. / 2.2)), 1.); }`
  // The floor, while the camera moves. A place that a letter hides in the picture does not take its colour from there.
  const GROUND = [COMMON + String.raw`
    out vec3 p; void main() { p = vec3(vec2(gl_VertexID % 2, gl_VertexID / 2) * 400. - 200., 0.).xzy; gl_Position = eye * vec4(p, 1.); }`, LOOK + String.raw`
    uniform sampler2D mask; uniform vec3 from; in vec3 p;
    void main() {
      float now = smoothstep(.45, 1., real.x);
      vec3 c = ground(p.xz);
      if (now > 0.) {
        vec4 s = shown(p); vec2 way = (from.xz - p.xz) / from.y;
        for (int i = 0; i < 39; i++) { ivec2 q = ivec2(floor(p.xz + way * (2.5 * float(i / 3) / 12.) + vec2(i % 3 - 1) * vec2(.09, -.09))) + 1; if (q.x > 0 && q.y > 0 && q.x < 41 && q.y < 9) s.a *= 1. - step(.5, texelFetch(mask, q, 0).r); }
        c = mix(c, s.rgb, now * s.a);
      }
      show(c);
    }`]
  // The letters, while the camera moves. first: where this place of a letter was in the picture.
  const STAND = String.raw`
    layout(location=0) in vec3 at; layout(location=1) in vec3 n; layout(location=2) in vec4 cell; out vec3 p, first; flat out vec3 normal; flat out float kind; // cell: x, z, height, lime or not
    void main() { float down = (cell.x < 8.5 ? 1. - real.z : away(cell.x)) * (cell.z + .1), y = at.y < -1. ? 0. : cell.z - down + at.y; p = vec3(cell.x + .5 + at.x, y, cell.y + .5 + at.z); first = p + vec3(0., down, 0.); normal = n; kind = cell.w; gl_Position = eye * vec4(p, 1.); }`
  const LETTER = [COMMON + STAND, LOOK + String.raw`
    in vec3 p, first; flat in vec3 normal; flat in float kind;
    void main() {
      vec3 c; if (normal.y > .5) c = key(1. + kind, p.xz) * (.9 + .2 * hash(floor(p.xz)));
      else { vec3 f = light(p.xz + normal.xz * (.3 + .8 * p.y)); c = kind > .5 ? vec3(.40, .74, .03) * (.55 + .2 * p.y) : vec3(.004) + f * (.015 + .13 * exp(-1.6 * p.y)); }
      vec4 s = shown(first); show(mix(c, s.rgb, real.x * s.a));
    }`]
  // A key in front of the picture. Its upper side takes the picture of the place where it rests.
  const KEY = [COMMON + String.raw`
    layout(location=0) in vec3 at; layout(location=1) in vec3 n; layout(location=2) in vec4 cell; layout(location=3) in vec4 tint; // cell: x, z, height, heat
    out vec3 rest, normal; out float low; flat out vec4 color;
    void main() {
      vec3 p = vec3(cell.x + .5 + at.x, max(0., cell.z + at.y), cell.y + .5 + at.z); if (at.y < -1.) p.y = 0.;
      rest = vec3(p.x, max(-.06, at.y), p.z); normal = n; low = p.y; color = vec4(tint.rgb, cell.w); gl_Position = eye * vec4(p, 1.);
    }`, LOOK + String.raw`
    in vec3 rest, normal; in float low; flat in vec4 color;
    void main() {
      vec3 f = shown(rest).rgb, c; float heat = color.a, m = min(1., heat * 1.15), lum = dot(f, vec3(.33)), day = clamp(lum / .85, .3, 1.);
      if (lum < .2) { f = mix(vec3(.8), f, smoothstep(.05, .2, lum)); day = 1.; } // a letter hides the place where this key rests
      if (real.x < 1.) { f = mix(ground(rest.xz), f, real.x); day = mix(clamp(dot(light(rest.xz), vec3(.3)), .3, 1.), day, real.x); } c = f;
      if (normal.y > .5) c = mix(c, color.rgb * (.3 + .86 * c), m);
      else { bool front = normal.z > .5; vec3 w = front ? vec3(.50, .54, .62) : vec3(.80, .83, .88); c = mix(w * day, color.rgb * (front ? .74 : .92) * (.4 + .6 * day), m) * mix(.72, 1., smoothstep(0., .5, low)); }
      show(c);
    }`]
  // Light and shadow of a payment on the floor around it
  const POOL = [COMMON + String.raw`
    layout(location=2) in vec4 cell; layout(location=3) in vec4 tint; out vec2 p; flat out vec4 color; flat out float h;
    void main() { vec2 c = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2. - 1.; p = c * 3.4 + vec2(.5, .3); color = vec4(tint.rgb, cell.w); h = cell.z; gl_Position = eye * vec4(cell.x + .5 + p.x, 0., cell.y + .5 + p.y, 1.); }`, FOG + String.raw`
    in vec2 p; flat in vec4 color; flat in float h; out vec4 o;
    void main() {
      float shade = 0.; for (int i = 0; i < 12; i++) { float t = (float(i) + .5) / 12. * h; vec2 q = abs(p - vec2(1.76, 1.) * t) - .46; shade = max(shade, (1. - smoothstep(-.06 - .12 * t, .1 + .42 * t, max(q.x, q.y))) * (1. - .25 * t)); }
      vec2 q = max(abs(p) - .45, 0.); float far = length(q), near = color.a * h / .8 * (.44 * exp(-far * 2.6) + .1 * exp(-far * 1.1)) * smoothstep(3., 1.4, far); shade *= .34 * smoothstep(0., .25, h);
      vec3 c = pow(color.rgb, vec3(1. / 2.2)); float a = near + shade * (1. - near); o = vec4(c * near + vec3(.30, .36, .50) * shade * (1. - near), a) * (1. - fog());
    }`]
  // The letters are in the picture. They hide what is behind them, and payments next to them colour their sides.
  const WALL = [COMMON + STAND, COMMON + String.raw`
    uniform sampler2D state; uniform vec4 area; in vec3 p; flat in vec3 normal; out vec4 o;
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
    quad([[-b, e, b], [-b, low, b], [b, low, b], [b, e, b]], [0, 0, 1]); quad([[-b, e, -b], [-b, low, -b], [-b, low, b], [-b, e, b]], [-1, 0, 0]); quad([[b, e, b], [b, low, b], [b, low, -b], [b, e, -b]], [1, 0, 0]); quad([[b, e, -b], [b, low, -b], [-b, low, -b], [-b, e, -b]], [0, 0, -1])
    return new Float32Array(out)
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }, mix = (a, b, t) => a + (b - a) * t, fit = (v) => Math.min(1, Math.max(0, v))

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

  /** picture: the loaded picture without payments. above: the small picture for the camera above. way() says how far the camera has gone (far, 0 to 1, and gone, in heights of the window), where the first letter has to stand then (x, y, size), and if the words are below it or at its right side, where they begin at the height top. Returns null if the device cannot do this with its graphics processor. */
  function start(canvas, picture, { area = canvas, above, way } = {}) {
    let ratio = Math.min(devicePixelRatio || 1, 2)
    const gl = canvas.getContext('webgl2', { antialias: true, failIfMajorPerformanceCaveat: true })
    if (!gl || /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) return null
    const program = ([vertex, fragment]) => {
      const p = gl.createProgram()
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
      gl.linkProgram(p); const at = {}; return { p, at: (n) => (at[n] ??= gl.getUniformLocation(p, n)) }
    }
    const grounds = above && program(GROUND), stands = above && program(LETTER), keys = program(KEY), pools = program(POOL), walls = program(WALL), box = shape(), corners = box.length / 6, data = new Float32Array(8 * 1500)
    const list = (buffer) => { // the corners of a key, and a list with its places
      const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, solidBox); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12) }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer); for (const i of [2, 3]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i - 2) * 16); gl.vertexAttribDivisor(i, 1) } return a
    }
    const solidBox = gl.createBuffer(), moving = gl.createBuffer(), resting = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, solidBox); gl.bufferData(gl.ARRAY_BUFFER, box, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); const movers = list(moving), letters = list(resting), none = gl.createVertexArray()
    const texture = (at, filter, kind = gl.TEXTURE_2D, wrap = gl.CLAMP_TO_EDGE) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + at); gl.bindTexture(kind, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? filter : gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(kind, k, v) }
    let view, name, base, rest, goal, cam, frame, from, W, D, X0, Z0, state, solids, shown, k, crop, far = 0, payments = [], next = 1
    const show = (img) => { shown = img; gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img); if (view) { resize(); draw(0) } }
    texture(0, gl.LINEAR); texture(1, gl.LINEAR); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); show(picture)
    if (above) {
      texture(2, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, above)
      const sheet = document.createElement('canvas'), g = sheet.getContext('2d', { willReadFrequently: true }); sheet.width = sheet.height = 128; texture(3, gl.LINEAR_MIPMAP_LINEAR, gl.TEXTURE_2D_ARRAY, gl.REPEAT); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, gl.RGBA8, 128, 128, 3)
      for (let i = 0; i < 3; i++) { g.drawImage(above, 128 * i, 672, 128, 128, 0, 0, 128, 128); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 128, 128, 1, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, 128, 128)) }
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY); const sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp) gl.texParameterf(gl.TEXTURE_2D_ARRAY, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
      texture(4, gl.NEAREST)
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0)

    const solid = (x, z) => view.rows[z]?.[x] === '#', lime = (x, z) => (z === 0 || z === 1) && (x === 6 || x === 7)
    /* A camera is described by what the screen shows: the middle of the first letter stands at the place s and one unit has the size S there. turn and rise are its angles,
       far is its distance, and pp is the place that it looks at straight. So it can go from one camera to another one without a detour. */
    const FOCUS = [4, TALL, 4]
    function aim({ turn, rise, D: far_, S, s, pp }) {
      const back = [Math.cos(rise) * Math.sin(turn), Math.sin(rise), Math.cos(rise) * Math.cos(turn)], right = [Math.cos(turn), 0, -Math.sin(turn)], up = [-Math.sin(rise) * Math.sin(turn), Math.cos(rise), -Math.sin(rise) * Math.cos(turn)]
      return { back, right, up, s, pp, D: far_, f: S * far_ }
    }
    function matrix({ back, right, up, s, pp, D, f }, w, h) {
      const o = [0, 0, 0, 0].map(() => [0, 0, 0, 0]), n = D * 0.2, l = D + 400, a = (l + n) / (l - n), b = (-2 * l * n) / (l - n)
      const row = (i, r, u, bk, one) => { for (let j = 0; j < 3; j++) o[j][i] = r * right[j] + u * up[j] + bk * back[j]; o[3][i] = one - (r * dot(right, FOCUS) + u * dot(up, FOCUS) + bk * dot(back, FOCUS)) }
      row(0, (2 * f) / w, 0, 1 - (2 * pp[0]) / w, (2 * s[0] * D) / w - D); row(1, 0, (2 * f) / h, (2 * pp[1]) / h - 1, D - (2 * s[1] * D) / h); row(2, 0, 0, -a, D * a + b); row(3, 0, 0, -1, D); return new Float32Array(o.flat())
    }
    /** From a place on the canvas to a place on the floor. */
    const floor = (x, y, { back, right, up, s, pp, D, f } = cam) => {
      const c = FOCUS.map((v, i) => v + (right[i] * (pp[0] - s[0]) * D) / f + (up[i] * (s[1] - pp[1]) * D) / f + back[i] * D), d = back.map((v, i) => (right[i] * (x - pp[0])) / f - (up[i] * (y - pp[1])) / f - v), t = d[1] < -0.02 ? -c[1] / d[1] : 400
      return [c[0] + d[0] * t, c[2] + d[2] * t]
    }
    /** The camera after the part e of its way. */
    const between = (e) => { const a = rest, b = goal; return { turn: mix(a.turn, 0, e), rise: mix(a.rise, Math.PI / 2, e), D: a.D * (b.D / a.D) ** e, S: a.S * (b.S / a.S) ** e, s: [mix(a.s[0], b.s[0], e), mix(a.s[1], b.s[1], e)], pp: [mix(a.pp[0], b.pp[0], e), mix(a.pp[1], b.pp[1], e)] } }
    /** On a small screen the words of the first screen cover the picture. The first letter comes from below then, at the place that the page has for it. */
    const approach = (e, { x, y, size }) => { const s = [x + size / 2, y + size / 2]; return { turn: mix(rest.turn, 0, e), rise: mix(rest.rise, Math.PI / 2, e), D: rest.D * (goal.D / rest.D) ** e, S: goal.S * mix(0.84, 1, e), s, pp: s } }
    function build(w, h) {
      const now = w < 560 ? 'phone' : 'wide', changed = now !== name
      if (changed) {
        name = now; view = VIEWS[name]; const o = []; view.rows.forEach((r, z) => [...r].forEach((c, x) => { if (c === '#' || lime(x, z)) o.push(x, z, TALL, lime(x, z) ? 1 : 0, 0, 0, 0, 0) }))
        solids = o.length / 8; gl.bindBuffer(gl.ARRAY_BUFFER, resting); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(o), gl.STATIC_DRAW)
        if (above) { const m = new Uint8Array(42 * 10); for (let i = 0; i < o.length; i += 8) m[(o[i + 1] + 1) * 42 + o[i] + 1] = 255; gl.activeTexture(gl.TEXTURE4); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 42, 10, 0, gl.RED, gl.UNSIGNED_BYTE, m) }
      }
      // k: how many pixels of the screen one unit of the board has. crop: where the board is in the picture.
      const [sw, sh] = view.size, units = view.units(shown.naturalWidth / shown.naturalHeight); k = shown.clientWidth / units; crop = [sw / units, sh / view.tall, (1 - sw / units) / 2, 0]
      const tan = Math.tan(Math.PI / 20), distance = (view.half / (tan * sw)) * sh, v = unit(view.from), f = (sh * k) / 2 / tan, pp = [w / 2, (sh * k) / 2]; from = v.map((a, i) => a * distance + view.look[i])
      const turn = Math.atan2(v[0], v[2]), rise = Math.asin(v[1]), q = aim({ turn, rise, D: 1, S: 1, s: pp, pp }), to = FOCUS.map((a, i) => a - from[i]), deep = -dot(to, q.back)
      rest = { turn, rise, D: deep, S: f / deep, s: [pp[0] + (f * dot(to, q.right)) / deep, pp[1] - (f * dot(to, q.up)) / deep], pp }; cam = aim(rest); base = matrix({ ...cam, s: [cam.s[0] - w / 2 + (sw * k) / 2, cam.s[1]], pp: [(sw * k) / 2, pp[1]] }, sw * k, sh * k)
      const last = way?.(); if (way) { const middle = [last.x + last.size / 2, last.y + last.size / 2]; goal = { D: 64, S: last.size / 8, s: middle, pp: middle } }
      // the keys that this screen can show
      const edge = [[0, 0], [w, 0], [0, h], [w, h]].flatMap(([x, y]) => [floor(x, y * 0.9), ...(!goal ? [] : last.below ? [0.3, 1].map((e) => floor(x, y, aim(approach(e, { ...last, y: h * 0.4 })))) : [floor(x, y, aim(between(1)))])]), xs = edge.map((c) => c[0]), zs = edge.map((c) => c[1])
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
      const w = canvas.clientWidth, h = canvas.clientHeight, go = goal && way(), low = go?.below, soft = (x) => x * x * (3 - 2 * x), t = goal ? fit(go.far) : 0, e = soft(t), flying = e > 0
      far = t; cam = aim(!flying ? rest : low ? approach(e, go) : between(e)); const eye = matrix(cam, w, h)
      hand.strength += ((hand.inside ? 1 : 0) - hand.strength) * Math.min(1, dt * 5); hand.x += (hand.to[0] - hand.x) * Math.min(1, dt * 10); hand.z += (hand.to[1] - hand.z) * Math.min(1, dt * 10)
      for (const r of rings) r.t += dt; while (rings[0]?.t > 2.2) rings.shift()
      // every key that does not look like in the picture: x, z, height, heat, colour
      const cells = new Map(), key = (x, z) => { if (!inside([x, z]) || solid(x, z) || lime(x, z)) return null; const i = (z - Z0) * W + x - X0; let c = cells.get(i); if (!c) cells.set(i, (c = { x, z, h: 0, heat: 0, color: 0, lift: 0 })); return c }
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

      gl.activeTexture(gl.TEXTURE0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, D, gl.RGBA, gl.UNSIGNED_BYTE, state)
      gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 8)
      gl.viewport(0, 0, canvas.width, canvas.height); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const r = canvas.width / w, fog = low ? 1 : soft(fit((e - 0.68) / 0.3)), side = !goal ? [9e5, 1, 9e5, 1] : low ? [9e5, 1, (go.y + go.size + 8) * r, 90 * r] : [(go.x + go.size + 24) * r, 220 * r, 9e5, 1]
      const real = low && flying ? [0, 1, soft(fit((go.gone - 0.03) / 0.25)), 1 - fit(go.gone / 0.14)] : [soft(1 - fit(e / 0.4)), name === 'phone' ? 1 : fit((t - 0.12) / 0.5), 1, 0]
      const use = (p) => {
        gl.useProgram(p.p); gl.uniformMatrix4fv(p.at('eye'), false, eye); gl.uniform4f(p.at('real'), ...real); if (p === walls) return
        gl.uniform4f(p.at('clear'), ...side); gl.uniform3f(p.at('tall'), canvas.height, flying ? fog : 0, (goal && !low ? go.top - 16 : 9e5) * r); if (p === pools) return
        gl.uniformMatrix4fv(p.at('base'), false, base); gl.uniform4f(p.at('crop'), ...crop); gl.uniform1i(p.at('picture'), 1); gl.uniform1i(p.at('above'), 2); gl.uniform1i(p.at('tiles'), 3); gl.uniform1i(p.at('mask'), 4); gl.uniform3f(p.at('from'), ...from)
      }
      const wall = () => { use(walls); gl.bindVertexArray(letters); gl.uniform1i(walls.at('state'), 0); gl.uniform4f(walls.at('area'), X0, Z0, W, D); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, solids) }
      if (flying) { use(grounds); gl.bindVertexArray(none); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 8); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.POLYGON_OFFSET_FILL); use(stands); gl.bindVertexArray(letters); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, solids) }
      else { gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2); wall(); gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true) }
      gl.bindVertexArray(movers); gl.depthMask(false); use(pools); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m); gl.depthMask(true)
      use(keys); gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, n)
      if (!flying) wall()
    }
    function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; build(w, h); canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio) }
    const place = (e) => { const b = canvas.getBoundingClientRect(); return floor(e.clientX - b.left, e.clientY - b.top) }
    const off = new AbortController(), on = (e, f) => area.addEventListener(e, f, { passive: true, signal: off.signal })
    on('pointermove', (e) => { if (e.pointerType === 'touch') return; hand.to = place(e); if (!hand.inside && hand.strength < 0.05) [hand.x, hand.z] = hand.to; hand.inside = far > 0.5 || e.clientY - canvas.getBoundingClientRect().top < 740 * k })
    on('pointerleave', () => { hand.inside = false })
    on('click', (e) => { // a click sends a payment
      if (e.target.closest('a, button') || !playing) return; const [x, z] = place(e), a = Math.floor(x), b = Math.floor(z); rings.push({ x, z, t: 0 }); const gap = far > 0.5 ? 8 : view.gaps.reduce((p, q) => (Math.abs(q - a) < Math.abs(p - a) ? q : p))
      pay(b < 0 ? [[a, b], [gap, b], [gap, 3]] : b > 7 ? [[a, b], [gap, b], [gap, 4]] : [[a, b], [a, 9], [gap, 9], [gap, 4]], undefined, [a, b])
    })
    let playing = false, visible = true, last = 0, id = 0, sum = 0, frames = 0, gone = false
    resize(); draw(0)
    if (way) addEventListener('scroll', () => { if (visible && !id && !gone) draw(0) }, { passive: true, signal: off.signal })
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
