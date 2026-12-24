// Progressive enhancement: native horizontal scrolling retains every paired story.
for (const gallery of document.querySelectorAll<HTMLElement>('.sample-gallery')) {
  if (gallery.dataset.ready) continue;
  gallery.dataset.ready = 'true';
  const track = gallery.querySelector<HTMLElement>('.sample-track');
  const controls = gallery.querySelector<HTMLElement>('.sample-controls');
  if (!track || !controls) continue;
  const slides = track.querySelectorAll('figure');
  if (slides.length < 2) continue;
  const pause = gallery.querySelector('[data-pause]');
  const count = gallery.querySelector('.sample-count');
  const announcement = gallery.querySelector('.gallery-announcement');
  const previous = gallery.querySelector('[data-prev]');
  const next = gallery.querySelector('[data-next]');
  if (!pause || !count || !previous || !next) continue;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  let hovering = false;
  let focused = gallery.contains(document.activeElement);
  let current = 0;
  let timer: number | undefined;
  const blocked = () => paused || hovering || focused || document.hidden;
  const show = (index: number, manual = false) => {
    if (!Number.isFinite(index) || !track.clientWidth) return;
    current = (index + slides.length) % slides.length;
    track.scrollTo({ left: current * track.clientWidth, behavior: 'instant' });
    count.textContent = `${current + 1} / ${slides.length}`;
    if (manual && announcement) announcement.textContent = `Story ${current + 1} of ${slides.length}: ${slides[current]?.querySelector('h2')?.textContent ?? ''}`;
  };
  const schedule = () => {
    window.clearTimeout(timer);
    if (!blocked()) timer = window.setTimeout(() => { if (!blocked()) show(current + 1); schedule(); }, 5000);
  };
  const reflect = () => {
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
    schedule();
  };
  previous.addEventListener('click', () => { show(current - 1, true); schedule(); });
  next.addEventListener('click', () => { show(current + 1, true); schedule(); });
  pause.addEventListener('click', () => { paused = !paused; reflect(); });
  gallery.addEventListener('mouseenter', () => { hovering = true; schedule(); });
  gallery.addEventListener('mouseleave', () => { hovering = false; schedule(); });
  gallery.addEventListener('focusin', () => { focused = true; schedule(); });
  gallery.addEventListener('focusout', event => { focused = gallery.contains(event.relatedTarget as Node | null); schedule(); });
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
