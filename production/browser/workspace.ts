(() => {
  const jump = document.querySelector<HTMLDialogElement>('#workspace-jump');
  const shortcut = document.querySelector<HTMLAnchorElement>('#workspace-jump-link');
  const query = document.querySelector<HTMLInputElement>('#workspace-jump-query');
  const results = document.querySelector<HTMLUListElement>('#workspace-jump-results');
  const status = document.querySelector<HTMLElement>('#workspace-jump-status');
  const areas = Array.from(document.querySelectorAll<HTMLLIElement>('#workspace-jump-areas > li'));
  if (!jump?.showModal || !shortcut || !query || !results || !status) return;

  const open = () => {
    if (!jump.open) jump.showModal();
    query.focus();
  };
  shortcut.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open();
  });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    }
  });

  let timer: number;
  let active: AbortController | undefined;
  query.addEventListener('input', () => {
    const term = query.value.trim().toLowerCase();
    for (const area of areas) area.hidden = !area.textContent?.toLowerCase().includes(term);
    window.clearTimeout(timer);
    active?.abort();
    results.replaceChildren();
    status.textContent = '';
    if (!term) return;
    const controller = new AbortController();
    active = controller;
    timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/guide/jump?' + new URLSearchParams({ q: term }), { signal: controller.signal });
        if (!response.ok) throw new Error('Search unavailable');
        const matches: { name: string; reference: string; href: string }[] = await response.json();
        if (controller.signal.aborted) return;
        for (const match of matches) {
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = match.href;
          link.textContent = `${match.name} · ${match.reference}`;
          item.append(link);
          results.append(item);
        }
        status.textContent = matches.length ? `${matches.length} matching ${matches.length === 1 ? 'customer' : 'customers'}.` : 'No matching customers.';
      } catch {
        if (!controller.signal.aborted) status.textContent = 'Customer search is unavailable. Try Search all requests.';
      }
    }, 200);
  });
})();

for (const picker of document.querySelectorAll<HTMLElement>('[data-lake-picker]')) {
  const filter = picker.querySelector<HTMLElement>('[data-lake-search]');
  const search = filter?.querySelector<HTMLInputElement>('input');
  const chosen = picker.querySelector<HTMLElement>('[data-chosen-lakes]');
  const options = [...picker.querySelectorAll<HTMLLabelElement>('[data-lake-option]')];
  if (!filter || !search || !chosen) continue;
  filter.hidden = false;
  chosen.hidden = false;
  const update = () => {
    chosen.replaceChildren();
    for (const option of options) {
      const checkbox = option.querySelector<HTMLInputElement>('input');
      const name = option.querySelector('span')?.textContent;
      if (!checkbox?.checked || !name) continue;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = name + ' ×';
      remove.setAttribute('aria-label', 'Remove ' + name);
      remove.addEventListener('click', () => {
        checkbox.checked = false;
        update();
        picker.querySelector('summary')?.focus();
      });
      chosen.append(remove);
    }
    if (!chosen.childElementCount) chosen.textContent = 'No lakes selected.';
  };
  update();
  picker.addEventListener('change', update);
  search.addEventListener('input', () => {
    const query = search.value.toLowerCase();
    for (const option of options) option.hidden = !option.textContent?.toLowerCase().includes(query);
  });
}
