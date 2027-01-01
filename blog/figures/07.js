/* Part 7: 48 planted mistakes, and how many requests were needed to notice them. One cube is one mistake.
   Measured on 31 December 2026: each mistake was put into a copy of lean/Leash/Spec.lean, and the copy answered the requests of contracts/test/runs.txt, until an answer or the
   state after it was a different one. The numbers of the requests are in the table below the picture. */
(() => {
  const { Figure, WORDS } = Leash, STOPS = [1, 10, 100, 1000, 6000], say = (n) => n.toLocaleString('en-US')
  const C = 1.9, lane = (i) => i * 6.2, TOTAL = 48
  customElements.define('l-part-7', class extends Figure {
    static asks = [['After how many requests do you stop?', STOPS.map(say), 2]]
    connectedCallback() {
      if (this.scene) return
      const first = [...this.closest('figure').querySelectorAll('td:first-child')].map((e) => Number(e.textContent.replace(',', '')))
      this.found = STOPS.map((stop, i) => first.filter((n) => n <= stop && n > (STOPS[i - 1] ?? 0)).length)
      super.connectedCallback()
    }
    words(pick) {
      const n = this.found.slice(0, pick + 1).reduce((a, b) => a + b), example = ['An agent can spend one unit more than its limit.', 'An agent can pay after its time has ended.', 'An agent can change its own limit.', 'A seller can collect more than was reserved.'][pick]
      return n === TOTAL ? ['All 48 mistakes are noticed.', 'The last one was noticed by request 1,940.'] : [n + ' of 48 mistakes ' + (n === 1 ? 'is' : 'are') + ' noticed.', 'One of the others: “' + example + '”']
    }
    result(pick) { this.known = this.found.map((n, i) => (i <= pick ? n : 0)) }
    async story(pick) {
      const from = this.known, to = this.found.map((n, i) => (i <= pick ? n : 0)), all = to.map((n, i) => Math.abs(n - from[i])), sum = all.reduce((a, b) => a + b, 0); this.say(...this.words(pick))
      await this.move(Math.min(1100, 200 + sum * 30), (t) => {
        let left = t * sum, up = to.some((n, i) => n > from[i]); const now = from.slice()
        for (const i of up ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0]) { const go = Math.min(all[i], left); left -= go; now[i] = from[i] + Math.sign(to[i] - from[i]) * Math.round(go) }
        this.known = now
      })
    }
    paint(s, W, small) {
      const left = 7, right = 31.2, u = Math.min(16.6, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = 12 + 4.6 * u
      s.view(W, Math.round(top + 20.2 * u), u, ox, top); s.clear()
      const plate = { x: -1, y: -1, z: -0.8, w: lane(4) + 2 * C + 2, d: 2 * C + 2, h: 0.8 }, boxes = []
      s.shadows([plate], -0.8); s.box(plate)
      STOPS.forEach((stop, i) => {
        for (let n = 0; n < this.found[i]; n++) boxes.push({ x: lane(i) + (n % 2) * C, y: (Math.floor(n / 2) % 2) * C, z: Math.floor(n / 4) * C, w: C - 0.12, d: C - 0.12, h: C - 0.12, c: n < this.known[i] ? 'ink' : 'lime' })
        s.text('floor', lane(i) + C + 0.7, 2 * C + 1.7, -0.8, say(stop), 2, { color: i <= this.picks[0] ? '#000' : '#a3aab5', align: 'right', font: WORDS })
      })
      s.shadows(boxes); s.boxes(boxes)
    }
  })
})()
