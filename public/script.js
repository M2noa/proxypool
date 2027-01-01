// live url builder + copy. page works without any of this.
import { copy } from 'https://minoa.cat/assets/libraries/design.js';

document.addEventListener('DOMContentLoaded', () => {
    // --- live stat badges (total proxies, avg response, last check) ---
    const badges = document.getElementById('badges');
    if (badges) {
        function shieldsUrl(label, message, color) {
            const esc = (s) => encodeURIComponent(String(s).replace(/-/g, '--'));
            return `https://img.shields.io/badge/${esc(label)}-${esc(message)}-${color}`;
        }

        fetch('/stats')
            .then((r) => r.json())
            .then((stats) => {
                const lastCheck = stats.last_check ? stats.last_check.slice(0, 10) : 'unknown';
                const items = [
                    ['total proxies', String(stats.total), 'brightgreen'],
                    ['avg response', `${stats.avg_response_ms}ms`, 'blue'],
                    ['last check', lastCheck, 'green'],
                ];
                for (const [label, message, color] of items) {
                    const img = document.createElement('img');
                    img.src = shieldsUrl(label, message, color);
                    img.alt = `${label}: ${message}`;
                    img.width = 120;
                    img.height = 20;
                    badges.prepend(img);
                }
            })
            .catch(() => {});
    }

    // --- live url building, collapsed to the shortest equivalent route ---
    const form = document.getElementById('generator');
    const preview = document.getElementById('url-preview');
    const copyBtn = document.getElementById('copy-btn');

    // docs / 404 share this script but have no generator form
    if (!form || !preview || !copyBtn) return;

    // aliases the worker accepts for shortcut routes -- pick the shortest
    const ALIASES = {
        anonymous: 'anon',
        education_research: 'edu',
        government_admin: 'gov',
    };

    // fields that must all be unset for a shortcut route to apply
    const REST_FIELDS = [
        'order', 'https', 'country', 'port', 'port_min', 'port_max', 'asn',
        'as_org', 'ip_version', 'source', 'min_reliability', 'min_quality',
        'response_min', 'response_max', 'first_seen_after', 'last_seen_after',
    ];

    function buildUrl() {
        const origin = window.location.origin;
        const data = new FormData(form);
        const get = (key) => (data.get(key) || '').toString().trim();
        const getAll = (key) => data.getAll(key).map(String).map((s) => s.trim()).filter(Boolean);

        // picking every option in a dimension filters nothing -- drop it, shorter url, same result
        const collapseFull = (values, name) => {
            const total = form.querySelectorAll(`input[name="${name}"]`).length;
            return values.length === total ? [] : values;
        };

        const types = collapseFull(getAll('type'), 'type');
        const anonymity = collapseFull(getAll('anonymity'), 'anonymity');
        const ipTypes = collapseFull(getAll('ip_type'), 'ip_type');
        const format = get('format') || 'json';

        const sortDefault = get('sort') === '' || get('sort') === 'response';
        const limitDefault = get('limit') === '' || get('limit') === '0';
        const restDefault = sortDefault && limitDefault && REST_FIELDS.every((f) => get(f) === '');

        if (restDefault) {
            const dims = [types.length > 0, anonymity.length > 0, ipTypes.length > 0].filter(Boolean).length;
            if (dims === 0) {
                return format === 'json' ? `${origin}/list` : `${origin}/all.${format}`;
            }
            if (dims === 1) {
                if (types.length === 1) return `${origin}/${types[0]}.${format}`;
                if (anonymity.length === 1) return `${origin}/${ALIASES[anonymity[0]] || anonymity[0]}.${format}`;
                if (ipTypes.length === 1) return `${origin}/${ALIASES[ipTypes[0]] || ipTypes[0]}.${format}`;
            }
        }

        const params = new URLSearchParams();
        for (const [key, value] of data.entries()) {
            if (key === 'type' || key === 'anonymity' || key === 'ip_type') continue;
            const v = String(value).trim();
            if (v !== '') params.append(key, v);
        }
        for (const t of types) params.append('type', t);
        for (const a of anonymity) params.append('anonymity', a);
        for (const it of ipTypes) params.append('ip_type', it);
        return `${origin}/list?${params.toString()}`;
    }

    // --- live match stats: same filters as json, count + average locally ---
    const SHORTCUT_DIMS = {
        http: 'type', https: 'type', socks4: 'type', socks5: 'type',
        elite: 'anonymity', anonymous: 'anonymity', anon: 'anonymity',
        transparent: 'anonymity', unknown: 'anonymity',
        hosting: 'ip_type', isp: 'ip_type', business: 'ip_type',
        education_research: 'ip_type', edu: 'ip_type',
        government_admin: 'ip_type', gov: 'ip_type',
    };

    function liveFetchUrl(url) {
        const u = new URL(url);
        const m = /^\/([a-z0-9_]+)\.(txt|json|jsonl|csv)$/.exec(u.pathname);
        if (m) {
            if (m[1] === 'all') {
                const q = new URLSearchParams(u.search);
                q.set('format', 'json');
                q.delete('limit');
                return `${u.origin}/list?${q.toString()}`;
            }
            const dim = SHORTCUT_DIMS[m[1]];
            if (!dim) return null;
            const q = new URLSearchParams(u.search);
            q.set('format', 'json');
            q.delete('limit');
            q.set(dim, m[1]);
            return `${u.origin}/list?${q.toString()}`;
        }
        if (u.pathname !== '/list') return null;
        const q = new URLSearchParams(u.search);
        q.set('format', 'json');
        q.delete('limit');
        return `${u.origin}/list?${q.toString()}`;
    }

    function liveLimit(url) {
        const u = new URL(url, window.location.origin);
        const n = Number(u.searchParams.get('limit'));
        return Number.isFinite(n) && n > 0 ? n : 0;
    }

    const liveStats = document.getElementById('live-stats');
    const liveCount = document.getElementById('live-count');
    const liveAvg = document.getElementById('live-avg');
    const liveExamples = document.getElementById('live-examples');
    let liveTimer = null;
    let liveSeq = 0;

    function refreshLive() {
        if (!liveStats || !liveCount || !liveAvg || !liveExamples) return;
        const mySeq = ++liveSeq;
        const url = buildUrl();
        const fetchUrl = liveFetchUrl(url);
        if (!fetchUrl) return;
        fetch(fetchUrl)
            .then((r) => (r.ok ? r.json() : null))
            .then((records) => {
                if (mySeq !== liveSeq || !Array.isArray(records)) return;
                const n = records.length;
                liveStats.hidden = false;
                const cap = liveLimit(url);
                liveCount.textContent = cap > 0 && cap < n ? `${n} (link returns ${cap})` : String(n);
                if (n === 0) {
                    liveAvg.textContent = '–';
                    liveExamples.innerHTML = '';
                    return;
                }
                const avg = records.reduce((s, r) => s + (r.response_time_ms || 0), 0) / n;
                liveAvg.textContent = `${Math.round(avg)}ms`;
                liveExamples.innerHTML = '';
                for (const r of records.slice(0, 3)) {
                    const proto = (r.protocols && r.protocols[0]) || 'http';
                    const li = document.createElement('li');
                    const code = document.createElement('code');
                    code.textContent = `${proto}://${r.ip}:${r.port}`;
                    const span = document.createElement('span');
                    span.textContent = ` — ${r.country || '??'}, ${r.anonymity || 'unknown'}, ${r.response_time_ms}ms`;
                    li.append(code, span);
                    liveExamples.appendChild(li);
                }
            })
            .catch(() => {});
    }

    function refresh() {
        preview.textContent = buildUrl();
        if (liveTimer) clearTimeout(liveTimer);
        liveTimer = setTimeout(refreshLive, 400);
    }

    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    refresh();

    // presets configure the form instead of navigating, with js on
    document.querySelectorAll('.presets a[data-preset]').forEach((a) => {
        a.addEventListener('click', (e) => {
            e.preventDefault();
            const { dim, value, format } = a.dataset;

            if (dim === 'all') {
                form.querySelectorAll('input[name="type"], input[name="anonymity"], input[name="ip_type"]')
                    .forEach((el) => { el.checked = false; });
            } else if (dim) {
                form.querySelectorAll(`input[name="${dim}"]`).forEach((el) => { el.checked = false; });
                if (value) {
                    const target = form.querySelector(`input[name="${dim}"][value="${value}"]`);
                    if (target) target.checked = true;
                }
            }

            if (format) {
                const f = form.querySelector(`input[name="format"][value="${format}"]`);
                if (f) f.checked = true;
            }

            refresh();
        });
    });

    // js on: navigate straight to the (possibly shortcut) url instead of a
    // plain GET submit, so /socks4.txt-style collapsing actually gets used
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        window.location.href = buildUrl();
    });

    copyBtn.addEventListener('click', () => {
        copy(buildUrl(), { element: copyBtn, message: 'url copied to clipboard' });
    });
});
