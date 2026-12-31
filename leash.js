/* Behaviour of the LEASH components. No dependencies. Works without a server. */
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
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
      new ResizeObserver(() => { const w = this.clientWidth; if (w && w !== this.width) { this.width = w; this.draw() } }).observe(this)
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

  /* One pixel for each payment of a stream: 2,048 x 512 = 1,048,576 */
  const vertex = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
  const fragment = `precision highp float;uniform float t,go;
    float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    void main(){
      vec2 p=floor(gl_FragCoord.xy);vec2 q=p/512.;
      vec2 w=vec2(noise(q*1.5+3.1),noise(q*1.5+17.7))-.5;w+=.5*(vec2(noise(q*3.7+9.),noise(q*3.7+31.))-.5);
      q+=w*.42;
      float dx=(4.05-q.x)*.62,dy=q.y-.0;float d=max(dx,1.05-dy);float side=dx>1.05-dy?1.:0.;
      float s=d*4.4-t*.35;float f=fract(s);
      float band=smoothstep(.0,.02,f)*(1.-smoothstep(.66,.68,f));
      float shade=band*(side>.5?mix(.98,.10,f/.67):mix(.62,.03,f/.67));
      shade*=.35+.65*smoothstep(4.0,.4,abs(q.x-2.6)*1.5);
      float on=step(hash(p+.5),shade);
      float arrive=(p.x/2048.)*.55+hash(p*1.7+11.)*.45;
      gl_FragColor=vec4(vec3(on*step(arrive,go)),1.);
    }`
  customElements.define('l-stream', class extends HTMLElement {
    connectedCallback() {
      const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 512; this.prepend(canvas)
      const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true }); if (!gl) return
      const program = gl.createProgram()
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s) }
      gl.linkProgram(program); gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      const p = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
      const at = (n) => gl.getUniformLocation(program, n)
      const count = document.getElementById(this.getAttribute('counts'))
      const show = (go) => { gl.uniform1f(at('go'), go * 1.001); gl.uniform1f(at('t'), 0.4 + go * 0.55); gl.drawArrays(gl.TRIANGLES, 0, 3); if (count) count.textContent = Math.round(go * 1048576).toLocaleString('en-US') }
      let run = 0
      this.play = () => {
        const mine = ++run; if (calm.matches) return show(1)
        const begin = performance.now()
        const next = (now) => { if (mine !== run) return; const x = Math.min(1, Math.max(0, (now - begin) / 4200)); show(1 - (1 - x) ** 2.2); if (x < 1) requestAnimationFrame(next) }
        requestAnimationFrame(next)
      }
      show(1)
      const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); this.play() } }, { threshold: 0.35 }); seen.observe(canvas)
      document.querySelectorAll(`[data-play="${this.id}"]`).forEach((b) => b.addEventListener('click', () => this.play()))
    }
  })

  window.Leash = { toast }
})()
