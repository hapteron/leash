/* Part 1: the same agent and the same requests, with the limit in two places. One coin is one dollar, and one packet is one request. */
(() => {
  const { Figure, thing, COIN } = Leash
  const MONEY = 24, LIMIT = 10, PAY = 4, w = 2.2, NEXT = [13.6, 7] // the second way is the first one, moved by NEXT
  const MID = 1.35, STEP = w + 0.5, GATE = -1.3, STOP = 0.5
  // Six packets stand in front of the gate, and six places are behind it. The first ones to go are the closest, and they go to the furthest places.
  const here = (i) => [(i % 2) * STEP, 1.9 + Math.floor(i / 2) * STEP], there = (i) => [(i % 2) * STEP, -12.4 + Math.floor(i / 2) * STEP]
  customElements.define('l-part-1', class extends Figure {
    static asks = [['The agent was tricked. What else goes wrong?', ['Nothing else', 'The program restarts', 'Its key is copied'], 0, 'tall']]
    words(pick) {
      return [
        ['$8 are lost in both cases.', 'A third payment would make it $12. The limit is $10, so both places refuse it.'],
        ['The program loses all $24. The contract loses $8.', 'After each restart, the program begins to count at zero. The contract still knows what was spent today.'],
        ['The program loses all $24. The contract loses $8.', 'A thief with the key does not run the program, so nobody checks the limit. The contract checks every payment, whoever asks.'],
      ][pick]
    }
    /** went: packets that have arrived, spent: what the gate has counted, at: where the next packet is, no: it is refused. */
    fresh() { this.ways = [0, 1].map(() => ({ went: 0, spent: 0, at: 0, over: 0, no: false, off: false })); this.thief = this.picks[0] === 2 }
    result(pick) {
      this.fresh()
      for (const way of this.ways) Object.assign(way, { went: 2, spent: 8, at: 1, no: true })
      if (pick) Object.assign(this.ways[0], { went: 6, at: 0, no: false, spent: pick === 1 ? 8 : 0 })
    }
    async story(pick) {
      this.fresh(); this.draw(); this.say((pick === 2 ? 'The thief' : 'The agent') + ' asks for $4, again and again.'); await this.wait(500)
      const [a] = this.ways, shake = (t) => [0.3, 0, 0.3, 0][Math.floor(t * 4)] ?? 0
      for (let i = 0; i < (pick ? 99 : 3) && a.went * PAY < MONEY; i++) {
        const open = this.ways.map((way) => (way === a && pick === 2) || way.spent + PAY <= LIMIT)
        this.ways.forEach((way, k) => { way.over = k === 0 && pick === 2 ? 1 : 0; if (open[k]) way.no = way.counted = false })
        await this.move(i < 3 ? 520 : 340, (t) => this.ways.forEach((way, k) => {
          if (open[k]) { way.at = t * 2; if (t >= 0.5 && !way.counted && !way.over) { way.counted = true; way.spent += PAY } }
          else if (way.no) way.push = shake(t)
          else { way.at = Math.min(1, t * 2); way.push = shake(t * 2 - 1); way.no = t === 1 }
        }))
        this.ways.forEach((way, k) => { way.push = 0; if (open[k]) { way.went++; way.at = 0 } })
        if (pick === 1 && !open[0]) {
          const pause = i < 3 ? 400 : 200 // the second time is shorter
          this.say('Both programs restart.'); await this.wait(pause)
          for (const way of this.ways) way.off = true
          a.spent = 0; this.draw(); await this.wait(pause)
          for (const way of this.ways) way.off = false
          a.no = false; a.at = 0; this.draw(); await this.wait(pause / 2)
        }
      }
      await this.wait(300)
    }
    paint(s, W, small) {
      const left = 13.2, right = 26.8, u = Math.min(16.4, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = (small ? 32 : 46) + 7.6 * u
      s.view(W, Math.round(top + 21.8 * u), u, ox, top); s.clear()
      const boxes = [], tags = [], plates = [], lime = (x, y, z = 0) => thing.coins(x, y, z, PAY, 'lime', { w })
      this.ways.forEach((way, k) => {
        const [X, Y] = k ? NEXT : [0, 0]
        // What the limit stands on: the computer of the agent, or the chain. There, the money stands on the same plate.
        plates.push({ x: X - 1.6, y: Y - 13.4, z: -1, w: 8, d: 8.8, h: 1, c: 'ash' })
        if (k) plates.push({ x: X - 1.6, y: Y - 3.6, z: -1, w: 10.6, d: 14.8, h: 1, c: 'ink' })
        else plates.push({ x: X - 7, y: Y - 3.6, z: -1, w: 13.4, d: 5.4, h: 1, seams: true }, { x: X - 1.6, y: Y + 2.4, z: -1, w: 8, d: 8.8, h: 1, c: 'fog', seams: true })
        boxes.push(...thing.agent(X - 5.6, Y - 1.6, 'lime', way.off))
        if (this.thief) boxes.push(...thing.agent(X - 5.6, Y + 4.6, 'ash'))
        boxes.push(...thing.gate({ x: X + MID, y: Y + GATE, w, limit: LIMIT, spent: way.spent ? [['lime', way.spent]] : [], text: '$' + LIMIT }))
        for (let i = way.went + (way.at ? 1 : 0); i < MONEY / PAY; i++) boxes.push(lime(X + here(i)[0], Y + here(i)[1]))
        for (let i = 0; i < way.went; i++) boxes.push(lime(X + there(i)[0], Y + there(i)[1]))
        if (way.at) {
          const mix = (p, q, t) => p.map((n, i) => n + (q[i] - n) * t), t = way.at, [x, y] = t <= 1 ? mix(here(way.went), [MID, STOP], t) : mix([MID, STOP], there(way.went), t - 1)
          boxes.push(lime(X + x, Y + y + (way.push ?? 0), way.over * Math.sin((Math.PI * t) / 2) * 9))
        }
        if (way.no) boxes.push(thing.level({ x: X + MID, y: Y + GATE, w, limit: LIMIT, left: LIMIT - way.spent, ask: PAY, c: 'lime', only: true }))
        tags.push([...s.at(X + MID - 1.35, Y + GATE, LIMIT * COIN + 1.3), '<b>' + (small ? ['Program', 'Contract'] : ['In the program', 'In the contract'])[k] + '</b>', 'from'])
        if (way.went) tags.push([s.at(X, Y - 12.4)[0] - (small ? 12 : 0), s.at(X, Y - 12.4, PAY * COIN)[1], '<b>$' + way.went * PAY + '</b> lost', 'sum from'])
        if (this.thief) tags.push([s.at(X - 3.8, Y + 5.2)[0], s.at(X - 5.9, Y + 4.9, 3.5)[1], '<b>Thief</b>'])
      })
      for (const p of plates) { s.shadows([p], -1); s.box(p) }
      this.logo(s, NEXT[0] + 6.5, NEXT[1] + 10.6, 0, 1.8)
      s.shadows(boxes); s.boxes(boxes)
      this.label(tags)
    }
  })
})()
