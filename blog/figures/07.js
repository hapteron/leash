/* 48 planted mistakes, and the number of the request that noticed each of them. Measured on 31 December 2026: each mistake was put into a copy of
   lean/Leash/Spec.lean, and the copy answered the requests of contracts/test/runs.txt, until an answer or the state after it was a different one. */
(() => {
  const MISTAKES = [
    [28, 'A new day starts without the guaranteed parts of the agents below.'],
    [13, 'The counters do not start again on a new day.'],
    [17, 'The level above is charged as if nothing were guaranteed.'],
    [76, 'An agent can spend one unit more than its limit.'],
    [8, 'An agent cannot spend the last unit of its limit.'],
    [37, 'Payments are not compared with the money of the day.'],
    [58, 'Only the limit of the agent itself is checked.'],
    [17, 'The level above pays for what was already guaranteed.'],
    [108, 'Money that comes back is not given back to the levels above.'],
    [86, 'Money that comes back is returned to the levels above in full, although a part of it was guaranteed.'],
    [109, 'A changed guarantee is added, and the old one stays.'],
    [267, 'A guarantee is changed with the counter of an earlier day.'],
    [17, 'The money of the day forgets what was spent on this day.'],
    [84, 'An agent can pay after its time has ended.'],
    [229, 'An agent can pay one second too long.'],
    [84, 'An agent below a stopped one can still pay.'],
    [1209, 'Only the list of payees of the agent itself is asked.'],
    [251, 'A stopped agent can still give orders.'],
    [217, 'An agent can change its own limit.'],
    [364, 'An agent can change agents that are not below it.'],
    [109, 'A stopped agent keeps its guaranteed part.'],
    [1089, 'Stopping an agent twice gives its guaranteed part back twice.'],
    [33, 'Reserved money can be spent again.'],
    [23, 'A payment of nothing is accepted.'],
    [7, 'The list of payees is ignored.'],
    [8, 'A payment does not lower the free money.'],
    [27, 'A withdrawal does not lower the money of the day.'],
    [1, 'A deposit counts only from the next day.'],
    [115, 'A guaranteed part can be larger than the limit.'],
    [304, 'More is guaranteed to agents than the one above them has.'],
    [4, 'The tree can get one level too deep.'],
    [2, 'An ordinary key is accepted where only post-quantum keys are allowed.'],
    [723, 'An agent can add agents below somebody else.'],
    [14, 'The guaranteed part of a new agent is not charged above it.'],
    [172, 'The limits of a stopped agent can still be changed.'],
    [134, 'A guarantee can fall below those of the agents below.'],
    [1921, 'The guaranteed part of the owner can be lower than its limit.'],
    [133, 'A new limit does not charge the level above.'],
    [54, 'A reservation can be made that has already expired.'],
    [127, 'A reservation can last too long.'],
    [1940, 'A seller can collect more than was reserved.'],
    [347, 'A one-time payment can be collected in parts.'],
    [157, 'A one-time payment can be collected too late.'],
    [150, 'Anybody can give a reservation back before it expires.'],
    [828, 'A reservation is free again one second too late.'],
    [125, 'A reservation of an earlier day lowers what was spent today.'],
    [22, 'A reservation can be given back twice.'],
    [22, 'Money that comes back counts twice on the same day.'],
  ]
  const TOTAL = 6000, STEPS = 60, last = Math.max(...MISTAKES.map((m) => m[0]))
  const { cell, sleep } = window.Leash, number = (n) => n.toLocaleString('en-US')
  // The slider is logarithmic: 0, 1, 2 … 6,000.
  const requests = (v) => (v === 0 ? 0 : Math.round(TOTAL ** ((v - 1) / (STEPS - 1))))

  customElements.define('l-part-7', class extends HTMLElement {
    connectedCallback() {
      if (this.grid) return
      this.innerHTML = `
        <p class="count"><b class="l-rail"></b><span></span></p>
        <div class="grid" role="group" aria-label="48 planted mistakes">${MISTAKES.map((_, i) => `<button type="button" tabindex="${i ? -1 : 0}" aria-pressed="false"><svg viewBox="0 0 9 9" aria-hidden="true"></svg></button>`).join('')}</div>
        <p class="which" role="status"></p>
        <div class="move"><label>Number of requests<input type="range" min="0" max="${STEPS}" value="0"></label><button class="l-btn" type="button">Run all requests</button></div>`
      this.grid = [...this.querySelectorAll('.grid button')]; this.range = this.querySelector('input'); this.which = this.querySelector('.which')
      this.grid.forEach((b, i) => { b.addEventListener('click', () => this.show(i)); b.addEventListener('mouseenter', () => this.show(i)) })
      this.querySelector('.grid').addEventListener('keydown', (e) => {
        const columns = getComputedStyle(this.querySelector('.grid')).gridTemplateColumns.split(' ').length
        const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key], to = this.grid.indexOf(e.target) + by
        if (!by) return
        e.preventDefault()
        if (this.grid[to]) { this.grid[to].focus(); this.show(to) }
      })
      this.range.addEventListener('input', () => { this.run = 0; this.picked = undefined; this.draw(requests(Number(this.range.value))) })
      this.querySelector('.l-btn').addEventListener('click', async () => {
        const run = this.run = (this.run ?? 0) + 1; this.picked = undefined
        for (let v = 0; v <= STEPS && this.run === run; v++) { this.range.value = v; this.draw(requests(v), v < STEPS); await sleep(70) }
      })
      this.range.value = 32; this.draw(requests(32))
    }
    show(i) {
      this.picked = i
      this.grid.forEach((b, k) => { b.setAttribute('aria-pressed', k === i); b.tabIndex = k === i ? 0 : -1 })
      this.which.textContent = `Mistake ${i + 1}: ${MISTAKES[i][1]} Request ${number(MISTAKES[i][0])} noticed it.`
    }
    draw(n, silent) {
      let noticed = 0
      MISTAKES.forEach(([first], i) => {
        const yes = first <= n; noticed += yes
        const b = this.grid[i]; b.setAttribute('aria-pressed', false); b.setAttribute('aria-label', `Mistake ${i + 1}, ${yes ? 'noticed' : 'not noticed yet'}`)
        if (b.yes !== yes) { b.yes = yes; b.firstChild.innerHTML = cell(yes ? 'spent' : 'free', 0, 0, '#000', '#fff') }
      })
      this.querySelector('.count b').textContent = `${noticed}`; this.querySelector('.count span').textContent = `of 48 mistakes are noticed after ${number(n)} ${n === 1 ? 'request' : 'requests'}`
      this.range.setAttribute('aria-valuetext', `${number(n)} requests, ${noticed} of 48 mistakes noticed`)
      if (!silent) this.which.textContent = noticed === 48 ? `The last mistake was noticed by request ${number(last)}. Choose a square to see its mistake.` : 'A black square is a mistake that was noticed. Choose a square to see its mistake.'
      else this.which.textContent = ''
    }
  })
})()
