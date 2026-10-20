/* global document, window, fetch, URLSearchParams, URL */
(() => {
  const target = document.getElementById('staff-sign-in');
  const status = document.getElementById('staff-auth-status');
  if (!target || !status) return;
  const loader = document.createElement('script');
  loader.src = 'https://accounts.google.com/gsi/client'; loader.async = true;
  loader.onerror = () => { status.textContent = 'Google sign-in could not load. Reload this page.'; };
  loader.onload = () => {
    if (!window.google?.accounts?.id) { loader.onerror(); return; }
    window.google.accounts.id.initialize({ client_id: target.dataset.client, nonce: target.dataset.nonce, login_hint:target.dataset.loginHint || undefined, auto_select:false, ux_mode:'popup',
      callback:async ({credential}) => {
        status.textContent = 'Verifying your Google identity…';
        try {
          const response = await fetch('/guide/auth/google',{method:'POST',credentials:'same-origin',redirect:'follow',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({credential,nonce:target.dataset.nonce,csrf:target.dataset.csrf})});
          if(response.ok && new URL(response.url).pathname==='/guide') window.location.assign('/guide');
          else status.textContent = 'Verification could not finish (' + response.status + ', ' + (response.headers.get('X-Setup-Result') ?? 'request-unavailable') + '). Reload this page and try again.';
        } catch { status.textContent = 'Connection interrupted. Reload this page and try again.'; }
      }});
    window.google.accounts.id.renderButton(target,{type:'standard',theme:'outline',size:'large',text:'signin_with',width:250});
    status.textContent = 'Choose Sign in with Google to verify one approved account.';
  };
  document.head.append(loader);
})();
