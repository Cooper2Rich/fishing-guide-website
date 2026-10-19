/* global document, window */
// Optional preview-gallery enhancement. Both labeled slides remain readable without it.
const gallery = document.querySelector('.sample-gallery');
if (gallery) {
  const track = gallery.querySelector('.sample-track');
  const controls = gallery.querySelector('.sample-controls');
  const pause = gallery.querySelector('[data-pause]');
  const count = gallery.querySelector('.sample-count');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  let current = 0;
  function reflect() {
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
  }
  function show(index) {
    current = (index + 2) % 2;
    track.scrollTo({ left: current * track.clientWidth, behavior: 'instant' });
    count.textContent = `${current + 1} / 2`;
  }
  gallery.querySelector('[data-prev]').addEventListener('click', () => show(current - 1));
  gallery.querySelector('[data-next]').addEventListener('click', () => show(current + 1));
  pause.addEventListener('click', () => { paused = !paused; reflect(); });
  track.addEventListener('scroll', () => { current = Math.round(track.scrollLeft / track.clientWidth); count.textContent = `${current + 1} / 2`; });
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); paused = true; reflect(); show(current + (event.key === 'ArrowRight' ? 1 : -1)); }
  });
  motion.addEventListener('change', () => { if (motion.matches) paused = true; reflect(); });
  window.setInterval(() => { if (!paused && !document.hidden && !gallery.contains(document.activeElement) && !gallery.matches(':hover')) show(current + 1); }, 5000);
  controls.hidden = false;
  reflect();
}
