/* Part 2: one day of three agents that share $40. One square is one dollar. */
(() => {
  const { cell, colors, sleep } = window.Leash
  const BUDGET = 40, CAP = 20, STEP = 5, BILL = 10, GREY = '#d3d8df', AGENTS = [['Search', 'lime'], ['Orders', 'orange'], ['Backup', 'pink']]
  customElements.define('l-part-2', class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `<div class="l-tile">
        <label class="floor"><span>Guaranteed for Backup</span><b></b><input type="range" min="0" max="${CAP}" value="0"></label>
        <div class="row whole"><p><b>Budget of the owner</b><span></span></p><svg aria-hidden="true"></svg></div>
        ${AGENTS.map(([name]) => `<div class="row"><p><b>${name}</b><span></span></p><svg aria-hidden="true"></svg></div>`).join('')}
        <div class="said" role="status"><p class="l-heading"></p><p class="l-quiet"></p></div>
        <div class="controls"><button class="l-btn" type="button">Run the day</button></div></div>`
      this.rows = [...this.querySelectorAll('.row')]; this.range = this.querySelector('input')
      this.range.addEventListener('input', () => { this.run = 0; this.morning() })
      this.querySelector('button').addEventListener('click', () => this.day())
      this.morning()
      new ResizeObserver(() => { const w = this.rows[0].clientWidth; if (w && w !== this.width) { this.width = w; requestAnimationFrame(() => this.draw()) } }).observe(this)
    }
    say(title, text) { const [a, b] = this.querySelectorAll('.said p'); a.textContent = title; b.textContent = text }
    get floors() { return [0, 0, Number(this.range.value)] }
    /** The rule of the contract: an agent counts against the budget for its floor or for what it has spent, whichever is more. */
    left() { return BUDGET - this.spent.reduce((sum, n, i) => sum + Math.max(n, this.floors[i]), 0) }
    can(i) { return Math.min(CAP - this.spent[i], this.left() + Math.max(0, this.floors[i] - this.spent[i])) }
    morning() {
      this.spent = [0, 0, 0]; this.asks = [0, 0, 0]
      const f = this.floors[2]
      this.say('The day begins.', f ? `$${f} are guaranteed for Backup. The others can spend $${BUDGET - f} together.` : 'Nothing is guaranteed. Each agent can spend up to $20.')
      this.draw()
    }
    async day() {
      const mine = (this.run = (this.run ?? 0) + 1), stopped = () => mine !== this.run
      this.morning(); await sleep(350)
      const done = [false, false]
      for (let i = 0; !(done[0] && done[1]); i = 1 - i) {
        if (stopped()) return
        if (done[i]) continue
        if (this.spent[i] === CAP) { done[i] = true; continue }
        const ok = STEP <= this.can(i)
        this.asks = [0, 0, 0]; this.asks[i] = STEP
        this.say(`${AGENTS[i][0]} asks for $${STEP}.`, ok ? 'It fits into the limit and into the budget.' : `Only $${this.can(i)} can be spent, so the contract refuses it.`)
        this.draw(); await sleep(ok ? 260 : 700); if (stopped()) return
        if (ok) this.spent[i] += STEP; else done[i] = true
        this.asks[i] = 0; this.draw(); await sleep(90)
      }
      const can = this.can(2), [a, b] = this.spent
      this.asks = [0, 0, BILL]; this.say(`In the evening, Backup asks for $${BILL}.`, 'This is its bill for storage.'); this.draw(); await sleep(1100); if (stopped()) return
      if (can >= BILL) {
        this.spent[2] = BILL; this.asks = [0, 0, 0]
        const over = BUDGET - a - b - BILL
        this.say(`Backup pays its bill of $${BILL}.`, `Search spent $${a} and Orders $${b}. ${over ? `$${over} of the budget are left over.` : 'Nothing of the budget is left over.'}`)
      } else this.say(`Backup cannot pay its bill of $${BILL}.`, `Search spent $${a} and Orders $${b}. Backup can spend ${can ? `only $${can}` : 'nothing'}, although its own limit is $${CAP}.`)
      this.draw()
    }
    draw() {
      this.querySelector('.floor b').textContent = `$${this.floors[2]}`
      this.range.setAttribute('aria-valuetext', `$${this.floors[2]} guaranteed for Backup`)
      if (!this.width) return
      const p = Math.min(30, Math.floor((this.width - 5) / CAP)), s = p - 3, line = p > 13 ? 4 : 3, cut = p > 13 ? 12 : 8
      const picture = (row, cells, lines, text) => {
        let out = ''
        cells.forEach(([state, color, free], i) => { out += `<g transform="translate(${(i % CAP) * p + 1} ${cut + Math.floor(i / CAP) * p}) scale(${s / 9})">${cell(state, 0, 0, color, free)}</g>` })
        const y = cut + lines * p, wall = CAP * p + 1, svg = row.querySelector('svg')
        out += `<path d="M0 ${y}H${wall}V0h${line}V${y + line}H0z"/>`
        svg.setAttribute('width', wall + line); svg.setAttribute('height', y + line); svg.innerHTML = out
        row.querySelector('span').textContent = text
      }
      const kept = Math.max(0, this.floors[2] - this.spent[2]), [pink, tint] = colors.pink, whole = []
      this.spent.forEach((n, i) => { for (let k = 0; k < n; k++) whole.push(['spent', colors[AGENTS[i][1]][0]]) })
      const sum = whole.length
      for (let k = sum; k < BUDGET; k++) whole.push(k >= BUDGET - kept ? ['floor', pink, tint] : ['free', '', '#fff'])
      this.asks.forEach((n, i) => { // where the squares of this request would go
        const color = colors[AGENTS[i][1]][0], ok = n <= this.can(i), inside = i === 2 ? Math.min(n, kept) : 0
        for (let k = 0; k < n - inside; k++) if (sum + k < BUDGET) whole[sum + k] = [ok ? 'asked' : 'refused', color, '#fff']
        for (let k = 0; k < inside; k++) whole[BUDGET - kept + k] = [ok ? 'asked' : 'refused', color, '#fff']
      })
      picture(this.rows[0], whole, 2, `$${this.spent.reduce((x, y) => x + y)} of $${BUDGET} spent`)
      AGENTS.forEach(([, name], i) => {
        const [color, light] = colors[name], n = this.spent[i], can = this.can(i), cells = []
        for (let k = 0; k < CAP; k++) cells.push(k < n ? ['spent', color] : k < n + this.asks[i] ? [this.asks[i] <= can ? 'asked' : 'refused', color, '#fff'] : k < this.floors[i] ? ['floor', color, light] : ['free', color, k < n + can ? '#fff' : GREY])
        picture(this.rows[i + 1], cells, 1, `$${n} of $${CAP} spent`)
      })
    }
  })
})()
