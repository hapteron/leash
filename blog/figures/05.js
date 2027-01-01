/* Part 5: the same x402 payment comes twice. The second transaction succeeds too, but no money moves. One coin is 10 cents. */
(() => {
  const { Figure, thing, COIN, WORDS, sign } = Leash
  const PRICE = 5, lane = (k) => k * 6.4, FRONT = 4.6, SHOP = -6.2
  const report = (x, y) => ({ x, y, z: 0, w: 3, d: 3.6, h: 0.6, c: 'white', mark: (s) => s.on('front', x, y, 0.6, (g) => { g.fillStyle = '#000'; for (const [a, b, l] of [[0.5, 0.5, 1.2], [0.5, 1.3, 2], [0.5, 1.9, 2], [0.5, 2.5, 1.4]]) g.fillRect(a, b, l, 0.3) }) })
  /** A transaction in which nothing moves: only the edges of the coins. */
  const empty = (x, y) => ({ x, y, z: 0, w: 3, d: 3, h: PRICE * COIN, still: true, draw: (s) => {
    const X = x + 3, Y = y + 3, Z = PRICE * COIN; s.g.setLineDash([4, 4])
    for (const p of [[[x, y, 0], [X, y, 0], [X, Y, 0], [x, Y, 0], [x, y, 0]], [[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z], [x, y, Z]], ...[[x, y], [X, y], [X, Y], [x, Y]].map(([a, b]) => [[a, b, 0], [a, b, Z]])]) s.line(p, '#5a616c', 1.5)
    s.g.setLineDash([])
  } })
  customElements.define('l-part-5', class extends Figure {
    static asks = [['When does the shop deliver?', ['When the transaction succeeds', 'When it has found the event'], 0, 'tall']]
    words(pick) {
      return pick
        ? ['One payment, one report.', 'The second transaction has no event AuthorizationUsed. So the shop knows that no money has come.']
        : ['The shop delivers two reports for $0.50.', 'The same payment came twice. The second transaction succeeded too, but it moved no money.']
    }
    fresh() { this.ways = [0, 1].map(() => ({ money: null, report: null, says: '' })) }
    result(pick) { this.ways = [{ money: 1, report: 1 }, { money: 1, report: pick ? null : 1, no: !!pick }] }
    async story(pick) {
      this.fresh(); this.draw(); await this.wait(250)
      for (const [k, way] of this.ways.entries()) {
        this.say(k ? 'The same payment comes again.' : 'The agent pays $0.50.', k ? 'The transaction succeeds, but no money moves.' : 'The money moves, and the token writes an event.')
        await this.move(700, (t) => { way.money = t }); await this.wait(k ? 900 : 500)
        if (k && pick) { way.no = true; this.draw() } else { this.say('The shop delivers the report.'); await this.move(600, (t) => { way.report = t }) }
        await this.wait(500)
      }
    }
    paint(s, W, small) {
      const left = 14.2, right = 28.8, u = Math.min(16.4, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = 8 + 12.4 * u
      s.view(W, Math.round(top + 16.6 * u), u, ox, top); s.clear()
      const base = { x: -2, y: -12.4, z: -2, w: 18, d: 24.4, h: 1.1, c: 'ink' }, floor = { x: -1, y: -11.6, z: -0.9, w: 11.6, d: 22.8, h: 0.9 }, boxes = [], tags = []
      s.shadows([base], -2); s.box(base); this.logo(s, 12, 9.6, -0.9, 2.8); s.box(floor)
      s.text('front', -0.2, 10.6, 0, 'Agent', 1.9, { color: '#000', align: 'left', font: WORDS })
      for (const k of [0, 1]) s.text('floor', lane(k) + 2, 4.3, 0, k ? 'second time' : 'first time', 1.15, { color: '#5a616c', align: 'left', font: WORDS })
      // one shop with two windows, one for each time
      boxes.push({ x: -0.6, y: -11, z: 0, w: 10.8, d: 3.4, h: 5, c: 'white', seams: true, mark: (q) => { for (const k of [0, 1]) q.on('left', lane(k), -7.6, 0, (g) => { g.fillStyle = '#000'; g.fillRect(0, -3.6, 3, 3.6) }) } },
        { x: -1, y: -11.4, z: 5, w: 11.6, d: 4.2, h: 1.1, c: 'ink' }, ...Array.from({ length: 11 }, (_, i) => ({ x: -0.7 + i, y: -7.6, z: 3.9, w: 1, d: 1.3, h: 1.1, c: i % 2 ? 'white' : 'ink' })))
      this.ways.forEach((way, k) => {
        const x = lane(k)
        if (way.money !== null) { const y = FRONT + (SHOP - FRONT) * way.money; boxes.push(k ? empty(x, y) : thing.coins(x, y, 0, PRICE, 'orange')) }
        if (way.report !== null) boxes.push(report(x, SHOP + (FRONT + 0.6 - SHOP) * way.report))
        if (way.money === 1) tags.push([...s.at(x, SHOP, PRICE * COIN), k ? '<i>' + sign.no + 'no money</i>' : '<i class="ok">' + sign.yes + '$0.50</i>'])
        if (way.no) tags.push([...s.at(x, FRONT + 0.6, 0), '<i>' + sign.no + 'no report</i>'])
      })
      s.shadows(boxes); s.boxes(boxes)
      this.dataset.agent = 'orange'; this.label(tags)
    }
  })
})()
