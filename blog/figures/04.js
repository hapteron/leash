/* A stolen key: one limit is lost for each day until the stop. One square is one dollar. */
(() => {
  const { cell, colors, sleep } = Leash
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], LIMIT = 10
  customElements.define('l-part-4', class extends HTMLElement {
    connectedCallback() {
      this.day = 2; this.act = 'stop'; this.run = 0
      const name = 'part-4'
      this.innerHTML = `<div class="l-tile">
        <fieldset class="week"><legend class="l-heading">The key is stolen on Monday. When do you notice it?</legend><div class="days">${DAYS.map((d, i) => `<label><input type="radio" name="${name}-day" value="${i}"${i === this.day ? ' checked' : ''} aria-label="${d}"><svg viewBox="0 0 24 54" aria-hidden="true"></svg><span aria-hidden="true">${d.slice(0, 3)}</span></label>`).join('')}</div></fieldset>
        <fieldset class="act"><legend>What do you do on this day?</legend><div class="l-seg"><label><input type="radio" name="${name}-act" value="stop" checked><span>Stop the agent</span></label><label><input type="radio" name="${name}-act" value="key"><span>Give it a new key</span></label></div></fieldset>
        <div class="sum"><b class="l-rail"></b><div role="status"><p class="l-heading"></p><p class="l-quiet"></p></div></div></div>`
      this.addEventListener('change', (e) => { if (e.target.name === name + '-day') this.day = Number(e.target.value); else this.act = e.target.value; this.show() })
      this.show(false)
    }
    board(i, state, color) {
      let g = '<path d="M0 0h1.6v52.4h21.4v1.6h-23z"/>'
      for (let n = 0; n < LIMIT; n++) g += cell(state, 3.5 + (n % 2) * 10, 1 + (4 - Math.floor(n / 2)) * 10, color, '#fff')
      this.querySelectorAll('.days svg')[i].innerHTML = g
    }
    async show(slowly = true) {
      const mine = ++this.run, { day, act } = this, on = DAYS[day], lost = (act === 'stop' ? day + 1 : 7) * LIMIT
      const [number, title, text] = [this.querySelector('.sum .l-rail'), ...this.querySelectorAll('.sum p')]
      title.textContent = act === 'stop' ? `$${lost} is lost, and nothing after ${on}.` : `$${lost} is lost by Sunday.`
      text.textContent = act === 'stop'
        ? 'The stop also holds for every agent that the thief has added below this one.'
        : `The thief has added another agent below this one, the blue one. The new key does not change it, so it goes on.`
      DAYS.forEach((_, i) => this.board(i, i <= day ? 'spent' : 'stopped', colors.orange[0]))
      number.textContent = '$' + (day + 1) * LIMIT
      if (act === 'stop') return
      for (let i = day + 1; i < 7; i++) {
        if (slowly) await sleep(180)
        if (mine !== this.run) return
        this.board(i, 'spent', colors.blue[0]); number.textContent = '$' + (i + 1) * LIMIT
      }
    }
  })
})()
