import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { URL } from 'node:url';

type FormEvent = { preventDefault(): void; submitter: object };
class Control {
  value = ''; hidden = false; textContent = ''; files: File[] = []; width = 0; height = 0;
  listeners: Record<string, (event: FormEvent) => unknown> = {};
  addEventListener(name: string, callback: (event: FormEvent) => unknown) { this.listeners[name] = callback; }
}
function deferred() {
  let resolve = () => {}; let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const selectors = ['[type=file]', '[data-crop-preview]', '[data-crop-controls]', '[data-photo-status]', '[data-crop-shape]', '[data-crop-zoom]', '[data-crop-x]', '[data-crop-y]'];
  const elements = Object.fromEntries(selectors.map(s => [s, new Control()]));
  const element = (s: string) => elements[s]!;
  const state = { fault: '', width: 400, height: 200, delayBlob: false, valid: true, decode: () => Promise.resolve(), requested: 0, prevented: 0, mime: '', region: [] as unknown[], revoked: [] as string[], blobs: [] as ((blob: Blob | null) => void)[] };
  const fail = (stage: string) => { if (state.fault === stage) throw new Error(stage); };
  const context = (stage: string) => {
    fail(stage + '-context');
    return state.fault === stage + '-null-context' ? null : { drawImage(...args: unknown[]) { fail(stage + '-draw'); state.region = args.slice(1, 5); } };
  };
  const output = { width: 0, height: 0, getContext: () => context('output'), toBlob(callback: (blob: Blob | null) => void, type: string) {
    fail('encode'); state.mime = type;
    if (state.delayBlob) state.blobs.push(callback);
    else callback(state.fault === 'null-blob' ? null : new Blob([new Uint8Array(state.fault === 'oversized-blob' ? 8 * 1024 * 1024 + 1 : 10)], { type: state.fault === 'wrong-mime' ? 'image/webp' : type }));
  } };
  Object.assign(element('[data-crop-preview]'), { getContext: () => context('preview') });
  const event = { preventDefault() { state.prevented++; }, submitter: {} };
  const form = Object.assign(new Control(), { querySelector: element, requestSubmit(submitter: object) { fail('submit'); if (state.valid) { state.requested++; void form.listeners.submit!({ ...event, submitter }); } } });
  class PreviewImage {
    naturalWidth = state.width; naturalHeight = state.height; src = '';
    decode() { return state.decode(); }
  }
  class Transfer {
    constructor() { fail('transfer'); }
    files: File[] = []; items = { add: (file: File) => this.files.push(file) };
  }
  runInNewContext(readFileSync(new URL('../dist/worker-assets/assets/site-photos.js', import.meta.url), 'utf8'), {
    document: { querySelector: () => form, createElement() { fail('create'); return output; } },
    URL: { createObjectURL() { fail('url'); return 'blob:fixture'; }, revokeObjectURL(url: string) { state.revoked.push(url); } },
    Image: PreviewImage, DataTransfer: Transfer, File,
  });
  const file = element('[type=file]'); const status = element('[data-photo-status]');
  const select = (type = 'image/png', size = 10) => { file.files = [new File([new Uint8Array(size)], 'source.' + (type === 'image/png' ? 'png' : 'jpg'), { type })]; return file.listeners.change!(event); };
  const input = (selector: string, value: string) => { element(selector).value = value; return element(selector).listeners.input!(event); };
  const adjust = () => input('[data-crop-shape]', '1');
  const submit = () => form.listeners.submit!(event);
  return { state, element, file, status, output, select, input, adjust, submit, clear() { file.files = []; return file.listeners.change!(event); } };
}

test('original selection and intentional empty selection retain native submission', async () => {
  const f = fixture(); await f.select(); const source = f.file.files[0]; await f.submit();
  assert.equal(f.state.prevented, 0); assert.equal(f.state.requested, 0); assert.equal(f.file.files[0], source);
  await f.clear(); await f.submit(); assert.equal(f.state.prevented, 0);
});

test('all shapes use the preview region, with zoom and both position extremes; JPEG and PNG retain MIME', async () => {
  for (const [shape, width, height] of [['original', 200, 100], ['1.7777777778', 177.77777778, 100], ['1.3333333333', 133.33333333, 100], ['1', 100, 100]] as const) {
    for (const position of ['0', '1']) {
      for (const type of ['image/png', 'image/jpeg']) {
        const f = fixture(); await f.select(type); f.input('[data-crop-shape]', shape); f.input('[data-crop-zoom]', '2'); f.input('[data-crop-x]', position); f.input('[data-crop-y]', position);
        const preview = [...f.state.region]; await f.submit();
        assert.deepEqual(f.state.region, preview); assert.ok(Math.abs(Number(f.state.region[0]) - Number(position) * (400 - width)) < 0.000001); assert.ok(Math.abs(Number(f.state.region[1]) - Number(position) * (200 - height)) < 0.000001);
        assert.equal(f.output.width, Math.round(width)); assert.equal(f.output.height, Math.round(height)); assert.equal(f.state.mime, type); assert.equal(f.file.files[0]!.type, type); assert.equal(f.state.requested, 1);
      }
    }
  }
});

