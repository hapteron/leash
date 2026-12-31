/* Part 3: gas for each payment, if agents with the same key pay together. One square is 1,000 gas. Only measured numbers. */
(() => {
  const { colors, sleep, calm } = window.Leash
  const [blue] = colors.blue, MEASURED = [[1, 159030, 159030], [2, 84766, 169532], [10, 31395, 313952], [50, 20735, 1036792]], WALLET = 82828, PER = 5, ROWS = 32
  const say = (n) => n.toLocaleString('en-US')
  customElements.define('l-part-3', class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `<div class="l-tile">
        <fieldset><legend>How many agents share one key and one signature?</legend><div class="l-seg">${MEASURED.map(([n], i) => `<label><input type="radio" name="l-part-3" value="${i}"${i ? '' : ' checked'}><span>${n}</span></label>`).join('')}</div></fieldset>
        <div class="view"><div class="column"><svg aria-hidden="true"></svg><b class="l-rail">${say(WALLET)}</b><p>Ordinary wallet, which signs each payment alone</p></div>
        <div class="column pq"><svg aria-hidden="true"></svg><b class="l-rail"></b><p></p></div>
        <div class="crowd"><svg aria-hidden="true"></svg><p></p></div></div>
        <div class="said" role="status"><p class="l-heading"></p><p class="l-quiet"></p></div></div>`
      this.now = 159; this.pick = 0
      this.addEventListener('change', (e) => { this.pick = Number(e.target.value); this.show() })
      new ResizeObserver(() => { const w = this.querySelector('.view').clientWidth; if (w && w !== this.width) { this.width = w; requestAnimationFrame(() => this.draw()) } }).observe(this)
      this.text(); this.draw()
    }
    text() {
      const [n, each, all] = MEASURED[this.pick], [title, text] = this.querySelectorAll('.said p')
      const share = Math.round((each / WALLET) * 100)
      title.textContent = n === 1 ? `One agent pays ${say(each)} gas.` : `${n} agents pay ${say(each)} gas each.`
      text.textContent = `${n === 1 ? 'The whole signature belongs to this payment.' : `The whole transaction with ${n} payments costs ${say(all)} gas.`} One payment costs ${share}% of a payment with an ordinary wallet.`
      this.querySelector('.pq b').textContent = say(each)
      this.querySelector('.pq p').textContent = n === 1 ? 'Post-quantum key, 1 agent' : `Post-quantum key, ${n} agents together`
      this.querySelector('.crowd p').textContent = n === 1 ? '1 agent with its own limit, 1 signature' : `${n} agents, each with its own limit, 1 signature`
    }
    async show() {
      const mine = (this.run = (this.run ?? 0) + 1), goal = Math.round(MEASURED[this.pick][1] / 1000)
      this.text()
      while (this.now !== goal) {
        const step = calm.matches ? Infinity : PER, d = goal - this.now
        this.now += Math.sign(d) * Math.min(Math.abs(d), step); this.draw(); await sleep(22)
        if (mine !== this.run) return
      }
      this.draw()
    }
    draw() {
      const q = this.width && this.width < 480 ? 8 : 10, s = q - 1, H = ROWS * q
      const column = (n, color) => { let d = ''; for (let i = 0; i < n; i++) d += `M${(i % PER) * q} ${H - (Math.floor(i / PER) + 1) * q}h${s}v${s}h-${s}z`; return `<path d="${d}" fill="${color}"/>` }
      const put = (svg, w, h, html) => { svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = html }
      const [a, b, c] = this.querySelectorAll('.view svg')
      put(a, PER * q, H, column(Math.round(WALLET / 1000), '#000')); put(b, PER * q, H, column(this.now, blue))
      // each agent is a small L, its limit, with its payment in it
      const n = MEASURED[this.pick][0], small = this.width && this.width < 480, across = small ? 17 : 10, u = small ? 2 : 3
      let out = ''
      for (let i = 0; i < 50; i++) {
        const x = (i % across) * 8 * u, y = Math.floor(i / across) * 8 * u, on = i < n
        out += `<path d="M${x} ${y}h${u}v${5 * u}h${5 * u}v${u}h-${6 * u}z" fill="${on ? '#000' : '#cdd3db'}"/>` + (on ? `<rect x="${x + 2 * u}" y="${y + u}" width="${3 * u}" height="${3 * u}" fill="${blue}"/>` : '')
      }
      // on wide screens the agents stand on the same line as the columns
      const tall = Math.ceil(50 / across) * 8 * u - 2 * u
      put(c, across * 8 * u - 2 * u, small ? tall : H, `<g transform="translate(0 ${small ? 0 : H - tall})">${out}</g>`)
    }
  })
})()
