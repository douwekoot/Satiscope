// satiscope.app/join/#h=<host id>&to=<tunnel host>&t=<invite token>: passes a friend on to the host's tunnel
// (src/share.js). All values stay in the fragment, so they are never sent to this site. Only tunnel hosts are
// accepted, and the friend has to press the button, because anyone can make a tunnel.
// With a link directory (src/directory.js) the host's current address is looked up first.
(async function () {
    var DIRECTORY = 'https://satiscope-links-j4wzfm7m3a-ez.a.run.app'; // the same address as src/directory.js; also add it to connect-src in index.html
    var q = new URLSearchParams(location.hash.slice(1));
    var to = q.get('to') || '';
    var t = q.get('t') || '';
    var h = q.get('h') || '';
    history.replaceState(null, '', location.pathname);
    var host = /^(?:[a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::(?:8443|10000))?)$/;
    if (!host.test(to) || !/^[\w-]{20,64}$/.test(t)) return;
    var bad = document.getElementById('bad');

    function bytes(s) {
        return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); });
    }
    function text(s) { return new TextEncoder().encode(s); }
    function b64(buf) {
        return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    async function sha(s) { return crypto.subtle.digest('SHA-256', typeof s === 'string' ? text(s) : s); }

    if (DIRECTORY && /^[\w-]{22}$/.test(h)) {
        bad.textContent = 'Opening your link.';
        try {
            var slot = b64(await sha('satiscope-link-v1|slot|' + t)).slice(0, 16);
            var r = await fetch(DIRECTORY + '/v1/' + h + '/' + slot, {signal: AbortSignal.timeout(10000), referrerPolicy: 'no-referrer'});
            if (r.status === 404) {
                var gone = (await r.json()).gone;
                if (typeof gone === 'boolean') { // the old address must not get the token
                    bad.textContent = gone ? 'This link no longer works. Ask the host for a new one.' // revoked, expired or replaced
                        : 'The host is not sharing right now. Open this link again when they are.'; // not for 30 days
                    return;
                }
            }
            if (r.ok) {
                var e = await r.json();
                if (b64(await sha(bytes(e.pub))).slice(0, 22) !== h) throw new Error('key');
                var pub = await crypto.subtle.importKey('raw', bytes(e.pub), {name: 'Ed25519'}, false, ['verify']);
                var signed = text('satiscope-link-v1|' + h + '|' + slot + '|' + e.seq + '|' + e.iv + '|' + e.ct);
                if (!await crypto.subtle.verify({name: 'Ed25519'}, pub, bytes(e.sig), signed)) throw new Error('signature');
                var key = await crypto.subtle.importKey('raw', await sha('satiscope-link-v1|key|' + t), 'AES-GCM', false, ['decrypt']);
                var plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes(e.iv), additionalData: text(h + '|' + slot + '|' + e.seq)}, key, bytes(e.ct));
                var now = JSON.parse(new TextDecoder().decode(plain)).to;
                if (host.test(now)) to = now;
            }
        } catch (err) { /* the directory is down or wrong: the address in the link */
        }
    }
    document.getElementById('to').textContent = to;
    var go = document.getElementById('go');
    go.href = 'https://' + to + '/join#t=' + t;
    // The app is for Windows. The factory's page offers it by itself the first time (web/src/appoffer.jsx); the
    // button here stays for later, when the app is installed after all.
    if (DIRECTORY && /^[\w-]{22}$/.test(h) && /Windows NT/.test(navigator.userAgent)) {
        var app = document.getElementById('app');
        app.href = 'satiscope://join#h=' + h + '&to=' + to + '&t=' + t;
        app.hidden = false;
        try {
            var seen = 'satiscope-offered-' + h;
            if (!localStorage.getItem(seen)) {
                go.href += '&h=' + h + '&app=1';
                go.addEventListener('click', function () { localStorage.setItem(seen, '1'); });
            }
        } catch (e) { /* no storage: no offer, the button is there */
        }
    }
    bad.hidden = true;
    document.getElementById('ok').hidden = false;
})();
