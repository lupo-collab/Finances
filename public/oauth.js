// Google sign-in callback: hands the access token to the dashboard tab (same origin) and closes.
// The token arrives in the URL fragment, which is never sent to the server; it is removed from the address bar at once.
(function () {
  var p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  var msg = { type: 'lf-oauth', state: p.get('state'), token: p.get('access_token'), expiresIn: Number(p.get('expires_in') || 0), error: p.get('error') };
  try {
    var bc = new BroadcastChannel('lf-oauth');
    bc.postMessage(msg);
    bc.close();
  } catch (e) {}
  try {
    if (window.opener) window.opener.postMessage(msg, location.origin);
  } catch (e) {}
  document.getElementById('m').textContent = msg.error ? 'Sign-in did not complete (' + msg.error + '). You can close this window.' : 'Signed in. You can close this window.';
  setTimeout(function () {
    window.close();
  }, 400);
})();
