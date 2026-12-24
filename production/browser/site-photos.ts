/* Crop locally; the native form still supplies the authenticated CSRF boundary.
 * Without JS, the server accepts the original image with no crop. */
(() => {
  const form = document.querySelector<HTMLFormElement>('[data-site-photo-editor]');
  if (!form) return;
  const file = form.querySelector<HTMLInputElement>('[type=file]');
  const canvas = form.querySelector<HTMLCanvasElement>('[data-crop-preview]');
  const controls = form.querySelector<HTMLElement>('[data-crop-controls]');
  const status = form.querySelector<HTMLElement>('[data-photo-status]');
  const shape = form.querySelector<HTMLSelectElement>('[data-crop-shape]');
  const zoom = form.querySelector<HTMLInputElement>('[data-crop-zoom]');
  const x = form.querySelector<HTMLInputElement>('[data-crop-x]');
  const y = form.querySelector<HTMLInputElement>('[data-crop-y]');
  if (!file || !canvas || !controls || !status || !shape || !zoom || !x || !y) return;
  let image: HTMLImageElement | null = null, sourceUrl: string | null = null;
  let generation = 0, ready = false, failed = false, preparation = 0, preparing = false;
  const crop = (image: HTMLImageElement) => {
    const aspect = shape.value === 'original' ? image.naturalWidth / image.naturalHeight : Number(shape.value);
    let width = image.naturalWidth / Number(zoom.value), height = width / aspect;
    if (height > image.naturalHeight / Number(zoom.value)) { height = image.naturalHeight / Number(zoom.value); width = height * aspect; }
    return { width, height, left: (image.naturalWidth - width) * Number(x.value), top: (image.naturalHeight - height) * Number(y.value) };
  };
  const draw = () => {
    if (!image) return;
    const c = crop(image); const scale = Math.min(1, 720 / c.width, 400 / c.height);
    canvas.width = Math.max(1, Math.round(c.width * scale)); canvas.height = Math.max(1, Math.round(c.height * scale));
    canvas.getContext('2d')!.drawImage(image,c.left,c.top,c.width,c.height,0,0,canvas.width,canvas.height);
  };
  const previewFailure = () => {
    ready = false; failed = true; image = null; controls.hidden = true; file.value = '';
    status.textContent = 'The preview could not be prepared. Choose a smaller image and try again.';
  };
  file.addEventListener('change', async () => {
    const turn = ++generation; ++preparation; preparing = false; ready = false; failed = false; image = null; controls.hidden = true;
    if (sourceUrl) { URL.revokeObjectURL(sourceUrl); sourceUrl = null; }
    const selected = file.files?.[0]; if (!selected) { status.textContent = ''; return; }
    if (!['image/jpeg','image/png'].includes(selected.type) || selected.size > 8 * 1024 * 1024) { failed = true; status.textContent = 'Choose a JPEG or PNG up to 8 MB.'; file.value = ''; return; }
    status.textContent = 'Loading preview…';
    try {
      const candidate = new Image(); sourceUrl = URL.createObjectURL(selected); candidate.src = sourceUrl;
      await candidate.decode(); if (turn !== generation) return;
      if (!candidate.naturalWidth || !candidate.naturalHeight || candidate.naturalWidth * candidate.naturalHeight > 20000000) throw new Error('size');
      image = candidate; zoom.value = '1'; x.value = y.value = '0.5'; shape.value = 'original';
    } catch { if (turn === generation) { failed = true; file.value = ''; status.textContent = 'Choose a readable JPEG or PNG up to 20 megapixels.'; } }
    if (turn !== generation || !image) return;
    try { draw(); ready = true; controls.hidden = false; status.textContent = 'Preview ready. Adjust the crop or save the original proportions.'; }
    catch { previewFailure(); }
  });
  for (const input of [shape,zoom,x,y]) input.addEventListener('input', () => {
    ++preparation; preparing = false;
    if (!image) return;
    try { draw(); ready = true; status.textContent = 'Preview ready. Save to publish this crop.'; }
    catch { previewFailure(); }
  });
  let submitting = false;
  form.addEventListener('submit', async event => {
    if (failed) { event.preventDefault(); return; }
    if (submitting || !file.files?.length) return;
    if (!ready || !image) { event.preventDefault(); status.textContent = 'Wait for the image preview before saving.'; return; }
    if (preparing) { event.preventDefault(); return; }
    const submitter = event.submitter; const turn = generation;
    const edited = shape.value !== 'original' || Number(zoom.value) !== 1;
    // Let this native event submit the unchanged file. A synchronous requestSubmit
    // inside a canceled submit event is suppressed by the browser's reentry guard.
    if (!edited) return;
    event.preventDefault();
    const attempt = ++preparation; preparing = true;
    status.textContent = 'Preparing cropped image…';
    try {
      const c = crop(image); const output = document.createElement('canvas'); output.width = Math.max(1,Math.round(c.width)); output.height = Math.max(1,Math.round(c.height));
      output.getContext('2d')!.drawImage(image,c.left,c.top,c.width,c.height,0,0,output.width,output.height);
      const type = file.files[0]!.type;
      const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve,type,0.92));
      if (turn !== generation || attempt !== preparation) return;
      if (!blob || blob.size > 8 * 1024 * 1024 || blob.type !== type) throw new Error('size');
      const transfer = new DataTransfer(); transfer.items.add(new File([blob],type === 'image/png' ? 'photo.png' : 'photo.jpg',{type})); file.files = transfer.files;
      submitting = true;
      try { form.requestSubmit(submitter ?? undefined); } finally { submitting = false; }
    } catch { if (turn === generation && attempt === preparation) { submitting = false; status.textContent = 'The crop could not be prepared within 8 MB. Choose a smaller image and retry.'; } }
    finally { if (turn === generation && attempt === preparation) preparing = false; }
  });
})();
