/* One x402 payment, step by step, and the same payment a second time. One square is 10 cents. */
(() => {
  const { cell, colors, sleep } = Leash
  const box = (x, y, w, h, c = '#000') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`
  const PRICE = 5, BUDGET = 20, blue = colors.blue[0]
  // money: free, reserved or moved. sent: the shop has the payment. reports: how many were delivered
  const STEPS = {
    ask: { money: 'free', title: 'The shop answers with the status 402.', text: 'The report costs $0.50. The agent may spend $2 a day.', next: [['Reserve the money', 'reserve']] },
    reserve: { money: 'reserved', title: 'The vault reserves $0.50 for this shop.', text: 'It has checked all limits. Until the reservation expires, only the shop can give the money back.', next: [['Send the payment to the shop', 'send']] },
    send: { money: 'reserved', sent: 1, title: 'The shop has the payment, but no money yet.', text: 'The payment is a secret that the vault will confirm, in the header of the second request.', next: [['Collect the money', 'collect']] },
    collect: { money: 'moved', sent: 1, title: 'The token asks the vault, and $0.50 moves.', text: 'The token writes the event AuthorizationUsed. The shop can see it in the transaction.', next: [['Deliver the report', 'deliver']] },
    deliver: { money: 'moved', sent: 1, reports: 1, title: 'One payment, one report.', text: 'Now the buyer sends the same payment to the shop again.', next: [['Collect the same payment again', 'again']] },
    again: { money: 'moved', sent: 2, reports: 1, title: 'The transaction succeeds, but no money moves.', text: 'This token does not fail the second time. The event AuthorizationUsed is missing. What does the shop do?', next: [['Deliver, because it succeeded', 'wrong'], ['Look for the event first', 'right']] },
    wrong: { money: 'moved', sent: 2, reports: 2, title: 'The shop has delivered two reports for $0.50.', text: 'It would do so every time the same payment comes again.', next: [['Go back', 'again'], ['Start again', 'ask']] },
    right: { money: 'moved', sent: 2, reports: 1, refused: 1, title: 'There is no event, so the shop delivers nothing.', text: 'One payment, one report.', next: [['Start again', 'ask']] },
  }
  customElements.define('l-part-5', class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `<div class="l-tile"><div class="places">
          <div><p><b>Vault</b><span class="vault-says"></span></p><svg class="vault" viewBox="0 0 103 26" aria-hidden="true"></svg></div>
          <div><p><b>Shop</b><span class="shop-says"></span></p><svg class="shop" viewBox="0 0 103 45" aria-hidden="true"></svg></div></div>
        <div class="said" role="status"><p class="l-heading"></p><p class="l-quiet"></p></div><div class="controls"></div></div>`
      this.addEventListener('click', async (e) => {
        const to = e.target.closest('[data-to]')?.dataset.to; if (!to || this.busy) return
        this.busy = true
        if (to === 'collect') for (let i = 1; i < PRICE; i++) { this.draw('send', i); await sleep(110) }
        this.busy = false; this.draw(to); this.querySelector('.controls button').focus({ preventScroll: true })
      })
      this.draw('ask')
    }
    draw(name, moving = 0) {
      const s = STEPS[name], moved = s.money === 'moved' ? PRICE : moving
      let vault = '<path d="M0 0h1.4v24.2h101.6v1.4h-103z"/>', shop = box(0, 0, 103, 4)
      for (let i = 0; i < BUDGET; i++) vault += cell(i < moved ? 'spent' : i < PRICE && s.money !== 'free' ? 'asked' : 'free', 3.5 + Math.floor(i / 2) * 10, 2 + (i % 2) * 10, blue, '#fff')
      for (let i = 0; i < 10; i++) shop += box(i * 10.3, 4, 10.3, i % 2 ? 5 : 6, i % 2 ? '#fff' : '#000')
      for (let i = 0; i < moved; i++) shop += cell('spent', 3.5 + i * 10, 16, blue)
      for (let i = 0; i < (s.reports ?? 0) + (s.refused ?? 0); i++) {
        const x = 3.5 + i * 13
        shop += i < s.reports ? box(x, 31, 9, 12) + box(x + 2, 33, 5, 1, '#fff') + box(x + 2, 35, 5, 1, '#fff') + box(x + 2, 37, 5, 1, '#fff') + box(x + 2, 39, 3, 1, '#fff') : cell('refused', x, 32.5)
      }
      this.querySelector('.vault').innerHTML = vault; this.querySelector('.shop').innerHTML = shop
      this.querySelector('.vault-says').textContent = moved === PRICE ? '$0.50 of $2 spent' : s.money === 'free' ? '$2 left today' : '$0.50 reserved, $1.50 left'
      const n = s.reports ?? 0
      this.querySelector('.shop-says').textContent = `${moved === PRICE ? '$0.50 received' : s.sent ? 'has the payment' : 'waits for a payment'}${n ? `, ${n} report${n > 1 ? 's' : ''} delivered` : ''}`
      if (moving) return
      const [title, text] = this.querySelectorAll('.said p'); title.textContent = s.title; text.textContent = s.text
      this.querySelector('.controls').innerHTML = s.next.map(([label, to]) => `<button class="l-btn${to === 'ask' || label === 'Go back' ? ' quiet' : ''}" type="button" data-to="${to}">${label}</button>`).join('')
    }
  })
})()
