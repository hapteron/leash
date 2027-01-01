// The first screen is a picture. After the page has loaded, hero.js draws the payments of this picture and lets them move, if the device can do it. Then the camera also follows the scrolling of the page.
(() => {
  const opening = document.getElementById('hero'), eye = opening.querySelector('.eye'), mark = document.getElementById('mark'), sign = mark.querySelector('.sign'), stage = mark.querySelector('.stage'), words = mark.querySelector('.about')
  const canvas = document.getElementById('field'), button = document.getElementById('motion'), first = eye.querySelector('picture')
  const pause = button.innerHTML, play = '<svg class="l-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1L4 1L4 2L6 2L6 3L8 3L8 4L10 4L10 5L11 5L11 7L10 7L10 8L8 8L8 9L6 9L6 10L4 10L4 11L2 11Z"/></svg>'
  let field = null, clear = null, above = null, on = false, film = false
  const show = () => { button.hidden = false; button.innerHTML = on ? pause : play; button.setAttribute('aria-label', on ? 'Pause the animation' : 'Play the animation') }
  const still = () => { field?.end(); field = null; film = false; opening.classList.remove('live', 'film'); clear?.remove(); button.hidden = true } // the picture with its payments stays
  const tall = matchMedia('(max-width: 1000px)'), still_ = matchMedia('(prefers-reduced-motion: reduce)')
  /** How far the camera has gone, and where the logo has to stand. It goes while the words of the first screen leave the window. On a small screen these words first cover the picture, and the logo comes from below together with the page. */
  const way = () => {
    const now = -opening.getBoundingClientRect().top, top = mark.getBoundingClientRect().top + now, h = innerHeight, from = tall.matches ? 0.16 * h : Math.max(0.03 * h, top - h), a = sign.getBoundingClientRect(), b = (tall.matches ? eye : stage).getBoundingClientRect()
    return { far: film ? (now - from) / (top - from) : 0, gone: (now - from) / h, x: a.left, y: a.top - b.top, size: a.width, below: tall.matches, top: words.getBoundingClientRect().top - eye.getBoundingClientRect().top }
  }
  // The camera begins only when nobody can see a jump: at the top of the page, or when the first screen has gone.
  const begin = () => { if (film || !field || still_.matches || !CSS.supports('animation-timeline: scroll()')) return; const top = opening.getBoundingClientRect(); if (top.top < -0.02 * innerHeight && top.bottom > 0) return; film = true; opening.classList.add('film'); removeEventListener('scroll', begin) }
  const load = (name) => new Promise((done, fail) => { const p = document.createElement('picture'), i = new Image(); p.innerHTML = '<source type="image/avif" srcset="' + name + '.avif">'; i.onload = () => done(i); i.onerror = fail; p.append(i); i.src = name + '.webp' })
  const start = async () => {
    try {
      if (!canvas.getContext('webgl2', { antialias: true, failIfMajorPerformanceCaveat: true })) return still()
      const copy = document.createElement('template'); copy.innerHTML = first.outerHTML.replaceAll('hero-', 'hero-clear-'); clear = copy.content.firstChild; clear.className = 'clear' // the same picture without payments
      const img = clear.querySelector('img'); img.alt = ''; img.removeAttribute('fetchpriority'); first.after(clear)
      if (!window.LeashField) await new Promise((done, fail) => { const s = document.createElement('script'); s.src = 'hero.js'; s.onload = done; s.onerror = fail; document.head.append(s) })
      above ??= await load('picture/above').catch(() => null)
      await img.decode(); field = LeashField.start(canvas, img, { area: opening, above, way: above && way }); if (!field) return still()
      img.addEventListener('load', () => field?.show(img)) // another width can have another picture
      field.onslow = still; opening.classList.add('live'); on = true; field.play(); show()
      if (above) { addEventListener('scroll', begin, { passive: true }); begin() }
    } catch { still() }
  }
  button.addEventListener('click', () => { if (!field) return start(); on = !on; on ? field.play() : field.pause(); show() })
  // Who asked for less motion or less data gets a button instead.
  if (still_.matches || navigator.connection?.saveData) return show()
  const soon = () => (window.requestIdleCallback ?? setTimeout)(start, { timeout: 1500 })
  document.readyState === 'complete' ? soon() : addEventListener('load', soon)
})()
