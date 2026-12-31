/* Part 1: the same requests, once with the limit in the program and once in the contract. One square is one dollar. */
(() => {
  const { cell, colors, sleep } = window.Leash
  const [lime] = colors.lime, MONEY = 24, LIMIT = 10, ASK = 4
  customElements.define('l-part-1', class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `<div class="l-tile">
        <div class="row" data-row="0"><p><b>Limit in the program</b><span></span></p><svg aria-hidden="true"></svg></div>
        <div class="row" data-row="1"><p><b>Limit in the contract</b><span></span></p><svg aria-hidden="true"></svg></div>
        <div class="said" role="status"><p class="l-heading"></p><p class="l-quiet"></p></div>
        <div class="controls"><button class="l-btn" type="button" data-do="ask">Ask for $${ASK}</button><button class="l-btn quiet" type="button" data-do="damage">Break the check in the program</button><button class="l-btn quiet" type="button" data-do="again">Start again</button></div></div>`
      this.rows = [...this.querySelectorAll('.row')]
      this.addEventListener('click', async (e) => {
        const what = e.target.closest('[data-do]')?.dataset.do
        if (!what || this.busy) return
        this.busy = true
        try { await this[what]() } finally { this.busy = false }
      })
      this.again()
      new ResizeObserver(() => { const w = this.rows[0].clientWidth; if (w && w !== this.width) { this.width = w; requestAnimationFrame(() => this.draw()) } }).observe(this)
    }
    say(title, text) { const [a, b] = this.querySelectorAll('.said p'); a.textContent = title; b.textContent = text }
    again() {
      this.spent = [0, 0]; this.asks = [0, 0]; this.broken = false
      this.say('The agent may spend $10 a day.', 'In both rows there are $24, and the same agent asks.')
      this.draw()
    }
    damage() {
      this.broken = true; this.asks = [0, 0]
      this.say('The check in the program does not work any more.', 'The program would now pay everything. Ask again.')
      this.draw()
    }
    async ask() {
      this.asks = [ASK, ASK]; this.draw(); await sleep(420)
      const paid = this.spent.map((n, i) => n + ASK <= (i === 0 && this.broken ? MONEY : LIMIT)), gone = this.spent[0] + ASK > MONEY
      this.spent = this.spent.map((n, i) => n + (paid[i] ? ASK : 0))
      this.asks = paid.map((ok) => (ok ? 0 : ASK))
      const [a, b] = this.spent
      if (paid[0] && paid[1]) this.say(`Both pay $${ASK}.`, this.broken ? 'The contract still counts, the program does not.' : `$${b} of the $${LIMIT} for today is spent.`)
      else if (paid[0]) this.say('The program pays. The contract refuses.', a === MONEY ? `All $${MONEY} in the upper row are gone. In the lower row, $${MONEY - b} are still there.` : `In the upper row, $${a} are spent, $${a - LIMIT} more than the limit.`)
      else if (paid[1]) this.say('The contract pays. The program has nothing left.', `$${b} of the $${LIMIT} for today is spent in the lower row.`)
      else if (gone) this.say('The upper row is empty.', `The contract refuses, and $${MONEY - b} are still in the vault.`)
      else this.say('Both refuse it.', `$${b} and $${ASK} more would be $${b + ASK}. The limit is $${LIMIT}.`)
      this.draw()
    }
    draw() {
      this.querySelector('[data-do=damage]').disabled = this.broken
      if (!this.width) return
      const p = Math.min(28, Math.floor((this.width - 12) / MONEY)), s = p - (p > 13 ? 3 : 2), line = p > 13 ? 4 : 3, top = p > 13 ? 14 : 9
      this.rows.forEach((row, k) => {
        const spent = this.spent[k], asks = this.asks[k], open = k === 0 && this.broken
        let out = ''
        for (let i = 0; i < MONEY; i++) {
          const x = i * p + 1 + (i >= LIMIT ? line + 5 : 0), over = i >= LIMIT
          const state = i < spent ? 'spent' : i < spent + asks ? (over && !open ? 'refused' : 'asked') : 'free'
          out += `<g transform="translate(${x} ${top}) scale(${s / 9})">${cell(state, 0, 0, lime, over && state === 'free' ? '#d3d8df' : '#fff')}</g>`
        }
        // The limit is an L that lies on its back. If the check is broken, only a trace of it is left.
        const wall = LIMIT * p + 1, y = top + s + 3, dot = (x, t) => `<rect x="${x}" y="${t}" width="${line}" height="${line}" fill="#8b939f"/>`
        if (open) {
          for (let x = 0; x < wall - line; x += line * 4) out += dot(x, y)
          for (let t = y; t >= 0; t -= line * 3) out += dot(wall, t)
        } else out += `<path d="M0 ${y}H${wall}V0h${line}V${y + line}H0z"/>`
        const svg = row.querySelector('svg')
        svg.setAttribute('width', this.width); svg.setAttribute('height', y + line); svg.innerHTML = out
        row.querySelector('span').textContent = `$${spent} spent`
      })
    }
  })
})()
