// The first screen is a picture. After the page has loaded, hero.js draws the same picture and lets it move, if the device can do it.
(() => {
  const hero = document.getElementById('hero'), canvas = document.getElementById('field'), button = document.getElementById('motion')
  const pause = button.innerHTML, play = '<svg class="l-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1L4 1L4 2L6 2L6 3L8 3L8 4L10 4L10 5L11 5L11 7L10 7L10 8L8 8L8 9L6 9L6 10L4 10L4 11L2 11Z"/></svg>'
  let field = null, on = false
  const show = () => { button.hidden = false; button.innerHTML = on ? pause : play; button.setAttribute('aria-label', on ? 'Pause the animation' : 'Play the animation') }
  const still = () => { field?.end(); field = null; hero.classList.remove('live'); button.hidden = true } // the picture stays
  const start = async () => {
    try {
      if (!window.LeashField) await new Promise((done, fail) => { const s = document.createElement('script'); s.src = 'hero.js'; s.onload = done; s.onerror = fail; document.head.append(s) })
      field = LeashField.start(canvas, { area: hero }); if (!field) return still()
      field.onslow = still; hero.classList.add('live'); on = true; field.play(); show()
    } catch { still() }
  }
  button.addEventListener('click', () => { if (!field) return start(); on = !on; on ? field.play() : field.pause(); show() })
  // Who asked for less motion or less data gets a button instead.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return show()
  const soon = () => (window.requestIdleCallback ?? setTimeout)(start, { timeout: 1500 })
  document.readyState === 'complete' ? soon() : addEventListener('load', soon)
})()
