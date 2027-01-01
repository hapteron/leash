/* Part 6: a hash chain as a stair, with real SHA-256. Going down one step is one hash, and nobody can go up. */
(() => {
  const { Figure, sign } = Leash, LINKS = 6, RISE = 1.1, DEEP = 3.1, WIDE = 6.8, CODE = '400 20px "Departure Mono"'
  const random = () => crypto.getRandomValues(new Uint8Array(32)), hash = async (x) => new Uint8Array(await crypto.subtle.digest('SHA-256', x))
  const short = (x) => [...x.slice(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('')
  /** From the last value down to the start value. */
  const chain = async () => { const list = [random()]; while (list.length <= LINKS) list.unshift(await hash(list[0])); return list.map(short) }
  customElements.define('l-part-6', class extends Figure {
    static asks = [['Which link does the agent send?', [1, 2, 3, 4, 5, 6, 'A value that it made up'], 2, 'last']]
    async connectedCallback() {
      if (this.scene || !globalThis.crypto?.subtle) return // without it, the text stays
      this.links = await chain(); this.wrong = await chain(); super.connectedCallback()
    }
    words(pick) {
      if (pick === LINKS) return ['Nothing is paid.', 'The seller hashes the value again and again, but never gets the start value.']
      const k = pick + 1
      return [k + (k > 1 ? ' units are' : ' unit is') + ' paid, without a transaction.', 'The seller hashed link ' + k + ' ' + ['once', 'twice', 'three times', 'four times', 'five times', 'six times'][pick] + ' and got the start value. ' + (k < LINKS ? 'It cannot compute link ' + (k + 1) + ', so it cannot take more.' : 'This is the last link of the chain.')]
    }
    /** seen: which steps the seller can compute, at: where it is, bad: with a value that does not fit. */
    result(pick) { this.bad = pick === LINKS; this.top = this.bad ? LINKS : pick + 1; this.seen = 0; this.at = null }
    async story(pick) {
      this.result(pick); this.seen = this.at = this.top; this.draw()
      this.say(this.bad ? 'The seller gets ' + this.wrong[LINKS] + '.' : 'The seller gets link ' + this.top + '.', 'It hashes the value until it comes to the start value.'); await this.wait(700)
      for (let k = this.top - 1; k >= 0; k--) { const from = k + 1; await this.move(260, (t) => { this.at = from - t }); this.seen = k; this.draw(); await this.wait(120) }
      await this.wait(500)
    }
    paint(s, W, small) {
      const left = 5, right = 29, u = Math.min(17, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = (small ? 34 : 38) + 17.6 * u
      s.view(W, Math.round(top + 5.6 * u + 44), u, ox, top); s.clear()
      const boxes = [], tags = [], step = (k) => -k * DEEP
      for (let k = LINKS; k >= 0; k--) {
        const known = k <= this.top && k >= this.seen, paid = known && !this.bad && k, y = step(k), z = k * RISE
        const text = k === 0 ? this.links[0] : known ? (this.bad ? this.wrong : this.links)[k] : ''
        boxes.push({ x: 0, y, z: 0, w: WIDE, d: DEEP, h: z + 0.6, c: k === 0 ? 'ink' : paid ? 'lime' : known ? 'ash' : 'white', mark: (q) => {
          if (text) q.text('front', 2.6, y + 2.2, z + 0.6, text, 1.9, { color: k ? '#000' : '#fff', font: CODE })
        } })
      }
      if (this.at !== null) { const k = this.at, y = step(k) + 0.8; boxes.push({ x: WIDE - 1.9, y, z: Math.ceil(k) * RISE + 0.6, w: 1.5, d: 1.5, h: 1.5, c: this.bad ? 'ash' : 'lime' }) }
      s.shadows(boxes, 0); s.boxes(boxes)
      tags.push([...s.at(0, step(LINKS), LINKS * RISE + 0.6), '<b>Secret of the agent</b>', small ? 'near' : ''], [s.at(WIDE, DEEP)[0], s.h, '<b>Start value</b><span>known from the vault</span>'])
      if (this.at === null) tags.push([Math.min(W - 88, s.at(WIDE, step(this.top) + DEEP / 2)[0] + 6), s.at(WIDE, step(this.top) + DEEP / 2, this.top * RISE + 0.6)[1] + 20, this.bad ? '<i>' + sign.no + 'refused</i>' : '<i>' + sign.yes + this.top + ' paid</i>', 'from'])
      this.label(tags)
    }
  })
})()
