/* Part 3: gas for each payment, if agents with the same key pay together. One layer is 10,000 gas. Only measured numbers. */
(() => {
  const { Figure, PAINT, WORDS } = Leash
  const MEASURED = [[1, 159030, 159030], [2, 84766, 169532], [10, 31395, 313952], [50, 20735, 1036792]], WALLET = 82828
  const P = 2.5, LAYER = 0.8, high = (gas) => (gas / 10000) * LAYER, say = (n) => n.toLocaleString('en-US')
  // 50 places in five rows. The first ones are in the middle of the front row.
  const PLACES = []; for (let row = 4; row >= 0; row--) for (const k of [4, 5, 3, 6, 2, 7, 1, 8, 0, 9]) PLACES.push([k * P, row * P])
  const tower = (x, y, w, h, c) => ({ x, y, z: 0, w, d: w, h, c, mark: (s) => { for (let k = LAYER; k < h - 0.05; k += LAYER) s.line([[x, y + w, k], [x + w, y + w, k], [x + w, y, k]], PAINT[c][3]) } })
  customElements.define('l-part-3', class extends Figure {
    static asks = [['How many agents share one signature?', ['1', '2', '10', '50']]]
    words(pick) {
      const [n, each, all] = MEASURED[pick], share = Math.round((each / WALLET) * 100)
      return [
        ['One agent pays ' + say(each) + ' gas.', 'This is almost twice as much as with an ordinary wallet.'],
        ['Two agents pay ' + say(each) + ' gas each.', 'This is about as much as with an ordinary wallet.'],
        [n + ' agents pay ' + say(each) + ' gas each.', 'This is ' + share + '% of what an ordinary wallet costs. The whole transaction costs ' + say(all) + ' gas.'],
      ][Math.min(pick, 2)]
    }
    result(pick) { const [n, each] = MEASURED[pick]; this.now = PLACES.map((_, i) => (i < n ? high(each) : 0)) }
    async story(pick) {
      const from = this.now, [n, each] = MEASURED[pick]; this.say(...this.words(pick))
      await this.move(700, (t) => { const e = 1 - (1 - t) ** 3; this.now = from.map((h, i) => h + ((i < n ? high(each) : 0) - h) * e) })
    }
    paint(s, W, small) {
      const left = 17.4, right = 28.2, u = Math.min(15.6, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = (small ? 40 : 44) + 10.2 * u, [n, each] = MEASURED[this.picks[0]]
      s.view(W, Math.round(top + 22 * u), u, ox, top); s.clear()
      const boxes = [], [wx, wy] = [-8, -2.4]
      for (const p of [{ x: wx - 1.1, y: wy - 1.1, z: -0.8, w: 4.4, d: 4.4, h: 0.8 }, { x: -1, y: -1, z: -0.8, w: 27, d: 14.4, h: 0.8 }]) { s.shadows([p], -0.8); s.box(p) }
      boxes.push(tower(wx, wy, 2.2, high(WALLET), 'ink'))
      PLACES.forEach(([x, y], i) => { if (this.now[i] > 0.01) boxes.push(tower(x + 0.3, y + 0.3, 1.9, this.now[i], 'blue')); else s.fill([[x + 0.8, y + 0.8, 0], [x + 1.7, y + 0.8, 0], [x + 1.7, y + 1.7, 0], [x + 0.8, y + 1.7, 0]], '#d9dde4', null) })
      s.text('front', -1, 16.3, -0.8, say(each) + (n > 1 ? ' gas for each agent' : ' gas for one agent'), 2.1, { color: '#000', align: 'left', font: WORDS })
      s.shadows(boxes); s.boxes(boxes)
      this.label([[s.at(wx + 1.1, wy + 1.1)[0], s.at(wx, wy, high(WALLET))[1], '<b>' + say(WALLET) + ' gas</b><span>ordinary wallet</span>']])
    }
  })
})()