test('loading and preview failures are actionable and block even an emptied rejected picker until another selection', async () => {
  for (const failure of ['url', 'decode', 'dimensions', 'zero', 'type', 'size', 'preview-context', 'preview-null-context', 'preview-draw']) {
    const f = fixture(); f.state.fault = failure;
    if (failure === 'decode') f.state.decode = () => Promise.reject(new Error('decode'));
    if (failure === 'dimensions') f.state.width = f.state.height = 5000;
    if (failure === 'zero') f.state.width = 0;
    await f.select(failure === 'type' ? 'image/gif' : 'image/png', failure === 'size' ? 8 * 1024 * 1024 + 1 : 10);
    assert.match(f.status.textContent, /Choose|try again/); assert.equal(f.element('[data-crop-controls]').hidden, true);
    f.file.files = []; await f.submit(); assert.equal(f.state.prevented, 1); assert.equal(f.state.requested, 0);
    await f.clear(); await f.submit(); assert.equal(f.state.prevented, 1, 'explicitly clearing permits a metadata save');
  }
});

test('saving while decoding is blocked and late decode successes or errors cannot replace a newer preview', async () => {
  for (const rejects of [false, true]) {
    const f = fixture(); const old = deferred(); f.state.decode = () => old.promise;
    const pending = f.select(); await f.submit(); assert.equal(f.state.prevented, 1); assert.match(f.status.textContent, /Wait/);
    f.state.decode = () => Promise.resolve(); f.state.width = 100; f.state.height = 300; await f.select();
    if (rejects) old.reject(new Error('old decode')); else old.resolve(); await pending;
    assert.match(f.status.textContent, /Preview ready/); assert.equal(f.element('[data-crop-controls]').hidden, false); assert.equal(f.state.revoked.length, 1);
    f.adjust(); await f.submit(); assert.deepEqual(f.state.region, [0, 100, 100, 100]);
  }
});

test('every crop preparation stage catches failures, never submits, and permits retry', async () => {
  for (const failure of ['create', 'output-context', 'output-null-context', 'output-draw', 'encode', 'null-blob', 'oversized-blob', 'wrong-mime', 'transfer', 'submit']) {
    const f = fixture(); await f.select(); f.adjust(); const source = f.file.files[0]; f.state.fault = failure; await f.submit();
    assert.match(f.status.textContent, /could not be prepared.*smaller image and retry/); assert.equal(f.state.requested, 0);
    if (failure !== 'submit') assert.equal(f.file.files[0], source);
    f.state.fault = ''; await f.submit(); assert.equal(f.state.requested, 1, failure);
  }
});

test('pending crop blocks duplicate saves and file or control changes discard both stale blobs and failures', async () => {
  for (const replaceFile of [true, false]) {
    for (const fails of [true, false]) {
      const f = fixture(); await f.select(); f.adjust(); f.state.delayBlob = true; const pending = f.submit(); await f.submit(); assert.equal(f.state.blobs.length, 1);
      if (replaceFile) await f.select('image/jpeg'); else f.input('[data-crop-x]', '1');
      const selected = f.file.files[0]; const feedback = f.status.textContent;
      f.state.blobs[0]!(fails ? null : new Blob(['old'], { type: 'image/png' })); await pending;
      assert.equal(f.state.requested, 0); assert.equal(f.file.files[0], selected); assert.equal(f.status.textContent, feedback);
      f.state.delayBlob = false; f.adjust(); await f.submit(); assert.equal(f.state.requested, 1);
    }
  }
});

test('a failed redraw cannot leave a supposedly ready preview', async () => {
  const f = fixture(); await f.select(); f.state.fault = 'preview-draw'; f.adjust(); f.file.files = []; await f.submit();
  assert.match(f.status.textContent, /preview could not be prepared/); assert.equal(f.element('[data-crop-controls]').hidden, true); assert.equal(f.state.prevented, 1); assert.equal(f.state.requested, 0);
});

test('native validation changing during preparation does not leave later saves bypassing crop preparation', async () => {
  const f = fixture(); await f.select(); f.adjust(); f.state.delayBlob = true;
  const pending = f.submit(); f.state.valid = false; f.state.blobs[0]!(new Blob(['first crop'], { type: 'image/png' })); await pending;
  assert.equal(f.state.requested, 0);
  f.state.valid = true; f.state.delayBlob = false; await f.select('image/jpeg'); f.adjust(); f.input('[data-crop-zoom]', '2'); await f.submit();
  assert.equal(f.state.requested, 1); assert.deepEqual(f.state.region, [150, 50, 100, 100]); assert.equal(f.state.mime, 'image/jpeg');
});
