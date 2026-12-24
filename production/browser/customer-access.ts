/* global location, history, document */
// Bearer material is read only from a fragment, scrubbed before any submission,
// and sent only in a same-origin POST body. Never log or store it in Web Storage.
(() => {
  const fragment = location.hash.slice(1);
  if (!fragment) return;
  history.replaceState(null, '', location.pathname);
  if (!/^[a-f0-9]{64}$/.test(fragment)) return;
  let input = document.querySelector<HTMLInputElement>('#private-link');
  let form = document.querySelector<HTMLFormElement>('#customer-exchange');
  if (!form) {
    form = document.createElement('form');
    form.method = 'post';
    form.action = location.pathname + '/exchange';
    input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'capability';
    form.append(input);
    document.body.append(form);
  }
  if (!input) return;
  input.value = fragment;
  form.submit();
})();
