/* Behaviour of the LEASH components. No dependencies. Works without a server. */
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), HOME = document.currentScript.src.replace(/[^/]*$/, '') // the folder of this file
  const sleep = (ms) => new Promise((done) => setTimeout(done, calm.matches ? 0 : ms))
  const COLORS = {
    ink: ['#000000', '#ffffff'], lime: ['#c2f53a', '#e3f6b0'], orange: ['#ff6b2c', '#ffd0bb'], blue: ['#5b7bff', '#cdd7ff'], pink: ['#ff9ccb', '#ffd9eb'],
  }

  /** One cell of a board. Its state is a shape, not only a colour. The cell is 10 units wide, the drawing 9. */
  function cell(state, x, y, color, free) {
    const box = (a, b, w, h, c) => `<rect x="${x + a}" y="${y + b}" width="${w}" height="${h}" fill="${c}"/>`
    if (state === 'spent') return box(0, 0, 9, 9, color)
    if (state === 'floor') return box(0, 0, 9, 9, free) + box(3, 3, 3, 3, '#000')
    if (state === 'asked') return box(0, 0, 9, 9, free) + box(2, 2, 5, 5, color)
    if (state === 'refused') return box(0, 0, 9, 9, '#fff') + [[0, 0], [6, 0], [3, 3], [0, 6], [6, 6]].map(([a, b]) => box(a, b, 3, 3, '#000')).join('')
    if (state === 'stopped') return box(0, 0, 9, 1.5, '#a3aab5') + box(0, 7.5, 9, 1.5, '#a3aab5') + box(0, 1.5, 1.5, 6, '#a3aab5') + box(7.5, 1.5, 1.5, 6, '#a3aab5')
    return box(0, 0, 9, 9, free)
  }

  /** <l-board limit="30" spent="11" floor="4" asked="0" refused="0" columns="15" color="lime" stopped> */
  customElements.define('l-board', class extends HTMLElement {
    static observedAttributes = ['limit', 'spent', 'floor', 'asked', 'refused', 'columns', 'color', 'stopped', 'on']
    connectedCallback() { this.draw() }
    attributeChangedCallback() { if (this.isConnected) this.draw() }
    draw() {
      const n = (name, or = 0) => Number(this.getAttribute(name) ?? or)
      const limit = n('limit', 30), columns = n('columns', 10), rows = Math.ceil(limit / columns)
      const [color, tint] = COLORS[this.getAttribute('color')] ?? COLORS.ink
      const free = this.getAttribute('on') === 'agent' ? 'rgb(255 255 255 / .55)' : tint === '#ffffff' && this.getAttribute('on') !== 'fog' ? '#e3e7ec' : tint
      const spent = n('spent'), asked = n('asked'), refused = n('refused'), stopped = this.hasAttribute('stopped')
      let out = ''
      for (let i = 0; i < limit; i++) {
        // from top to bottom, then to the right, so that a board fills from the left
        const x = Math.floor(i / rows) * 10, y = (i % rows) * 10
        const state = i < spent ? 'spent' : i < spent + asked ? 'asked' : i < spent + asked + refused ? 'refused' : stopped ? 'stopped' : i >= limit - n('floor') ? 'floor' : 'free'
        out += cell(state, x, y, color, free)
      }
      this.innerHTML = `<svg viewBox="0 0 ${columns * 10 - 1} ${rows * 10 - 1}" role="img" aria-label="$${spent} of $${limit} spent${stopped ? ', stopped' : ''}">${out}</svg>`
    }
  })

  /* A budget tree in which every payment has to fit into every level. */
  const start = () => ({
    owner: { name: 'Owner', limit: 100, at: 0, level: 0, color: 'ink', cells: [...Array(11).fill('lime'), ...Array(28).fill('orange'), ...Array(6).fill('pink')] },
    research: { name: 'Research', limit: 30, at: 0, level: 1, up: 'owner', color: 'lime', spent: 11 },
    purchasing: { name: 'Purchasing', limit: 40, at: 15, level: 1, up: 'owner', color: 'orange', spent: 28 },
    support: { name: 'Support', limit: 20, at: 35, level: 1, up: 'owner', color: 'pink', spent: 6 },
    crawler: { name: 'Crawler', limit: 10, at: 0, level: 2, up: 'research', color: 'lime', spent: 3 },
    writer: { name: 'Writer', limit: 20, at: 5, level: 2, up: 'research', color: 'lime', spent: 8 },
    buyer1: { name: 'Buyer 1', limit: 20, at: 15, level: 2, up: 'purchasing', color: 'orange', spent: 18 },
    buyer2: { name: 'Buyer 2', limit: 20, at: 25, level: 2, up: 'purchasing', color: 'orange', spent: 4 },
    tickets: { name: 'Tickets', limit: 10, at: 35, level: 2, up: 'support', color: 'pink', spent: 6 },
  })

  customElements.define('l-tree', class extends HTMLElement {
    connectedCallback() {
      this.nodes = start()
      this.said = document.getElementById(this.getAttribute('says'))
      this.busy = false
      document.querySelectorAll(`[data-tree="${this.id}"]`).forEach((b) => b.addEventListener('click', () => this.do(b.dataset.do, b.dataset.node, Number(b.dataset.amount))))
      new ResizeObserver(() => { const w = this.clientWidth; if (w && w !== this.width) { this.width = w; requestAnimationFrame(() => this.draw()) } }).observe(this)
    }
    spent(n) { return n.cells ? n.cells.length : n.spent }
    path(id) { const p = []; for (; id; id = this.nodes[id].up) p.push(id); return p }
    dead(id) { return this.path(id).find((i) => this.nodes[i].stopped) }
    say(title, text, state) { if (this.said) this.said.innerHTML = `<p class="l-heading">${title}</p><p class="l-quiet">${text}</p>`; if (this.said) this.said.dataset.state = state ?? '' }
    async do(what, id, amount) {
      if (this.busy) return
      this.busy = true
      try { await this[what](id, amount) } finally { this.busy = false }
    }
    async day() {
      for (const n of Object.values(this.nodes)) { if (n.cells) n.cells = []; else n.spent = 0 }
      this.draw(); this.say('A new day has begun.', 'All budgets start again at midnight UTC. What was stopped stays stopped.')
    }
    async stop(id) {
      const n = this.nodes[id]
      n.stopped = true; this.draw()
      this.say(`${n.name} was stopped.`, `${n.name} and everything below it cannot pay any more. The money is still in the vault.`)
    }
    async pay(id, amount) {
      const from = this.nodes[id], stopped = this.dead(id)
      if (stopped) { this.say('The contract refuses it.', `${this.nodes[stopped].name} was stopped, so ${from.name} cannot pay.`, 'refused'); await this.flash(id, amount); return }
      this.say(`${from.name} asks to pay $${amount}.`, 'The contract looks at every limit above it.')
      const path = this.path(id)
      for (const i of path) {
        const n = this.nodes[i], left = n.limit - this.spent(n)
        if (amount > left) {
          for (const j of path) this.nodes[j].asked = j === i ? 0 : this.nodes[j].asked
          const own = i === id
          this.say('The contract refuses it.', own ? `${n.name} has only $${left} left today.` : `${from.name} may still spend $${from.limit - from.spent}, but ${n.name} above it has only $${left} left today.`, 'refused')
          await this.flash(i, left)
          return
        }
        n.asked = amount; this.draw(); await sleep(420)
      }
      for (const i of path) { const n = this.nodes[i]; n.asked = 0; if (n.cells) n.cells.push(...Array(amount).fill(from.color)); else n.spent += amount }
      this.draw(); this.say(`${from.name} paid $${amount}.`, `It fits into ${path.length} limits: ${path.map((i) => this.nodes[i].name).join(', ')}.`)
    }
    async flash(id, count) {
      const n = this.nodes[id]
      n.refused = Math.max(1, count); this.draw(); await sleep(1100); n.refused = 0; for (const j of this.path(id)) this.nodes[j].asked = 0; this.draw()
    }
    draw() {
      const W = this.width ?? this.clientWidth, tall = W < 760, U = tall ? 12 : W / 50, k = U / 10
      const label = tall ? 0 : 54, gap = tall ? (W - 6 * U) / 3 : 0
      let out = ''
      const labels = document.createDocumentFragment()
      for (const [id, n] of Object.entries(this.nodes)) {
        const [color, light] = COLORS[n.color], tint = n.cells && !this.closest('.l-tile') ? '#e3e7ec' : light, spent = this.spent(n), stopped = this.dead(id), refused = n.refused ?? 0
        const X = tall ? n.level * (2 * U + gap) : n.at * U, Y = tall ? n.at * U : n.level * (2 * U + label) + label - 8
        let g = ''
        for (let i = 0; i < n.limit; i++) {
          const along = Math.floor(i / 2) * 10, across = (i % 2) * 10
          const state = i < spent ? 'spent' : i < spent + (n.asked ?? 0) ? 'asked' : i < spent + refused ? 'refused' : stopped ? 'stopped' : 'free'
          const c = state === 'asked' && this.nodes[id].cells ? '#000' : n.cells && i < spent ? COLORS[n.cells[i]][0] : color
          g += cell(state, tall ? across : along, tall ? along : across, c, stopped ? 'transparent' : tint)
        }
        // Every budget is held by an L, as in the logo: its limit.
        const w = tall ? 2 * U : (n.limit / 2) * U, h = tall ? (n.limit / 2) * U : 2 * U, up = tall ? 0 : n.level ? 44 : 27
        out += `<path d="M${(X - 3).toFixed(2)} ${(Y - up).toFixed(2)}V${(Y + h + 1).toFixed(2)}H${(X + w - 5).toFixed(2)}" fill="none" stroke="#000" stroke-width="2"/>`
        out += `<g transform="translate(${X.toFixed(2)} ${Y.toFixed(2)}) scale(${k.toFixed(4)})">${g}</g>`
        // Set individual layout properties so the page can block inline style attributes.
        const p = document.createElement('p')
        p.style.left = (tall ? X + 2 * U + 4 : X + 6) + 'px'
        p.style.top = (tall ? Y : Y - 44) + 'px'
        p.style.width = (tall ? gap - 10 : w) + 'px'
        const name = document.createElement('b'), status = document.createElement('span')
        name.textContent = n.name
        status.textContent = stopped ? 'stopped' : `$${spent} of $${n.limit}`
        p.append(name, ' ', status)
        labels.append(p)
      }
      const H = tall ? 50 * U : 3 * (2 * U + label) - 8
      this.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${out}</svg>`
      this.append(labels)
      this.toggleAttribute('tall', tall)
    }
  })

  /* Scenes of blocks, drawn on a canvas. One projection for all pictures: x goes to the lower right, y to the lower left, z goes up.
     A picture is drawn only when something in it changes, so it costs nothing while it rests. */
  const COIN = 0.55 // height of a coin. One coin is one dollar, unless a picture says something else
  const SUN = [0.4, -0.3] // where the shadow of one unit of height falls
  // top, left side, right side, seam between coins, edge that catches the light
  const PAINT = {
    white: ['#ffffff', '#e1e5ec', '#c8ced8', '#d3d8e0', '#ffffff'], fog: ['#e9ecf1', '#cfd4dd', '#b7bec9', '#c0c6d0', '#f8f9fb'], ash: ['#c3c9d2', '#a7aeb9', '#8d95a1', '#98a0ac', '#dfe3e8'],
    ink: ['#2b2d32', '#141518', '#050506', '#3a3d43', '#5a5e66'], lime: ['#c2f53a', '#a5da22', '#84b414', '#7aa80f', '#e6ff9e'], orange: ['#ff6b2c', '#ef5414', '#c43d08', '#b83a08', '#ffb692'],
    pink: ['#ff9ccb', '#f27fb7', '#d0609a', '#cc5f98', '#ffd6ea'], blue: ['#5b7bff', '#4361f0', '#2d48c9', '#2c46c2', '#b3c2ff'],
  }
  const WORDS = '500 20px "Leash Text"'
  /* Pictures of the things in the payment demo, drawn with real light (src/world), all in the file parts: the place in the file, its size, and where the point 0, 0, 0 of the
     thing is. 40 pixels are one unit. HIGH: how high one of them is. STAGE: which part of the scene the picture of the stage shows. */
  const PARTS = { post: [0, 0, 100, 579, 54, 529], lintel: [772, 0, 282, 194, 53, 53], 'agent-lime': [100, 0, 224, 247, 78, 135], 'agent-orange': [324, 0, 224, 247, 78, 135], 'agent-pink': [548, 0, 224, 247, 78, 135], 'coin-lime': [0, 579, 244, 144, 122, 23], 'coin-orange': [244, 579, 244, 144, 122, 23], 'coin-pink': [488, 579, 244, 144, 122, 23], 'spent-ash': [732, 579, 172, 109, 30, 24], 'spent-lime': [904, 579, 172, 110, 30, 24], 'spent-orange': [0, 723, 172, 110, 30, 24], 'spent-pink': [172, 723, 172, 110, 30, 24] }
  const HIGH = { post: 13.2, lintel: 1.3, coin: COIN, spent: COIN }, STAGE = { wide: [-13.5, -23.6, 51, 14], phone: [-13, -21, 41, 11.6] }
  const picture = (name) => new Promise((done, fail) => { const p = document.createElement('picture'), i = new Image(); p.innerHTML = '<source type="image/avif" srcset="' + HOME + 'picture/' + name + '.avif">'; i.onload = () => done(i); i.onerror = fail; p.append(i); i.src = HOME + 'picture/' + name + '.webp' })
  class Scene {
    constructor(canvas) { this.canvas = canvas; this.g = canvas.getContext('2d'); this.soft = document.createElement('canvas'); this.s = this.soft.getContext('2d') }
    /** w and h in CSS pixels, u: pixels of one unit, ox and oy: where the point 0, 0, 0 is. */
    view(w, h, u, ox, oy) {
      const r = Math.min(devicePixelRatio || 1, 2), W = Math.round(w * r), H = Math.round(h * r), c = this.canvas
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = w + 'px'; c.style.height = h + 'px' }
      Object.assign(this, { w, h, u, ox, oy, r }); return this
    }
    clear() { const g = this.g; g.setTransform(this.r, 0, 0, this.r, 0, 0); g.clearRect(0, 0, this.w, this.h); g.lineJoin = 'round'; g.lineWidth = 1; g.imageSmoothingQuality = 'high' }
    at(x, y, z = 0) { return [this.ox + (x - y) * this.u, this.oy + ((x + y) / 2 - z) * this.u] }
    path(points, g = this.g) { g.beginPath(); for (let i = 0; i < points.length; i++) { const [a, b] = this.at(...points[i]); i ? g.lineTo(a, b) : g.moveTo(a, b) } }
    fill(points, color, line = color) { this.path(points); this.g.closePath(); this.g.fillStyle = color; this.g.fill(); if (line) { this.g.strokeStyle = line; this.g.stroke() } }
    line(points, color, width = 1) { this.path(points); this.g.strokeStyle = color; this.g.lineWidth = width; this.g.stroke(); this.g.lineWidth = 1 }
    /** Draws flat things on a side: 'left' and 'right' stand, 'floor' lies and reads to the upper right, 'front' lies and reads to the lower right. One unit is one unit of the scene. */
    on(side, x, y, z, draw) {
      const g = this.g, u = this.u, [a, b] = this.at(x, y, z), m = { left: [1, 0.5, 0, 1], right: [1, -0.5, 0, 1], floor: [1, -0.5, 1, 0.5], front: [1, 0.5, -1, 0.5] }[side]
      g.save(); g.transform(m[0] * u, m[1] * u, m[2] * u, m[3] * u, a, b); draw(g); g.restore()
    }
    /** Letters on a side or on the floor. A font of 1 unit would round its spaces, so they are set with 20 units and made smaller. */
    text(side, x, y, z, words, size, { color = '#fff', align = 'center', font = '400 20px "Leash Rail"' } = {}) { this.on(side, x, y, z, (g) => { g.scale(size / 20, size / 20); g.font = font; g.textAlign = align; g.fillStyle = color; g.fillText(words, 0, 0) }) }
    /** A box. n: layers, seams: lines at each unit, mark: draws on it. */
    box(b) {
      const { x, y, z = 0, w, d, h, c = 'white', n = 1, a = 1, seams, mark } = b, [top, left, right, seam, edge] = PAINT[c], X = x + w, Y = y + d, Z = z + h
      if (h <= 0) return
      if (this.parts && b.part) return this.look(b)
      this.g.globalAlpha = a
      this.fill([[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], left)
      this.fill([[X, Y, z], [X, y, z], [X, y, Z], [X, Y, Z]], right)
      this.fill([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], top)
      for (let i = 1; i < n; i++) { const k = z + (h * i) / n; this.line([[x, Y, k], [X, Y, k], [X, y, k]], seam) }
      if (seams) {
        for (let i = 1; i < w; i++) this.line([[x + i, y, Z], [x + i, Y, Z], [x + i, Y, z]], seam)
        for (let i = 1; i < d; i++) this.line([[x, y + i, Z], [X, y + i, Z], [X, y + i, z]], seam)
        for (let i = 1; i < h - 0.2; i++) this.line([[x, Y, Z - i], [X, Y, Z - i], [X, y, Z - i]], seam)
      }
      this.line([[x, y, Z], [x, Y, Z], [X, Y, Z], [X, y, Z]], edge)
      mark?.(this, b); this.g.globalAlpha = 1
    }
    /** A box that has a picture. Stacks are drawn from below. What is under the floor is cut off, because gates grow out of it. */
    look({ part, ...b }) {
      if (part === 'none') return
      const { x, y, z = 0, w, d, h } = b, g = this.g, k = this.u / 40, [sx, sy, sw, sh, ax, ay] = PARTS[part], one = HIGH[part.split('-')[0]], n = one ? Math.ceil(h / one - 0.01) : 1
      g.save()
      if (one && h < one * n - 0.01) { const [a, i] = this.at(x, y + d, z), [c, j] = this.at(x + w, y + d, z), [e, l] = this.at(x + w, y, z); g.beginPath(); for (const q of [[a - 4, -9999], [a - 4, i - 2], [c, j], [e + 4, l - 2], [e + 4, -9999]]) g.lineTo(...q); g.clip() }
      for (let i = n - 1; i >= 0; i--) { const [p, q] = this.at(x, y, one ? z + h - one * (i + 1) : z); g.drawImage(this.parts, sx, sy, sw, sh, p - ax * k, q - ay * k, sw * k, sh * k) }
      g.restore(); b.mark?.(this, b)
    }
    /** Shadows on the floor at the height z. They are drawn very small and enlarged, which makes them soft and cheap. Coloured things colour the floor. */
    shadows(boxes, z = 0, strong = 1) {
      const k = 1 / 8, s = this.s, g = this.g, W = Math.ceil(this.w * k), H = Math.ceil(this.h * k)
      if (this.soft.width !== W || this.soft.height !== H) { this.soft.width = W; this.soft.height = H }
      const layer = (alpha, draw) => { s.setTransform(1, 0, 0, 1, 0, 0); s.clearRect(0, 0, W, H); s.setTransform(k, 0, 0, k, 0, 0); for (const b of boxes) if (!b.still) draw(b, b.x + b.w, b.y + b.d, (b.z ?? 0) - z); g.globalAlpha = alpha * strong; g.imageSmoothingQuality = 'high'; g.drawImage(this.soft, 0, 0, W / k, H / k); g.globalAlpha = 1 }
      const area = (points, color) => { this.path(points.map(([x, y]) => [x, y, z]), s); s.fillStyle = color; s.fill() }
      layer(0.2, (b, X, Y, f) => { const t = f + b.h, [i, j] = SUN; area([[b.x + i * f, b.y + j * f], [b.x + i * f, Y + j * f], [X + i * f, Y + j * f], [X + i * t, Y + j * t], [X + i * t, b.y + j * t], [b.x + i * t, b.y + j * t]], '#16203a') })
      layer(0.34, (b, X, Y, f) => { if (f < 0.5) area([[b.x - 0.4, b.y - 0.4], [X + 0.4, b.y - 0.4], [X + 0.4, Y + 0.4], [b.x - 0.4, Y + 0.4]], b.c in COLORS && b.c !== 'ink' ? PAINT[b.c][1] : '#16203a') })
    }
    /** Clips to the top of a plate while something is drawn. */
    inside(x, y, w, d, z, draw) { const g = this.g; g.save(); this.path([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]]); g.closePath(); g.clip(); draw(); g.restore() }
    /** Draws boxes from the back to the front. */
    boxes(list) {
      const e = 1e-6, behind = (a, b) => a.x + a.w <= b.x + e || a.y + a.d <= b.y + e || (a.z ?? 0) + a.h <= (b.z ?? 0) + e, done = new Set()
      const at = list.map((b) => { const z = b.z ?? 0; return [b.x - b.y - b.d, b.x + b.w - b.y, (b.x + b.y) / 2 - z - b.h, (b.x + b.w + b.y + b.d) / 2 - z] })
      const meet = (p, q) => p[0] < q[1] && q[0] < p[1] && p[2] < q[3] && q[2] < p[3]
      const visit = (i) => { if (done.has(i)) return; done.add(i); for (let j = 0; j < list.length; j++) if (j !== i && !done.has(j) && meet(at[i], at[j]) && behind(list[j], list[i]) && !behind(list[i], list[j])) visit(j); list[i].draw ? list[i].draw(this) : this.box(list[i]) }
      for (let i = 0; i < list.length; i++) visit(i)
    }
  }
  /** Things that appear in several pictures. Each one is a list of boxes. */
  const thing = {
    coins: (x, y, z, n, c, { w = 3, unit = COIN, ...more } = {}) => ({ x, y, z, w, d: w, h: n * unit, n, c, part: 'coin-' + c, ...more, mark: (s, b) => { const t = b.z + b.h, i = w * 0.18; if (!s.parts) s.line([[x + i, y + i, t], [x + w - i, y + i, t], [x + w - i, y + w - i, t], [x + i, y + w - i, t], [x + i, y + i, t]], PAINT[c][3]); more.mark?.(s, b) } }),
    /** A limit: what was spent hangs from the top, so the opening is what is left. spent: [[colour, number], …], w: how wide a payment is, unit: how high a dollar is. */
    gate({ x = 0, y, w = 3, unit = COIN, limit, spent = [], stopped, text, rise = 1, side = 1.1, deep = 1.3 }) {
      const H = limit * unit, z0 = (rise - 1) * (H + 2.4), out = [], total = spent.reduce((n, s) => n + s[1], 0), left = limit - total, X = x - 0.25, W = w + 0.5, sink = (b) => { const z = b.z + z0, top = z + b.h; return top <= 0 ? null : { ...b, z: Math.max(0, z), h: top - Math.max(0, z) } }
      out.push({ x: X - side, y, z: 0, w: side, d: deep, h: H, c: 'ink', part: 'post' }, { x: X + W, y, z: 0, w: side, d: deep, h: H, c: 'ink', part: 'post' })
      out.push({ x: X - side, y, z: H, w: W + 2 * side, d: deep, h: 1.3, c: 'ink', part: 'lintel', mark: text && ((s, b) => s.text('left', X + W / 2, y + deep, b.z + 0.28, text, 1)) })
      let z = H
      for (const [c, n] of spent) { z -= n * unit; out.push({ x: X, y: y + 0.3, z, w: W, d: deep - 0.6, h: n * unit, n, c, part: 'spent-' + c }) }
      if (stopped && left) out.push({ x: X, y: y + 0.3, z: 0, w: W, d: deep - 0.6, h: left * unit, n: left, c: 'ash', part: 'spent-ash' })
      return out.map(sink).filter(Boolean)
    },
    /** How high a payment is in a gate, before it is made. The part that does not fit is checkered. */
    level: ({ x = 0, y, w: wide = 3, unit = COIN, limit, left, ask, c, only }) => {
      const X = x - 0.25, Y = y + 1.02, w = wide + 0.5, fits = Math.min(ask, left) * unit, top = Math.min(ask, limit) * unit
      return { x: X, y: Y, z: 0, w, d: 0.02, h: Math.max(0.01, top), still: true, draw: (s) => {
        if (!only && fits) { s.g.globalAlpha = 0.5; s.fill([[X, Y, 0], [X + w, Y, 0], [X + w, Y, fits], [X, Y, fits]], PAINT[c][0], null); s.g.globalAlpha = 1; s.line([[X, Y, fits], [X + w, Y, fits]], PAINT[c][2], 2) }
        if (top > fits) s.on('left', X, Y, top, (g) => { const q = w / 7, h = top - fits; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; for (let j = 0; j * q < h - 0.01; j++) for (let k = j % 2; k < 7; k += 2) g.fillRect(k * q, j * q, q, Math.min(q, h - j * q)) })
      } }
    },
    shop: (x, y) => [
      { x: x - 2, y, z: 0, w: 7, d: 3.4, h: 5, c: 'white', seams: true, mark: (s) => { s.on('left', x - 0.25, y + 3.4, 0, (g) => { g.fillStyle = '#000'; g.fillRect(0, -3.6, 3.5, 3.6) }) } },
      { x: x - 2.4, y: y - 0.4, z: 5, w: 7.8, d: 4.2, h: 1.1, c: 'ink' },
      ...Array.from({ length: 7 }, (_, i) => ({ x: x - 2 + i, y: y + 3.4, z: 3.9, w: 1, d: 1.3, h: 1.1, c: i % 2 ? 'white' : 'ink' })),
    ],
    /** An agent is a program: a screen in its colour. off: it does not run. */
    agent: (x, y, c, off) => [
      { x: x - 0.3, y, z: 0, w: 3.6, d: 1.9, h: 0.5, c: 'ink', part: 'agent-' + c },
      { x: x - 0.3, y: y + 0.3, z: 0.5, w: 3.6, d: 0.7, h: 3, c: 'ink', part: 'none', mark: (s) => s.on('left', x - 0.3, y + 1, 3.5, (g) => { g.fillStyle = PAINT[off ? 'ink' : c][0]; g.fillRect(0.4, 0.4, 2.8, 2.2); if (off) return; g.fillStyle = '#000'; for (const [a, b] of [[0, 0], [0.4, 0.4], [0, 0.8]]) g.fillRect(0.8 + a, 0.8 + b, 0.4, 0.4); g.fillRect(1.7, 1.6, 1, 0.4) }) },
    ],
  }

  /** An element with a picture and labels above it. Things move in small steps, about 40 in a second, and in fewer steps on a slow device. */
  const OFF = Symbol('another story has begun')
  class Picture extends HTMLElement {
    /** size: what the picture depends on. When it changes, draw() is called again. */
    begin(place, size = () => this.clientWidth) {
      place.innerHTML = '<canvas aria-hidden="true"></canvas><div class="tags" aria-hidden="true"></div>'
      this.place = place; this.scene = new Scene(place.firstChild); this.tags = place.lastChild
      const look = () => { const now = size(); if (this.clientWidth && now !== this.size) { this.size = now; requestAnimationFrame(() => this.draw()) } }
      new ResizeObserver(look).observe(this); addEventListener('resize', look)
      document.fonts?.load('20px "Leash Rail"').then(() => this.draw(), () => {})
    }
    /** Prints the logo of X Layer on the floor. h: its height, side: 'floor' or 'front'. The next word is as far away as the X is wide, which is its guideline. */
    logo(s, x, y, z, h, side = 'floor') {
      if (!this.sign) { this.sign = new Image(); this.sign.onload = () => this.draw(); this.sign.src = HOME + 'logo/x-layer-white.svg' }
      const w = (h * 259) / 64; if (!this.sign.complete || !this.sign.naturalWidth) return
      const [a, b] = side === 'floor' ? [x + h * 0.775, y - w - h * 0.78] : [x + w + h * 0.78, y + h * 0.775]
      s.on(side, x, y, z, (g) => this.print(g, w, h)); s.text(side, a, b, z, 'testnet', h * 0.62, { color: '#9aa1ad', align: 'left', font: WORDS })
    }
    /** A slanted picture gets rough edges. So it is drawn four times as large and then halved twice, once for each size of the page. */
    print(g, w, h) {
      const { a, b, c, d, e, f } = g.getTransform(), key = [a, b, c, d, e, f].join()
      if (this.printed?.key !== key) {
        const X = [e, e + a * w, e + c * h, e + a * w + c * h], Y = [f, f + b * w, f + d * h, f + b * w + d * h], x = Math.floor(Math.min(...X)), y = Math.floor(Math.min(...Y)), W = Math.ceil(Math.max(...X)) - x, H = Math.ceil(Math.max(...Y)) - y
        const sheet = (k, draw) => { const o = document.createElement('canvas'); o.width = W * k; o.height = H * k; draw(o.getContext('2d')); return o }
        let now = sheet(4, (q) => { q.setTransform(4 * a, 4 * b, 4 * c, 4 * d, 4 * (e - x), 4 * (f - y)); q.drawImage(this.sign, 0, 0, w, h) })
        for (const k of [2, 1]) { const last = now; now = sheet(k, (q) => q.drawImage(last, 0, 0, W * k, H * k)) }
        this.printed = { key, now, x, y }
      }
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.printed.now, this.printed.x, this.printed.y)
    }
    /** list: [left, top, html, class], each one above a point of the picture. Positions are set as properties, because the page forbids style attributes. */
    label(list) { this.tags.replaceChildren(...list.map(([x, y, html, kind = '']) => { const e = document.createElement('p'); e.className = kind; e.innerHTML = html; e.style.left = x + 'px'; e.style.top = y + 'px'; return e })) }
    /** Plays a story. One that still runs ends at its next step. */
    async play(story) { this.turn = (this.turn ?? 0) + 1; this.hurry = false; try { await story() } catch (e) { if (e !== OFF) throw e } }
    async wait(ms) { const turn = this.turn; if (!this.hurry) await sleep(ms); if (turn !== this.turn) throw OFF }
    /** Calls set with 0 to 1 and draws. hurry: go to the end at once. */
    async move(ms, set) {
      const turn = this.turn, begin = performance.now(); let last = 0, before = begin
      if (!calm.matches && !this.hurry) await new Promise((done) => {
        const f = (now) => {
          if (now - before > 40) this.pause = Math.min(110, (this.pause ?? 24) + 10)
          before = now
          if (now - begin >= ms || this.hurry || turn !== this.turn) return done()
          if (now - last >= (this.pause ?? 24) - 4) { last = now; set(Math.max(0, now - begin) / ms); this.draw() }
          requestAnimationFrame(f)
        }
        requestAnimationFrame(f)
      })
      if (turn !== this.turn) throw OFF
      set(1); this.draw()
    }
  }

  /* How a payment is made. Each limit is a gate: what was spent today hangs down from its top, and a payment has to fit through the opening.
     The text stands in the page. This adds the picture, and to each step its controls. */
  const day = () => ({
    all: { name: 'All agents', limit: 24, cells: [...Array(2).fill('pink'), ...Array(5).fill('orange'), ...Array(4).fill('lime'), ...Array(4).fill('orange')] },
    research: { name: 'Research', limit: 12, up: 'all', color: 'lime', cells: Array(4).fill('lime') },
    purchasing: { name: 'Purchasing', limit: 14, up: 'all', color: 'orange', cells: Array(9).fill('orange') },
    support: { name: 'Support', limit: 8, up: 'all', color: 'pink', cells: Array(2).fill('pink') },
    crawler: { name: 'Crawler', limit: 5, up: 'research', color: 'lime', cells: Array(1).fill('lime'), ask: 3 },
    writer: { name: 'Writer', limit: 8, up: 'research', color: 'lime', cells: Array(3).fill('lime'), ask: 5 },
    buyer1: { name: 'Buyer 1', limit: 8, up: 'purchasing', color: 'orange', cells: Array(5).fill('orange'), ask: 3 },
    buyer2: { name: 'Buyer 2', limit: 10, up: 'purchasing', color: 'orange', cells: Array(4).fill('orange'), ask: 6 },
    tickets: { name: 'Tickets', limit: 6, up: 'support', color: 'pink', cells: Array(2).fill('pink'), ask: 4 },
  })
  const MOST = 12, KNOB = 40 // dollars in one payment, and pixels
  const sign = { yes: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M10 2h2v2h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-3v-1h-1v-1h-1v-1h-1v-2h2v1h1v1h1v1h1v-1h1v-1h1v-1h1v-1h1v-1h1z"/></svg>', no: '<svg viewBox="0 0 9 9" aria-hidden="true"><path d="M0 0h3v3h-3zM6 0h3v3h-3zM3 3h3v3h-3zM0 6h3v3h-3zM6 6h3v3h-3z"/></svg>', less: '<svg class="l-icon small" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 5h10v2h-10z"/></svg>', more: '<svg class="l-icon small" viewBox="0 0 12 12" aria-hidden="true"><path d="M5 1h2v4h4v2h-4v4h-2v-4h-4v-2h4z"/></svg>' }
  customElements.define('l-payment', class extends Picture {
    connectedCallback() {
      if (this.scene) return
      this.steps = [...this.querySelectorAll('.steps > li')]
      const field = (of, first) => '<span class="l-field count">' + first + '<button type="button" class="l-btn quiet icon small" data-by="-1" data-of="' + of + '" aria-label="Less">' + sign.less + '</button><output></output><button type="button" class="l-btn quiet icon small" data-by="1" data-of="' + of + '" aria-label="More">' + sign.more + '</button></span>'
      ;[field('limit', '<b></b>') + '<button class="l-btn quiet" type="button" data-act="stop">Stop</button>', field('amount', '<select aria-label="Agent"></select>'), '<button class="l-btn" type="button" data-act="pay"></button>', '<button class="l-btn quiet" type="button" data-act="next">Next day</button><button class="l-btn quiet" type="button" data-act="again" hidden>Start again</button>']
        .forEach((html, i) => { const d = document.createElement('div'); d.className = 'do'; d.innerHTML = html; this.steps[i].append(d) })
      this.insertAdjacentHTML('beforeend', '<p class="heard" role="status"></p>')
      this.select = this.querySelector('select'); this.texts = this.steps.map((e) => e.querySelector('p').textContent)
      this.reset(); this.begin(this.querySelector('.scene'), () => this.clientWidth + (this.clientWidth < 1000 ? '' : ' ' + innerHeight))
      this.place.insertAdjacentHTML('beforeend', '<input class="drag" type="range" min="1" max="' + MOST + '" aria-label="Amount of the payment in dollars">'); this.range = this.place.lastChild
      this.select.innerHTML = ['research', 'purchasing', 'support'].map((t) => '<optgroup label="' + this.nodes[t].name + '">' + Object.entries(this.nodes).filter(([, n]) => n.up === t).map(([id, n]) => '<option value="' + id + '">' + n.name + '</option>').join('') + '</optgroup>').join('')
      this.select.value = this.who
      this.select.addEventListener('change', () => { const who = this.select.value; this.take(); this.who = this.select.value = who; this.amount = this.nodes[who].ask; this.fresh() })
      this.range.addEventListener('input', () => { this.amount = Number(this.range.value); this.fresh() })
      for (const a of document.querySelectorAll('a[href="#try"]')) a.addEventListener('click', () => this.take())
      this.addEventListener('click', async (e) => {
        this.take(); const b = e.target.closest('button'); if (!b || this.busy) return
        const { act, by, of } = b.dataset
        if (act) return this.run(act)
        if (of === 'amount') this.amount += Number(by); else this.nodes[this.path()[1]].limit += Number(by)
        this.fresh()
      })
      if (!calm.matches) { this.told = true; let soon = 0; const follow = () => { soon ||= requestAnimationFrame(() => { soon = 0; if (this.told) this.seek(this.where()); else removeEventListener('scroll', follow) }) }; addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow); follow() }
      const near = new IntersectionObserver(([e]) => { if (!e.isIntersecting || navigator.connection?.saveData) return; near.disconnect(); const go = () => { this.near = true; this.draw() }; document.readyState === 'complete' ? go() : addEventListener('load', go) }, { rootMargin: '1200px' }); near.observe(this.place)
    }
    /** Loads the pictures with real light when the demo is close to the window. Until they are there, and if they do not come, it is drawn with plain boxes. */
    async dress(form) {
      if (!this.near || (this.art ??= {})[form]) return
      this.art[form] = 'soon'; const load = async () => { const [stage, parts] = await Promise.all([picture(form === 'phone' ? 'stage-phone-1080' : devicePixelRatio > 1 ? 'stage-wide-2320' : 'stage-wide-1160'), (this.sheet ??= picture('parts'))]); this.art[form] = { stage, parts }; this.draw() }
      await load().catch(() => {})
    }
    reset() { this.nodes = day(); this.who = 'buyer2'; this.amount = 6; this.pos = this.push = this.passed = this.got = 0; this.gone = false; this.hit = null; this.said = null; this.built = null; this.rise = [1, 1, 1] }
    fresh() { this.said = null; this.got = 0; this.draw() }
    async run(act) { this.busy = true; this.toggleAttribute('busy', true); this.draw(); try { await this[act]() } finally { this.busy = false; this.removeAttribute('busy'); this.draw() } }
    path() { const p = []; for (let id = this.who; id; id = this.nodes[id].up) p.push(id); return p }
    left(id) { const n = this.nodes[id]; return n.stopped ? 0 : Math.max(0, n.limit - n.cells.length) }
    /** The first gate that is too low: 0 is the agent, -1 means that the payment fits through all of them. */
    refuses() { return this.path().findIndex((id) => this.amount > this.left(id)) }
    why() {
      const r = this.refuses(), a = this.amount
      if (r < 0) return '$' + a + ' fits through all three gates.'
      const id = this.path()[r], n = this.nodes[id], left = this.left(id), has = n.name + (id === 'all' ? ' together have ' : ' has ')
      return n.stopped ? n.name + ' was stopped, so its gate is closed.' : left ? has + 'only $' + left + ' left today. $' + a + ' is $' + (a - left) + ' too much.' : has + 'nothing left today.'
    }
    tell(check, shop) { this.said = [check, shop]; this.querySelector('.heard').textContent = check + ' ' + shop }
    go(to, speed = 15) { const from = this.pos; return this.move((Math.abs(to - from) / speed) * 1000, (t) => { this.pos = from + (to - from) * t }) }
    now(i) { this.steps.forEach((e, k) => { if (k === i) e.setAttribute('aria-current', 'step'); else e.removeAttribute('aria-current') }) }
    async pay() {
      const path = this.path(), r = this.refuses(), a = this.amount, { at, shop } = this.plan
      this.got = 0; this.said = ['The contract looks at one limit after the other.', 'Not paid yet.']
      for (let i = 0; i < 3; i++) {
        if (i === r) {
          await this.go(-at[i] - 1.65)
          this.hit = i; this.tell('Refused. ' + this.why(), 'It gets nothing, and no limit has changed.')
          for (const x of [0.35, 0, 0.35, 0, 0.35, 0]) { this.push = x; this.draw(); await this.wait(60) }
          await this.wait(1100); this.hit = null; this.passed = 0; return this.go(0, 34)
        }
        await this.go(-at[i] + 3.2); this.passed = i + 1; this.draw(); await this.wait(140)
      }
      await this.go(-shop - 1.2); this.got = a; this.gone = true
      this.tell('$' + a + ' was within every limit.', 'It got $' + a + ', and all three gates are lower now.')
      for (let k = 0; k < a; k++) { for (const id of path) this.nodes[id].cells.push(this.nodes[this.who].color); this.draw(); await this.wait(80) }
      await this.wait(700); this.passed = this.pos = 0; this.gone = false
    }
    /** How far the page has been scrolled: 0 is the beginning of the story, 1 its end, and the gates come from -0.2 on. Where the demo stands still in the window (position: sticky), the story lasts until it goes on.
        Everywhere else it ends when all of the demo can be seen, or its end on a small screen. */
    where() {
      const h = innerHeight, me = this.getBoundingClientRect(), style = getComputedStyle(this); let gone, way, before
      if (style.position === 'sticky') { const box = this.parentElement.getBoundingClientRect(), pad = parseFloat(getComputedStyle(this.parentElement).paddingTop); gone = (parseFloat(style.top) || 0) - box.top - pad; way = box.height - pad - me.height; before = 0.7 * h }
      else { const text = this.clientWidth < 1000 ? this.querySelector('.about').getBoundingClientRect().bottom - me.top : 0, end = Math.min(h - me.height, 0.08 * h); way = Math.max(0.6 * h, 0.3 * h - text - end); gone = end + way - me.top; before = 0.4 * h }
      return gone < 0 ? Math.max(-0.2, (0.2 * gone) / before) : gone / Math.max(1, way)
    }
    /** The scrolling makes two payments, until somebody uses the demo: the gates come out of the floor, 4 dollars fit through all of them, and 6 dollars are too much for the second one. */
    seek(t) {
      if (!this.plan) return
      if (t >= 1) { if (this.busy) { this.reset(); this.busy = false; this.toggleAttribute('busy', false); this.now(-1); this.draw() } return }
      const part = (a, b) => Math.min(1, Math.max(0, (t - a) / (b - a))), soft = (x) => x * x * (3 - 2 * x), { at, shop } = this.plan, second = t >= 0.7, paid = Math.ceil(4 * part(0.58, 0.64)), stop = -at[1] - 1.65
      const rise = [0, 1, 2].map((i) => soft(part(-0.2 + i * 0.05, -0.1 + i * 0.05))), built = second ? Math.ceil(6 * part(0.7, 0.76)) : Math.ceil(4 * part(0.05, 0.14)), pos = second ? stop * (soft(part(0.78, 0.9)) - soft(part(0.95, 1))) : (-shop - 1.2) * soft(part(0.18, 0.57))
      const step = second ? (t < 0.77 ? 1 : 2) : t < 0.05 ? 0 : t < 0.17 ? 1 : t < 0.57 ? 2 : 3, hit = second && t >= 0.9 && t < 0.95 ? 1 : null, now = [rise, built, pos.toFixed(2), paid, step, hit].join(); if (now === this.last) return; this.last = now
      this.reset(); this.busy = true; this.toggleAttribute('busy', true)
      for (const id of this.path()) { const { cells } = this.nodes[id]; cells.splice(-4); for (let i = 0; i < paid; i++) cells.push('orange') }
      Object.assign(this, { rise, built, pos, hit, amount: second ? 6 : 4, passed: at.filter((y) => pos >= -y + 3.2).length, gone: !second && t >= 0.57, got: !second && t >= 0.57 ? 4 : 0 })
      this.said = hit ? ['Refused. ' + this.why(), 'It gets nothing, and no limit has changed.'] : this.got ? ['$4 was within every limit.', 'It got $4, and all three gates are lower now.'] : pos ? ['The contract looks at one limit after the other.', 'Not paid yet.'] : [this.texts[2], this.texts[3]]
      this.now(step); this.draw()
    }
    /** Somebody uses the demo, so the scrolling has no influence on it any more, and it does not have to stand still. What was seen last stays: the payment, and the limits. */
    take() {
      if (!this.told) return
      const { nodes, amount, busy } = this, { top } = this.getBoundingClientRect(); this.told = false
      if (busy) { this.reset(); if (amount === 4) Object.assign(this, { nodes, amount }); this.busy = false; this.toggleAttribute('busy', false); this.now(-1); this.draw() }
      this.parentElement.classList.add('used'); const way = this.getBoundingClientRect().top - top; if (Math.abs(way) > 1) scrollBy({ top: way, behavior: 'instant' })
    }
    async stop() { const n = this.nodes[this.path()[1]]; n.stopped = true; this.got = 0; this.tell(n.name + ' was stopped, so its gate is closed.', 'The money is still in the vault.') }
    async next() { for (let on = true; on;) { on = false; for (const n of Object.values(this.nodes)) if (n.cells.length) { n.cells.pop(); on = true } this.draw(); await this.wait(45) } this.got = 0; this.tell('It is a new day, and every gate is open to the top.', 'What was stopped stays stopped.') }
    async again() { this.reset(); this.select.value = this.who }
    draw() {
      const W = this.clientWidth; if (!W) return
      const wide = W >= 1000, at = wide ? [-6.2, -13.8, -21.4] : [-5.4, -11.6, -17.8], shop = at[2] - (wide ? 9.8 : 8.2), right = wide ? 13.6 : 9.4, front = wide ? 7.4 : 7, back = shop - 2.6
      // On a wide screen the picture stands next to the text, and together with the steps it fits into the window. On a phone it is as wide as the screen.
      const still = getComputedStyle(this).position === 'sticky', u = wide ? Math.min(17.4, W / 78, Math.max(still ? 8.5 : 12, (innerHeight - (still ? 364 : 300)) / 39.6)) : W / (right - back + front + 5), H = Math.round(wide ? 39.6 * u + 76 : 36.6 * u + 58), ox = (front + (wide ? 6 : 4.8)) * u, oy = H - ((right + front) / 2 + 2.2 + (wide ? 1.5 : 1)) * u
      this.plan = { at, shop }
      for (const n of Object.values(this.nodes)) if (n.up) n.limit = Math.max(n.cells.length, 1, Math.min(20, n.limit))
      const a = (this.amount = Math.max(1, Math.min(MOST, this.amount))), built = this.built ?? a, path = this.path(), limits = path.map((id) => this.nodes[id]), color = limits[0].color, y = -this.pos - this.push
      const room = Math.min(2.1 * u, 32), s = this.scene.view(wide ? Math.round(ox + (right - back) * u + room) : W, H, u, ox, oy), form = wide ? 'wide' : 'phone'; s.clear()
      this.dress(form); const art = this.art?.[form]?.stage ? this.art[form] : null; s.parts = art?.parts
      this.place.style.width = s.w + 'px'; this.place.style.marginLeft = wide ? Math.round(W - s.w + room) + 'px' : '' // the right corner of the plate is at the right side of the page, and its shadow goes a little further
      // X Layer carries the contract, and the contract is the way with the gates
      const base = { x: -4.6, y: back, z: -2.2, w: right + 4.6, d: front - back, h: 1.3, c: 'ink' }, lane = [-2.5, shop - 1.2, 8, 8 - shop]
      if (art) { const [a, b, c, d] = STAGE[form]; s.g.drawImage(art.stage, ox + a * u, oy + b * u, (c - a) * u, (d - b) * u) } else { s.shadows([base], -2.2); s.box(base) }
      this.logo(s, wide ? 7.5 : 6.4, wide ? 1.5 : 3.4, -0.9, wide ? 3.6 : 2)
      if (!art) s.box({ x: lane[0], y: lane[1], z: -0.9, w: lane[2], d: lane[3], h: 0.9, seams: true })
      const boxes = [...thing.agent(0, 4.2, color), ...(art ? [] : thing.shop(0, shop))]
      limits.forEach((n, i) => {
        const spent = []; for (const c of n.cells) spent.at(-1)?.[0] === c ? spent.at(-1)[1]++ : spent.push([c, 1])
        boxes.push(...thing.gate({ y: at[i], limit: n.limit, spent, stopped: n.stopped, text: '$' + n.limit, rise: this.rise[i] }))
        if (this.hit === i || !(this.busy || this.got)) boxes.push(thing.level({ y: at[i], limit: n.limit, left: this.left(path[i]), ask: a, c: color, only: this.hit === i }))
      })
      if (!this.gone && built) boxes.push(thing.coins(0, y, 0, built, color))
      if (this.got) boxes.push(thing.coins(0, shop + 4.9, 0, this.got, color))
      s.inside(...lane, 0, () => s.shadows(boxes, 0, art ? 1.3 : 1)); s.boxes(boxes)

      // Labels stand above the highest corner of a thing.
      const tags = [], busy = this.busy, tag = (...t) => tags.push(t)
      limits.forEach((n, i) => {
        const free = this.left(path[i]), low = busy ? this.hit === i : !this.got && a > free
        if (this.rise[i] > 0.6) tag(s.at(1.5, at[i] + 0.65)[0], s.at(-1.35, at[i], n.limit * COIN + 1.3)[1], '<b>' + n.name + '</b><span>' + (low ? '<i>' + sign.no + (n.stopped ? 'stopped' : '$' + (a - free) + ' too much') + '</i>' : busy && this.passed > i ? '<i class="ok">' + sign.yes + 'fits</i>' : n.stopped ? 'stopped' : '$' + free + ' left') + '</span>', wide && u > 11 ? '' : 'near')
      })
      const [mx, my] = s.at(0, y, built * COIN), step = COIN * u // the highest corner of the coins
      if (!this.gone && built && !this.pos) tag(busy ? mx : mx - (W < 480 ? 23 : 28), busy ? my : my - 7, '<b class="l-rail">$' + built + '</b>', (busy ? 'sum' : 'sum side') + (W < 360 || (W < 480 && built > 9) ? ' small' : ''))
      tag(s.at(1.5, shop + 1.7)[0] + (W < 440 ? 10 : 0), s.at(-2.4, shop - 0.4, 6.1)[1], '<b>Shop</b><span>' + (this.got ? 'got $' + this.got : 'not paid yet') + '</span>')
      this.label(tags)
      const r = this.range; r.value = a; r.disabled = !!busy; r.setAttribute('aria-valuetext', '$' + a + '. ' + this.why())
      const [hx, hy] = s.at(0, 0), top = hy - MOST * step - 10 - KNOB
      Object.assign(r.style, { left: hx - KNOB / 2 + 'px', top: top + 'px', height: (MOST - 1) * step + KNOB + 'px' }); r.style.setProperty('--above', (MOST - a) * step + 'px')

      const team = limits[1], [one, two, three, four] = this.steps, $ = (e, q) => e.querySelector(q)
      $(one, 'b').textContent = team.name; $(one, 'output').textContent = '$' + team.limit; $(two, 'output').textContent = '$' + a
      $(one, '[data-act]').disabled = !!team.stopped; $(one, '[data-act]').setAttribute('aria-label', team.stopped ? team.name + ' was stopped' : 'Stop ' + team.name)
      $(three, 'p').textContent = this.said?.[0] ?? this.why(); $(three, '[data-act]').textContent = 'Pay $' + a
      $(four, 'p').textContent = this.said?.[1] ?? this.texts[3]
      $(four, '[data-act=again]').hidden = !Object.values(this.nodes).some((n) => n.stopped)
      this.dataset.agent = color; this.select.disabled = !!busy && !this.told
      const fit = still && W + ' ' + innerHeight + document.fonts?.status; if (fit && fit !== this.fit) { this.fit = fit; this.style.setProperty('--top', Math.max(0, (innerHeight - this.offsetHeight) / 2) + 'px') }
    }
  })

  /* Tabs, copying, messages, amounts, dialogs */
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return
    if (b.role === 'tab') select(b)
    if (b.dataset.copy !== undefined) {
      const text = b.dataset.copy || b.closest('.l-code').querySelector('pre:not([hidden])').textContent
      try { await navigator.clipboard.writeText(text) } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove() }
      const old = b.innerHTML; if (b.dataset.done) return
      b.dataset.done = '1'; b.innerHTML = document.getElementById('i-check')?.innerHTML ?? 'Copied'; b.setAttribute('aria-label', 'Copied')
      setTimeout(() => { b.innerHTML = old; delete b.dataset.done; b.setAttribute('aria-label', 'Copy') }, 1400)
    }
    if (b.dataset.step) { const i = b.closest('.l-field').querySelector('input'); i.value = Math.min(Number(i.max || 1e9), Math.max(Number(i.min || 0), Number(i.value) + Number(b.dataset.step))); i.dispatchEvent(new Event('input', { bubbles: true })) }
    if (b.dataset.open) document.getElementById(b.dataset.open).showModal()
    if (b.dataset.close !== undefined) b.closest('dialog').close()
    if (b.dataset.toast) toast(b.dataset.toast, b.dataset.icon)
  })
  document.addEventListener('keydown', (e) => {
    if (e.target.role !== 'tab' || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const all = [...e.target.parentElement.querySelectorAll('[role=tab]')], to = all[(all.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]
    to.focus(); select(to)
  })
  function select(tab) {
    for (const t of tab.parentElement.querySelectorAll('[role=tab]')) {
      const on = t === tab
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; document.getElementById(t.getAttribute('aria-controls')).hidden = !on
    }
  }
  function toast(text, icon = 'i-check') {
    let box = document.querySelector('.l-toasts')
    if (!box) { box = document.createElement('div'); box.className = 'l-toasts'; box.setAttribute('role', 'status'); document.body.append(box) }
    const t = document.createElement('div'); t.className = 'l-toast'; t.innerHTML = document.getElementById(icon)?.innerHTML ?? ''; t.append(text); box.append(t)
    setTimeout(() => t.remove(), 3200)
  }

  /* One pixel for each payment of a stream: 2,048 x 512 = 1,048,576. The picture is computed once, when it is close to the window. Then each frame only
     compares two numbers for each pixel. A device without a graphics processor gets the finished picture as a file. */
  const corner = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}', head = 'precision highp float;'
  const paint = head + `
    float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    void main(){
      vec2 p=floor(gl_FragCoord.xy),q=p/512.;
      vec2 w=vec2(noise(q*1.5+3.1),noise(q*1.5+17.7))-.5;w+=.5*(vec2(noise(q*3.7+9.),noise(q*3.7+31.))-.5);q+=w*.42;
      float dx=(4.05-q.x)*.62,dy=1.05-q.y,f=fract(max(dx,dy)*4.4-.3325);
      float shade=smoothstep(0.,.02,f)*(1.-smoothstep(.66,.68,f))*(dx>dy?mix(.98,.1,f/.67):mix(.62,.03,f/.67))*(.35+.65*smoothstep(4.,.4,abs(q.x-2.6)*1.5));
      gl_FragColor=vec4(step(hash(p+.5),shade),p.x/2048.*.55+hash(p*1.7+11.)*.45,0.,1.);
    }`
  const compare = head + 'uniform sampler2D s;uniform float go;void main(){vec4 c=texture2D(s,gl_FragCoord.xy/vec2(2048.,512.));gl_FragColor=vec4(vec3(c.r*step(c.g,go)),1.);}'
  customElements.define('l-stream', class extends HTMLElement {
    connectedCallback() {
      if (this.count) return
      this.count = document.getElementById(this.getAttribute('counts'))
      const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) { near.disconnect(); this.begin() } }, { rootMargin: '700px' }); near.observe(this)
    }
    begin() {
      const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 512
      const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true })
      const buttons = document.querySelectorAll('[data-play="' + this.id + '"]')
      if (!gl || /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) { const img = new Image(2048, 512); img.src = this.getAttribute('still'); img.alt = ''; this.prepend(img); for (const b of buttons) b.hidden = true; return }
      this.prepend(canvas)
      const program = (code) => { const p = gl.createProgram(); for (const [type, text] of [[gl.VERTEX_SHADER, corner], [gl.FRAGMENT_SHADER, code]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s) } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); gl.useProgram(p); return p }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.viewport(0, 0, 2048, 512)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2048, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      const f = gl.createFramebuffer(), t = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
      program(paint); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const go = gl.getUniformLocation(program(compare), 'go'), show = (x) => { gl.uniform1f(go, x * 1.001); gl.drawArrays(gl.TRIANGLES, 0, 3); if (this.count) this.count.textContent = Math.round(x * 1048576).toLocaleString('en-US') }
      let run = 0
      this.play = () => {
        const mine = ++run, begin = performance.now(); if (calm.matches) return show(1)
        const next = (now) => { if (mine !== run) return; const x = Math.min(1, Math.max(0, (now - begin) / 4200)); show(1 - (1 - x) ** 2.2); if (x < 1) requestAnimationFrame(next) }
        requestAnimationFrame(next)
      }
      show(1)
      // The scrolling draws it. It is finished when all of the number can be seen.
      if (!calm.matches) { let soon = 0, last = 1; const follow = () => { soon ||= requestAnimationFrame(() => { soon = 0; const h = innerHeight, top = canvas.getBoundingClientRect().top, end = (this.count ?? canvas).getBoundingClientRect().bottom - 0.74 * h, x = Math.min(1, Math.max(0, (0.82 * h - top) / (0.82 * h - top + end))); if (x !== last) { run++; show((last = x)) } }) }; addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow); follow() }
      for (const b of buttons) b.addEventListener('click', () => this.play())
    }
  })

  window.Leash = { toast, cell, colors: COLORS, sleep, calm, Scene, Picture, PAINT, COIN, WORDS, thing, sign }
})()
