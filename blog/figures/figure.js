/* The frame of every figure: a question, a few answers to choose from, a picture that shows what happens, and the result in words.
   A figure has static asks, a list of [question, answers, first one, class], and the methods result (the state at the end), story (the way to it), words and paint. */
(() => {
  const { Picture, calm } = Leash
  Leash.Figure = class extends Picture {
    connectedCallback() {
      if (this.scene) return
      const { asks } = this.constructor, name = this.localName
      this.picks = asks.map((a) => a[2] ?? 0)
      const field = ([ask, answers, first = 0, kind = ''], k) => `<fieldset><legend${k ? '' : ' class="l-heading"'}>${ask}</legend><div class="l-seg ${kind}">${answers.map((a, i) => `<label><input type="radio" name="${name}-${k}" value="${i}"${i === first ? ' checked' : ''}><span>${a}</span></label>`).join('')}</div></fieldset>`
      this.innerHTML = `<div class="l-tile figure"><div class="asks">${asks.map(field).join('')}</div><div class="scene"></div><div class="result" role="status"><p class="l-heading"></p><p></p></div></div>`
      this.addEventListener('change', (e) => { const k = e.target.name?.split(name + '-')[1]; if (k) { this.picks[k] = Number(e.target.value); this.choose() } })
      const place = this.querySelector('.scene'); this.begin(place, () => place.clientWidth)
      this.show()
    }
    /** Without motion, the picture goes to its end at once. */
    choose() { if (calm.matches) return this.show(); return this.play(async () => { await this.story(...this.picks); this.show() }) }
    show() { this.result(...this.picks); this.say(...this.words(...this.picks)); this.draw() }
    say(title, text = '') { const [a, b] = this.querySelectorAll('.result p'); if (a.textContent !== title) a.textContent = title; if (b.textContent !== text) b.textContent = text }
    draw() { const W = this.place.clientWidth; if (W) this.paint(this.scene, W, W < 560) }
  }
})()
