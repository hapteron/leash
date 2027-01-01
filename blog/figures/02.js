/* Part 2: one day of three agents that share $40. One block is $5. */
(() => {
  const { Figure, thing, PAINT, WORDS, sign } = Leash
  const BUDGET = 40, CAP = 20, BILL = 10, BLOCK = 5, NAMES = ['Search', 'Orders', 'Backup'], COLORS = ['lime', 'orange', 'pink']
  const unit = 1.15, w = 3, GATE = -1.3, FRONT = 1.9, BACK = -8.6, WIDE = 11.8, lane = (i) => i * 4.4
  customElements.define('l-part-2', class extends Figure {
    static asks = [['How much is guaranteed for Backup?', ['$0', '$5', '$10', '$15', '$20']]]
    words(pick) {
      return [
        ['Backup cannot pay its bill of $10.', 'Search and Orders have spent the whole budget, $20 each. Backup is within its own limit, but nothing is left.'],
        ['Backup cannot pay its bill of $10.', 'Search has spent $20 and Orders $15. Only the guaranteed $5 are left.'],
        ['Backup pays its bill of $10.', 'Search and Orders had to stop at $15 each. Nothing of the budget is left over.'],
        ['Backup pays its bill of $10.', 'Search had to stop at $15 and Orders at $10. In the evening, $5 are left over.'],
        ['Backup pays its bill of $10.', 'Search and Orders had to stop at $10 each. In the evening, $10 are left over.'],
      ][pick]
    }
    /** The rule of the contract: an agent counts against the budget for its guaranteed part or for what it has spent, whichever is more. */
    can(i) { const [a, b, c] = this.spent, left = BUDGET - a - b - Math.max(this.kept, c); return Math.min(CAP - this.spent[i], left + (i === 2 ? Math.max(0, this.kept - c) : 0)) }
    /** Search and Orders ask for $5 in turns until they are refused. In the evening, Backup asks for its bill. */
    *day() {
      for (let i = 0, done = [0, 0]; !(done[0] && done[1]); i = 1 - i) {
        if (done[i] || this.spent[i] === CAP) { done[i] = 1; continue }
        const ok = BLOCK <= this.can(i); yield { i, n: 1, ok }; if (!ok) done[i] = 1
      }
      yield { i: 2, n: BILL / BLOCK, ok: BILL <= this.can(2) }
    }
    morning(pick) { Object.assign(this, { kept: pick * BLOCK, spent: [0, 0, 0], has: [CAP, CAP, BILL], hangs: [], moves: null, no: false }); this.dataset.agent = 'pink' }
    hang(i, n) { for (; n; n--) this.hangs.push([COLORS[i], 1]) }
    result(pick) { this.morning(pick); for (const { i, n, ok } of this.day()) if (ok) { this.spent[i] += n * BLOCK; this.has[i] -= n * BLOCK; this.hang(i, n) } else this.no = i === 2 }
    async story(pick) {
      this.morning(pick); this.draw(); this.say('The day begins.', pick ? 'Search and Orders can spend only $' + (BUDGET - this.kept) + ' together.' : 'Nothing is kept for Backup.'); await this.wait(600)
      for (const { i, n, ok } of this.day()) {
        if (i === 2) { this.say('In the evening, Backup asks for $10.', 'This is its bill for storage.'); await this.wait(700) }
        this.has[i] -= n * BLOCK; this.moves = { i, n, t: 0 }; let hung = false
        await this.move((ok ? 270 : 380) * n ** 1.2, (t) => { this.moves.t = ok ? t : t < 0.6 ? t * 0.78 : (1 - t) * 1.17; if (ok && t > 0.5 && !hung) { hung = true; this.hang(i, n) } })
        this.moves = null; if (ok) this.spent[i] += n * BLOCK; else { this.has[i] += n * BLOCK; this.no = i === 2 }
        this.draw(); await this.wait(i === 2 ? 400 : 30)
      }
    }
    paint(s, W, small) {
      const left = small ? 13.4 : 14.8, right = 27.6, u = Math.min(16.6, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = (small ? 26 : 30) + 12 * u
      s.view(W, Math.round(top + (small ? 13 : 14.2) * u), u, ox, top); s.clear()
      const base = { x: -2.4, y: -10, z: -1, w: 19.6, d: 15.9, h: 1, c: 'ink' }, boxes = [], tags = [], count = BUDGET / BLOCK, kept = Math.max(0, this.kept - this.spent[2]) / BLOCK
      s.shadows([base], -1); s.box(base); this.logo(s, 14.3, 5, 0, 1.9)
      boxes.push(...thing.gate({ y: GATE, w: WIDE, unit, limit: count, spent: this.hangs, text: '$' + BUDGET }))
      // The guaranteed part is at the bottom of the gate. Only Backup can go through it, and the others have to stay above it.
      if (kept) boxes.push({ x: -0.25, y: GATE + 0.6, z: 0, w: WIDE + 0.5, d: 0.02, h: kept * unit, still: true, draw: (q) => {
        const X = -0.25, Y = GATE + 0.6, E = X + WIDE + 0.5, H = kept * unit
        q.g.globalAlpha = 0.92; q.fill([[X, Y, 0], [E, Y, 0], [E, Y, H], [X, Y, H]], PAINT.pink[4], null); q.g.globalAlpha = 1; q.line([[X, Y, H], [E, Y, H]], PAINT.pink[2], 2)
        q.text('left', (X + E) / 2, Y, H / 2 - 0.36, 'kept for Backup', 1, { color: '#000', font: WORDS })
      } })
      NAMES.forEach((name, i) => {
        const X = lane(i), c = COLORS[i]
        if (!small) boxes.push(...thing.agent(X, 7.2, c))
        s.text('floor', X + 2.05, small ? 12.6 : 14.2, -1, name, small ? 1.7 : 1.55, { color: '#000', align: 'left', font: WORDS })
        if (this.has[i]) boxes.push(thing.coins(X, this.no && i === 2 ? 0.3 : FRONT, 0, this.has[i] / BLOCK, c, { unit }))
        if (this.spent[i]) boxes.push(thing.coins(X, BACK, 0, this.spent[i] / BLOCK, c, { unit }))
      })
      if (this.moves) {
        const { i, n, t } = this.moves, from = i === 2 ? 0 : (this.has[i] / BLOCK) * unit, over = i === 2 ? 0 : kept * unit, to = (this.spent[i] / BLOCK) * unit, p = Math.min(1, t * 2), q = Math.max(0, t * 2 - 1)
        boxes.push(thing.coins(lane(i), FRONT + (GATE - 0.85 - FRONT) * p + (BACK - GATE + 0.85) * q, from + (over - from) * Math.min(1, p * 1.6) + (to - over) * q, n, COLORS[i], { unit }))
      }
      if (this.no) boxes.push(thing.level({ x: lane(2), y: GATE, unit, limit: count, left: this.can(2) / BLOCK, ask: BILL / BLOCK, c: 'pink', only: true }))
      s.shadows(boxes); s.boxes(boxes)
      tags.push([...s.at(-1.35, GATE, count * unit + 1.3), '<b>Budget for all three</b>', 'from'])
      if (this.no) tags.push([...s.at(lane(2), 0.3, 2 * unit), '<i>' + sign.no + 'refused</i>'])
      if (this.spent[2]) tags.push([...s.at(lane(2), BACK, 2 * unit), '<i class="ok">' + sign.yes + 'bill paid</i>'])
      this.label(tags)
    }
  })
})()
