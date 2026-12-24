(() => {
  const target = document.getElementById('staff-sign-in');
  const status = document.getElementById('staff-auth-status');
  if (!target || !status) return;
  const { client, nonce, csrf } = target.dataset;
  if (!client || !nonce || !csrf) return;
  const loader = document.createElement('script');
  loader.src = 'https://accounts.google.com/gsi/client'; loader.async = true;
  const failure = () => { status.textContent = 'Google sign-in could not load. Reload this page.'; };
  loader.onerror = failure;
  loader.onload = () => {
    const signIn = (window as GoogleSignInWindow).google?.accounts.id;
    if (!signIn) { failure(); return; }
    signIn.initialize({ client_id: client, nonce, login_hint: target.dataset.loginHint || undefined, auto_select:false, ux_mode:'popup',
      callback:async ({credential}) => {
        status.textContent = 'Verifying your Google identity…';
        try {
          const response = await fetch('/guide/auth/google',{method:'POST',credentials:'same-origin',redirect:'follow',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({credential,nonce,csrf})});
          if(response.ok && new URL(response.url).pathname==='/guide') window.location.assign('/guide');
          else status.textContent = 'Verification could not finish (' + response.status + ', ' + (response.headers.get('X-Setup-Result') ?? 'request-unavailable') + '). Reload this page and try again.';
        } catch { status.textContent = 'Connection interrupted. Reload this page and try again.'; }
      }});
    signIn.renderButton(target,{type:'standard',theme:'outline',size:'large',text:'signin_with',width:250});
    status.textContent = 'Choose Sign in with Google to verify one approved account.';
  };
  document.head.append(loader);
})();
