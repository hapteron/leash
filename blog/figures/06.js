/* A hash chain of eight links with real SHA-256. The agent sends links, and the seller hashes them back to a value that it knows. */
(() => {
  const LINKS = 8, { cell, colors, sleep } = window.Leash, [lime, tint] = colors.lime
  const random = () => crypto.getRandomValues(new Uint8Array(32))
  const hash = async (x) => new Uint8Array(await crypto.subtle.digest('SHA-256', x))
  const short = (x) => [...x.slice(0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('')
  const units = (n) => (n === 1 ? '1 unit' : `${n} units`), times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${['three', 'four', 'five', 'six', 'seven', 'eight'][n - 3]} times`)
  const square = (state, color, free) => `<svg viewBox="0 0 9 9" aria-hidden="true">${cell(state, 0, 0, color, free)}</svg>`

  customElements.define('l-part-6', class extends HTMLElement {
    async connectedCallback() {
      if (this.links || !globalThis.crypto?.subtle) return // without it, the text stays
      await this.fresh()
      this.innerHTML = `
        <p class="side"><b>The agent has all links.</b> Choose one to send it to the seller.</p>
        <div class="chain agent"><div></div>${Array.from({ length: LINKS }, (_, i) => `<button type="button" data-link="${i + 1}"></button>`).join('')}</div>
        <p class="way">Each value is the hash of the value on its right. The black one is the start value.</p>
        <p class="side"><b>The seller has</b> <span></span></p>
        <div class="chain seller">${'<div></div>'.repeat(LINKS + 1)}</div>
        <div class="result" role="status"><p class="l-heading"></p><p class="l-quiet"></p></div>
        <p class="controls"><button class="l-btn" type="button" data-do="collect">Collect</button><button class="l-btn quiet" type="button" data-do="forge">Send a wrong value</button><button class="l-btn quiet" type="button" data-do="again">Start again</button></p>`
      this.addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b || this.busy) return
        this.busy = true
        try { await (b.dataset.link ? this.send(Number(b.dataset.link)) : this[b.dataset.do]()) } finally { this.busy = false }
      })
      this.say('Nothing is paid yet.', 'The seller knows the start value from the vault, and money for 8 units is reserved.')
      this.draw()
    }
    async fresh() {
      const links = [random()] // the last link is the secret, and every other one is computed from it
      while (links.length <= LINKS) links.unshift(await hash(links[0]))
      this.links = links; this.paid = 0
    }
    say(title, text) { const p = this.querySelectorAll('.result p'); p[0].textContent = title; p[1].textContent = text }
    /** seen: what the seller works with at the moment, as [state, value] for each place. */
    draw(seen = {}) {
      const [top, bottom] = this.querySelectorAll('.chain')
      ;[...top.children].forEach((e, k) => {
        e.innerHTML = square(k > this.paid ? 'free' : 'spent', k ? lime : '#000', tint) + `<span>${short(this.links[k])}</span>`
        if (k) e.setAttribute('aria-label', `Send link ${k}, worth ${units(k)}. Its value begins with ${short(this.links[k])}`)
      })
      ;[...bottom.children].forEach((e, k) => {
        const [state, value] = seen[k] ?? [k <= this.paid ? 'spent' : 'free', k <= this.paid ? this.links[k] : undefined]
        e.innerHTML = square(state, k ? lime : '#000', '#fff') + `<span>${value ? short(value) : ''}</span>`
      })
      this.querySelectorAll('.side span')[0].textContent = this.paid ? `the start value and link ${this.paid}. From link ${this.paid}, it can compute all links before it.` : 'only the start value.'
    }
    async send(k) {
      const known = this.paid
      if (k <= known) return this.say(`Link ${k} pays for ${units(k)}, and ${units(known)} ${known === 1 ? 'is' : 'are'} paid already.`, 'The seller ignores it.')
      const seen = { [k]: ['spent', this.links[k]] }
      let x = this.links[k]
      this.say(`Link ${k} arrives.`, 'The seller hashes it until it gets a value that it knows.')
      this.draw(seen); await sleep(450)
      for (let i = k - 1; i >= known; i--) { x = await hash(x); if (i > known) seen[i] = ['asked', x]; this.draw(seen); await sleep(320) }
      if (short(x) !== short(this.links[known])) return
      this.paid = k; this.draw()
      this.say(`${units(k)} ${k === 1 ? 'is' : 'are'} paid.`, `The seller hashed link ${k} ${times(k - known)} and got ${short(x)}, ${known ? `which is link ${known}` : 'the start value'}. ${k - known > 1 ? `One message has paid for ${k - known} units.` : ''}`)
    }
    async forge() {
      const known = this.paid; if (known === LINKS) return this.say('All 8 units are paid.', 'For more, the agent has to reserve money for another stream.')
      const wrong = random(), x = await hash(wrong)
      this.draw({ [known + 1]: ['refused', wrong] })
      this.say('The seller refuses this value.', `Hashed once, ${short(wrong)} gives ${short(x)}, and not ${short(this.links[known])}. Nobody can find a value that fits, except the agent, which has the secret.`)
      await sleep(1800); this.draw()
    }
    async collect() {
      const n = this.paid
      if (!n) return this.say('There is nothing to collect yet.', 'The seller has no link.')
      this.say(`The vault pays for ${units(n)}.`, `The seller sends link ${n} to the contract, which hashes it ${times(n)} and gets the start value. ${n < LINKS ? `The money for the other ${LINKS - n} stays reserved.` : 'No money is left in the stream.'}`)
    }
    async again() { await this.fresh(); this.draw(); this.say('Nothing is paid yet.', 'This is another chain, made from another secret.') }
  })
})()
