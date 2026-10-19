/* global document, window */
// Progressive enhancement: native horizontal scrolling retains every paired story.
for (const gallery of document.querySelectorAll('.sample-gallery')) {
  if (gallery.dataset.ready) continue;
  gallery.dataset.ready = 'true';
  const track = gallery.querySelector('.sample-track');
  const controls = gallery.querySelector('.sample-controls');
  const slides = track.querySelectorAll('figure');
  if (slides.length < 2 || !controls) continue;
  const pause = gallery.querySelector('[data-pause]');
  const count = gallery.querySelector('.sample-count');
  const announcement = gallery.querySelector('.gallery-announcement');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  let hovering = false;
  let focused = gallery.contains(document.activeElement);
  let current = 0;
  let timer;
  const blocked = () => paused || hovering || focused || document.hidden;
  function schedule() {
    window.clearTimeout(timer);
    if (!blocked()) timer = window.setTimeout(() => { if (!blocked()) show(current + 1); schedule(); }, 5000);
  }
  function reflect() {
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
    schedule();
  }
  function show(index, manual = false) {
    if (!Number.isFinite(index) || !track.clientWidth) return;
    current = (index + slides.length) % slides.length;
    track.scrollTo({ left: current * track.clientWidth, behavior: 'instant' });
    count.textContent = `${current + 1} / ${slides.length}`;
    if (manual && announcement) announcement.textContent = `Story ${current + 1} of ${slides.length}: ${slides[current].querySelector('h2').textContent}`;
  }
  gallery.querySelector('[data-prev]').addEventListener('click', () => { show(current - 1, true); schedule(); });
  gallery.querySelector('[data-next]').addEventListener('click', () => { show(current + 1, true); schedule(); });
  pause.addEventListener('click', () => { paused = !paused; reflect(); });
  gallery.addEventListener('mouseenter', () => { hovering = true; schedule(); });
  gallery.addEventListener('mouseleave', () => { hovering = false; schedule(); });
  gallery.addEventListener('focusin', () => { focused = true; schedule(); });
  gallery.addEventListener('focusout', event => { focused = gallery.contains(event.relatedTarget); schedule(); });
  track.addEventListener('scroll', () => { if (!track.clientWidth) return; current = Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / track.clientWidth))); count.textContent = `${current + 1} / ${slides.length}`; });
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); show(current + (event.key === 'ArrowRight' ? 1 : -1), true); schedule(); }
  });
  motion.addEventListener('change', () => { if (motion.matches) paused = true; reflect(); });
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('resize', () => show(current));
  window.addEventListener('pagehide', () => window.clearTimeout(timer));
  window.addEventListener('pageshow', schedule);
  controls.hidden = false;
  reflect();
}
