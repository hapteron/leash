// The field on the first screen. Without WebGL, the logo is shown as a drawing.
(() => {
  const canvas = document.getElementById('field'), hero = document.getElementById('hero'), button = document.getElementById('motion')
  try {
    const field = LeashField.start(canvas, { area: hero })
    const icons = { pause: button.innerHTML, play: "<svg class=\"l-icon\" viewBox=\"0 0 12 12\" aria-hidden=\"true\"><path d=\"M2 1L4 1L4 2L6 2L6 3L8 3L8 4L10 4L10 5L11 5L11 7L10 7L10 8L8 8L8 9L6 9L6 10L4 10L4 11L2 11Z\"/></svg>" }
    let on = !matchMedia('(prefers-reduced-motion: reduce)').matches
    const show = () => { on ? field.play() : field.pause(); button.innerHTML = on ? icons.pause : icons.play; button.setAttribute('aria-label', on ? 'Pause the animation' : 'Play the animation') }
    button.addEventListener('click', () => { on = !on; show() }); show()
  } catch { hero.classList.add('flat'); button.remove() }
})()
