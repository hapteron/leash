/* Part 4: a stolen key. One limit of $10 is lost for each day until the stop. One coin is one dollar. */
(() => {
  const { Figure, thing, COIN, WORDS } = Leash
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], LIMIT = 10, w = 2.6, HERE = 3, THERE = -8.6, lane = (i) => i * 3.4
  customElements.define('l-part-4', class extends Figure {
    static asks = [['The key is stolen on Monday. When do you notice it?', DAYS.map((d) => `<abbr title="${d}">${d.slice(0, 3)}</abbr>`), 2], ['What do you do then?', ['Stop the agent', 'Give it a new key']]]
    words(day, act) {
      const lost = (act ? 7 : day + 1) * LIMIT
      return act
        ? ['All $70 are lost' + (day === 6 ? '.' : ' by Sunday.'), day === 6 ? 'If the thief has added another agent, the new key does not change it, and it goes on next week.' : 'The thief has added another agent, the blue one. The new key does not change it, so it goes on.']
        : ['$' + lost + ' are lost' + (day === 6 ? '.' : ', and nothing after ' + DAYS[day] + '.'), 'The stop also holds for every agent that the thief has added below this one.']
    }
    /** Who has taken the money of each day: the stolen key, the agent that the thief has added, or nobody. */
    goal(day, act) { return DAYS.map((_, i) => (i <= day ? 'orange' : act ? 'blue' : null)) }
    result(day, act) { this.who = this.goal(day, act); this.at = this.who.map((c) => (c ? 1 : 0)) }
    /** Only the days that change move, one after the other. */
    async story(day, act) {
      const next = this.goal(day, act), from = this.at, to = next.map((c) => (c ? 1 : 0)), moving = DAYS.map((_, i) => i).filter((i) => from[i] !== to[i]), ms = 380 + 110 * Math.max(0, moving.length - 1)
      this.who = this.who.map((c, i) => next[i] ?? c); this.say(...this.words(day, act))
      await this.move(ms, (t) => { this.at = from.map((p, i) => { const k = moving.indexOf(i); return k < 0 ? p : p + (to[i] - p) * Math.min(1, Math.max(0, (t * ms - 110 * (to[i] ? k : moving.length - 1 - k)) / 380)) }) })
    }
    paint(s, W, small) {
      const left = 12.6, right = 36, u = Math.min(15.4, (W - 8) / (left + right)), ox = left * u + (W - (left + right) * u) / 2, top = (small ? 34 : 42) + 10.4 * u
      s.view(W, Math.round(top + (small ? 21.4 : 20) * u), u, ox, top); s.clear()
      const wide = lane(6) + w + 3.2, vault = { x: -1.6, y: 1.6, z: -1, w: wide, d: 9, h: 1, c: 'ink' }, thief = { x: -1.6, y: -10, z: -1, w: wide, d: 8, h: 1, c: 'ash' }, boxes = [], tags = []
      for (const p of [thief, vault]) { s.shadows([p], -1); s.box(p) }
      this.logo(s, 0, 7.2, 0, 2.2, 'front'); s.text('front', lane(6) + w + 0.9, -2.9, 0, 'Thief', 2.1, { color: '#000', align: 'right', font: WORDS })
      DAYS.forEach((d, i) => {
        // each day is a bundle with its name on the band
        const c = this.at[i] ? this.who[i] : 'white', x = lane(i), y = HERE + (THERE - HERE) * this.at[i], z = [2.1, 4.1]
        boxes.push(thing.coins(x, y, 0, LIMIT, c, { w, mark: (q) => {
          q.fill([[x, y + w, z[0]], [x + w, y + w, z[0]], [x + w, y + w, z[1]], [x, y + w, z[1]]], '#000'); q.fill([[x + w, y + w, z[0]], [x + w, y, z[0]], [x + w, y, z[1]], [x + w, y + w, z[1]]], '#000')
          q.text('left', x + w / 2, y + w, 2.66, small ? d[0] : d.slice(0, 3), small ? 1.7 : 1.15, { font: WORDS })
        } }))
      })
      s.shadows(boxes); s.boxes(boxes)
      const sum = (p) => this.at.filter((q) => q === p).length * LIMIT
      if (sum(1)) tags.push([...s.at(0, THERE, LIMIT * COIN), '<b>$' + sum(1) + '</b> lost', 'sum from'])
      if (sum(0)) tags.push([ox + 19.4 * u, s.h, '<b>$' + sum(0) + '</b> ' + (small ? 'left' : 'still there'), 'sum from'])
      this.label(tags)
    }
  })
})()
