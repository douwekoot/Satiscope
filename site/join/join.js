// satiscope.app/join/#to=<tunnel host>&t=<invite token>: passes a friend on to the host's tunnel (src/share.js).
// Both values stay in the fragment, so they are never sent to this site. Only tunnel hosts are accepted, and the
// friend has to press the button, because anyone can make a tunnel.
(function () {
    var q = new URLSearchParams(location.hash.slice(1));
    var to = q.get('to') || '';
    var t = q.get('t') || '';
    history.replaceState(null, '', location.pathname);
    var host = /^(?:[a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::(?:8443|10000))?)$/;
    if (!host.test(to) || !/^[\w-]{20,64}$/.test(t)) return;
    document.getElementById('to').textContent = to;
    document.getElementById('go').href = 'https://' + to + '/join#t=' + t;
    document.getElementById('bad').hidden = true;
    document.getElementById('ok').hidden = false;
})();
