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

  /* One payment and every limit above it. All rows are aligned at the same dollar: what was spent is on the left of it, what is left is on the right.
     So the payment reaches equally far in every row, and the nearest wall decides. One square is one dollar. */
  const SIDE = { lime: '#8db81b', orange: '#c2440f', pink: '#d9659b', ink: '#000' }
  const SUGGEST = { crawler: 4, writer: 9, buyer1: 2, buyer2: 15, tickets: 3 }
  const AGENTS = { research: ['crawler', 'writer'], purchasing: ['buyer1', 'buyer2'], support: ['tickets'] }
  customElements.define('l-payment', class extends HTMLElement {
    connectedCallback() {
      this.id ||= 'payment-demo'
      this.reset()
      this.innerHTML = `
        <fieldset class="who"><legend>Who pays?</legend>${Object.entries(AGENTS).map(([team, ids]) => `<div><span>${this.nodes[team].name}</span><p>${ids.map((id) => `<label data-agent="${this.nodes[id].color}"><input type="radio" name="${this.id}-who" value="${id}"${id === this.who ? ' checked' : ''}><span>${this.nodes[id].name}</span></label>`).join('')}</p></div>`).join('')}</fieldset>
        <div class="view"><svg aria-hidden="true"></svg><div class="words"></div><input class="drag" type="range" min="1" aria-label="Amount of the payment in dollars"></div>
        <div class="end"><div class="verdict"><p class="l-heading"></p><p class="l-quiet"></p></div>
          <p class="do"><button class="l-btn" type="button" data-act="pay"></button><button class="l-btn quiet" type="button" data-act="stop"></button><button class="l-btn quiet" type="button" data-act="day">Next day</button><button class="l-btn quiet" type="button" data-act="again" hidden>Start again</button></p></div>
        <p class="heard" role="status"></p>`
      this.svg = this.querySelector('svg'); this.words = this.querySelector('.words'); this.range = this.querySelector('.drag')
      this.addEventListener('change', (e) => { if (e.target.type === 'radio') { this.who = e.target.value; if (!this.touched) this.amount = SUGGEST[this.who]; this.shown = null; this.draw() } })
      this.range.addEventListener('input', () => { this.amount = Number(this.range.value); this.touched = true; this.shown = null; this.draw() })
      this.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act; if (!act || this.busy) return
        this.busy = true; this.toggleAttribute('busy', true); this.range.disabled = true
        try { await this[act]() } finally { this.busy = false; this.removeAttribute('busy'); this.range.disabled = false; this.draw() }
      })
      new ResizeObserver(() => { const w = this.clientWidth; if (w && w !== this.width) { this.width = w; requestAnimationFrame(() => this.draw()) } }).observe(this)
      this.draw()
    }
    reset() { this.nodes = start(); this.who = 'buyer2'; this.amount = 15; this.at = 0; this.slide = 0; this.push = 0; this.paid = 0; this.shown = null; this.touched = false }
    spent(n) { return n.cells ? n.cells.length : n.spent }
    left(id) { const n = this.nodes[id]; return n.limit - this.spent(n) }
    path() { const p = []; for (let id = this.who; id; id = this.nodes[id].up) p.push(id); return p }
    /** The first level that refuses the payment: 0 is the agent itself, -1 means that all have room. */
    refuses(amount = this.amount) { return this.path().findIndex((id) => this.nodes[id].stopped || amount > this.left(id)) }
    name(id) { return id === 'owner' ? 'the owner' : this.nodes[id].name }
    verdict() {
      if (this.shown) return this.shown
      const path = this.path(), r = this.refuses(), a = this.amount, me = this.nodes[this.who]
      if (r < 0) { const least = path.reduce((x, y) => (this.left(y) < this.left(x) ? y : x)); return [`$${a} fits into all three limits.`, `${least === this.who ? me.name + ' itself' : this.name(least)[0].toUpperCase() + this.name(least).slice(1)} has the least left: $${this.left(least)}.`] }
      const n = this.nodes[path[r]], left = this.left(path[r])
      if (n.stopped) return [`${n.name} was stopped.`, `So ${me.name} cannot pay, although $${this.left(this.who)} of its limit is left.`]
      const over = left ? `$${a} is $${a - left} too much for ${n.name}.` : `${n.name} has nothing left today.`
      return [over, r === 0 ? `It has spent $${n.spent} of its $${n.limit} today.` : `${me.name} itself has $${this.left(this.who)} left. But ${n.name}, one level above, has spent $${this.spent(n)} of $${n.limit}.`]
    }
    tell(title, text) { this.shown = [title, text]; this.querySelector('.heard').textContent = `${title} ${text}` }
    async pay() {
      const path = this.path(), r = this.refuses(), a = this.amount, me = this.nodes[this.who]
      this.shown = [`${me.name} asks to pay $${a}.`, 'The contract looks at every limit, from the agent up to the owner.']
      this.paid = 0
      for (let i = 0; i <= (r < 0 ? path.length : r); i++) { this.at = i + 1; this.draw(); await sleep(i === r ? 240 : 460) }
      if (r >= 0) {
        const n = this.nodes[path[r]]
        this.tell('The contract refuses it.', n.stopped ? `${n.name} was stopped, and nothing below it can pay.` : `${n.name} has only $${this.left(path[r])} left today. Nothing was paid, and no limit changed.`)
        for (const x of [5, 0, 5, 0, 5, 0]) { this.push = x; this.draw(); await sleep(70) }
        await sleep(900)
        for (let i = r; i >= 0; i--) { this.at = i; this.draw(); await sleep(90) }
        return
      }
      this.paid = a; await sleep(380)
      for (const id of path) { const n = this.nodes[id]; if (n.cells) n.cells.push(...Array(a).fill(me.color)); else n.spent += a }
      const least = Math.min(...path.map((id) => this.left(id)))
      this.tell(`${me.name} paid $${a}.`, `It now counts in all three limits: ${path.map((id) => this.nodes[id].name).join(', ')}.`)
      this.at = 0; this.amount = Math.max(1, Math.min(a, least)); this.touched = false
      for (this.slide = a; this.slide > 0; this.slide--) { this.draw(); await sleep(34) }
    }
    async stop() {
      const team = this.path()[1], n = this.nodes[team]; n.stopped = true; this.paid = 0
      // an amount that would fit, so that the picture shows that the stop refuses it, and no limit
      this.amount = Math.max(1, Math.min(this.amount, ...this.path().map((id) => this.left(id)))); this.touched = false
      this.tell(`${n.name} was stopped.`, `${AGENTS[team].map((id) => this.nodes[id].name).join(' and ')} cannot pay any more. The money is still in the vault.`)
    }
    async day() {
      for (const n of Object.values(this.nodes)) { if (n.cells) n.cells = []; else n.spent = 0 }
      this.paid = 0; this.tell('A new day has begun.', 'All limits start again at midnight UTC. What was stopped stays stopped.')
    }
    async again() { this.reset(); this.querySelector(`input[value=${this.who}]`).checked = true }
    draw() {
      if (!this.width) return
      if (!this.at) this.amount = Math.min(this.amount, 25, 100 - this.spent(this.nodes.owner))
      const W = this.width, slim = W < 760, path = this.path(), me = this.nodes[this.who], [color, tint] = COLORS[me.color], side = SIDE[me.color], a = this.amount
      const L = slim ? 0 : 196, R = slim ? 0 : W < 1000 ? 130 : 190, before = slim ? 4 : 13, after = slim ? 32 : 31
      const p = Math.floor((W - L - R) / (before + after)), s = p - (p > 11 ? 3 : 2), up = slim ? 6 : 10, max = Math.min(25, 100 - this.spent(this.nodes.owner)), edge = Math.floor((W - L - R) / p), now = L + before * p, row = slim ? 82 : 92, low = slim ? 62 : 56
      const y = (i) => (4 - i) * row + low // 0 payment, 1 agent, 2 team, 3 owner, 4 shop
      const box = (x, t, w, h, c) => `<rect x="${x}" y="${t}" width="${w}" height="${h}" fill="${c}"/>`
      const block = (x, t, up) => box(x, t - up, s, s, color) + box(x, t - up + s, s, up, side)
      const shape = (state, x, t, c, free) => `<g transform="translate(${x} ${t}) scale(${s / 9})">${cell(state, 0, 0, c, free)}</g>`
      const r = this.refuses(), stop = r < 0 ? 4 : r + 1, reach = this.at || stop
      let out = ''
      const words = document.createDocumentFragment()
      // Positions are set as properties, so that the page can block style attributes.
      const word = (kind, top, html, x) => { const e = document.createElement('p'); e.className = kind; e.innerHTML = html; e.style.top = top + 'px'; if (x) e.style.left = x + 'px'; words.append(e) }
      // the way of the payment: as high as it gets
      out += box(now - 1, y(reach) - (reach === 4 ? 10 : 24), a * p, y(0) - y(reach) + 24, tint)
      path.forEach((id, k) => {
        const i = k + 1, n = this.nodes[id], spent = this.spent(n), left = n.limit - spent, t = y(i), dead = path.slice(k).some((j) => this.nodes[j].stopped), asks = reach >= i && !this.slide
        const first = this.slide - spent
        for (let c = 0; c < Math.max(n.limit, spent + (asks ? a : 0)); c++) {
          const col = c + first + before; if (col < 0 || col >= edge) continue
          const out3 = c >= n.limit, asked = asks && c >= spent && c < spent + a, x = now + (c + first) * p + (out3 ? 7 : 0)
          // squares get smaller where a row goes on outside of the picture
          const far = Math.min(col - (c > 2 && first + before < 0 ? 0 : -9), c < n.limit - 3 ? edge - 1 - col : 9), cut = far < 3 ? (3 - far) * s * 0.14 : 0
          if (asked && i === this.at && !(out3 || (dead && r === k))) { out += block(x + this.push * (left < a), t, up); continue }
          const state = c < spent ? 'spent' : asked ? (out3 || (n.stopped && r === k) ? 'refused' : 'asked') : dead ? 'stopped' : 'free'
          const paint = c < spent ? (n.cells ? COLORS[n.cells[c]][0] : color) : color
          if (cut) out += box(x + cut, t + cut, s - 2 * cut, s - 2 * cut, state === 'spent' ? paint : '#fff')
          else out += shape(state, x + (out3 ? this.push : 0), t, paint, asked ? '#fff' : dead ? 'transparent' : '#fff')
        }
        // the limit is an L that lies on its back: the squares stand on it, and its foot is the wall
        const x0 = Math.max(now + first * p - 1, L), wall = now + (first + n.limit) * p, seen = wall < L + edge * p, hit = this.at === i && r === k && this.push
        const open = now + first * p < L, x1 = seen ? wall + 4 : L + edge * p
        out += box(x0 + (open ? 2 * p : 0), t + s + 3, x1 - x0 - (open ? 2 * p : 0) - (seen ? 0 : 3 * p), 4, '#000')
        if (open) out += box(x0, t + s + 3, 4, 4, '#000') + box(x0 + p, t + s + 3, p - 6, 4, '#000')
        if (!seen) out += box(x1 - 3 * p + 6, t + s + 3, p - 6, 4, '#000') + box(x1 - 2 * p + 6, t + s + 3, 4, 4, '#000')
        if (seen) out += box(wall, t - (slim ? 14 : 24), hit ? 8 : 4, s + (slim ? 21 : 31), '#000')
        const ok = reach >= i && (r < 0 || k < r), no = reach >= i && r === k
        const mark = ok ? '<svg viewBox="0 0 12 12"><path d="M8 2h2v2h-2zM6 4h2v2h-2zM4 6h2v2h-2zM2 4h2v2h-2z" transform="translate(0 1)"/></svg>' : no ? '<svg viewBox="0 0 9 9"><path d="M0 0h3v3h-3zM6 0h3v3h-3zM3 3h3v3h-3zM0 6h3v3h-3zM6 6h3v3h-3z"/></svg>' : ''
        word('name', t, `<b>${n.name}</b><span>${n.stopped ? 'stopped' : slim ? `$${left} left` : `$${spent} of $${n.limit} spent`}</span>`)
        word('left', t, `${slim ? '' : `<b>${n.stopped ? 'Stopped' : `$${left} left`}</b>`}<span>${mark}${ok ? 'enough' : no ? (n.stopped ? 'refused' : `$${a - left} too much`) : ''}</span>`)
      })
      // the payment itself, and the shop: an awning over the place where the squares arrive
      const roof = y(4) - (slim ? 26 : 40), flap = slim ? 7 : 12
      out += box(now - 1, roof, 25 * p, slim ? 5 : 8, '#000')
      for (let c = 0; c < 25; c++) out += box(now - 1 + c * p, roof + (slim ? 5 : 8), p, flap, c % 2 ? '#fff' : '#000') + (c % 2 ? '' : box(now - 1 + c * p + 2, roof + (slim ? 5 : 8) + flap, p - 4, 3, '#000'))
      if (!this.at) for (let c = 0; c < a; c++) out += block(now + c * p, y(0), up)
      else out += box(now - 1, y(0) + s + 3, a * p, 4, color)
      const got = this.at === 4 ? a : this.paid
      if (got) for (let c = 0; c < got; c++) out += this.at === 4 ? block(now + c * p, y(4), slim ? 4 : up) : box(now + c * p, y(4), s, s, color)
      word('name', y(4) - (slim ? 8 : 0), `<b>Shop</b><span>${got ? `got $${got}` : 'not paid yet'}</span>`)
      word('name', y(0), `<b>Payment</b><span>one square is ${slim ? '$1' : 'one dollar'}</span>`)
      if (!this.at) word('left sum', y(0), `<b class="l-rail">$${a}</b>`, slim ? 0 : now + a * p + 52)
      const H = y(0) + s + (slim ? 24 : 26)
      this.svg.setAttribute('width', W); this.svg.setAttribute('height', H); this.svg.innerHTML = out; this.words.replaceChildren(words)
      const knob = 36
      this.range.max = max; this.range.value = a
      this.range.setAttribute('aria-valuetext', `$${a}. ${this.verdict().join(' ')}`)
      Object.assign(this.range.style, { left: now + p + 'px', top: y(0) + s / 2 - 28 + 'px', width: (max - 1) * p + knob + 'px' })
      this.dataset.agent = me.color; this.toggleAttribute('slim', slim)
      const [title, text] = this.verdict(), v = this.querySelector('.verdict'); v.children[0].textContent = title; v.children[1].textContent = text
      const team = path[1], b = (k) => this.querySelector(`[data-act=${k}]`)
      b('pay').textContent = `Pay $${a}`; b('stop').textContent = `Stop ${this.nodes[team].name}`; b('stop').hidden = !!this.nodes[team].stopped
      b('again').hidden = !Object.values(this.nodes).some((n) => n.stopped)
      for (const i of this.querySelectorAll('input[type=radio]')) i.disabled = !!this.busy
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

  window.Leash = { toast, cell, colors: COLORS, sides: SIDE, sleep, calm }
})()
