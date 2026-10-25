/* global document, window, fetch, URLSearchParams, URL */
/* Google returns a credential; only the server decides identity and permission. */
(() => {
  const target = document.getElementById('staff-sign-in');
  const status = document.getElementById('staff-auth-status');
  if (!target || !status) return;
  const loader = document.createElement('script');
  loader.src = 'https://accounts.google.com/gsi/client';
  loader.async = true;
  loader.nonce = target.dataset.styleNonce;
  loader.onerror = () => { status.textContent = 'Google sign-in could not load. Please try again later.'; };
  loader.onload = () => {
    if (!window.google?.accounts?.id) { loader.onerror(); return; }
    window.google.accounts.id.initialize({ client_id: target.dataset.client, nonce: target.dataset.nonce,
      auto_select: false, ux_mode: 'popup', callback: async ({ credential }) => {
        status.textContent = 'Verifying sign-in…';
        try {
          const response = await fetch('/guide/auth/google', { method: 'POST', credentials: 'same-origin', redirect: 'follow',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ credential, nonce: target.dataset.nonce, csrf: target.dataset.csrf }) });
          const destination = new URL(response.url);
          if (response.ok && destination.origin === window.location.origin && destination.pathname === '/guide/requests') window.location.assign('/guide/requests');
          else { status.textContent = 'Sign-in could not be verified. Reload this page and use your approved account.'; }
        } catch { status.textContent = 'Sign-in is temporarily unavailable. Reload this page to try again.'; }
      } });
    window.google.accounts.id.renderButton(target, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', width: 250 });
    status.textContent = 'Choose Sign in with Google to continue.';
  };
  document.head.append(loader);
})();
