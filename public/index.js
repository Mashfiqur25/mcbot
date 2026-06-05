/* ═══════════════════════════════════════════════
   AUTH CHECK
═══════════════════════════════════════════════ */
async function checkAuth() {
    try {
        const response = await fetch('/api/check-auth?' + Date.now());
        const data = await response.json();
        if (!data.authenticated) window.location.replace('/login.html');
    } catch (err) {
        window.location.replace('/login.html');
    }
}
checkAuth();

/* ═══════════════════════════════════════════════
   MODE SWITCH
═══════════════════════════════════════════════ */
const modeToggle  = document.getElementById('modeToggle');
const normalMode  = document.getElementById('normalMode');
const evilMode    = document.getElementById('evilMode');

// Normal mode refresh intervals — tracked so we can start/stop on mode switch
let normalSessionInterval = null;
let normalProxyInterval   = null;

function startNormalPolling() {
    if (normalSessionInterval) return; // already running
    loadProxies();
    loadSessions();
    normalSessionInterval = setInterval(loadSessions, 3000);
    normalProxyInterval   = setInterval(loadProxies,  60000);
}

function stopNormalPolling() {
    if (normalSessionInterval) { clearInterval(normalSessionInterval); normalSessionInterval = null; }
    if (normalProxyInterval)   { clearInterval(normalProxyInterval);   normalProxyInterval   = null; }
}

// Persist last mode across page refreshes
const savedMode = localStorage.getItem('botmode') || 'normal';
if (savedMode === 'evil') {
    modeToggle.checked = true;
    normalMode.style.display  = 'none';
    evilMode.style.display    = 'block';
}

modeToggle.addEventListener('change', () => {
    if (modeToggle.checked) {
        // → Evil
        stopNormalPolling();
        normalMode.style.display  = 'none';
        evilMode.style.display    = 'block';
        localStorage.setItem('botmode', 'evil');
        loadEvilProxies();
        startEvilPoll();
    } else {
        // → Normal
        stopEvilPoll();
        normalMode.style.display  = 'block';
        evilMode.style.display    = 'none';
        localStorage.setItem('botmode', 'normal');
        startNormalPolling();
    }
});

/* ═══════════════════════════════════════════════
   LOGOUT
═══════════════════════════════════════════════ */
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout?' + Date.now(), { method: 'POST' });
    document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    window.location.href = '/login.html';
});

/* ═══════════════════════════════════════════════
   NORMAL MODE — BOT CREATION
═══════════════════════════════════════════════ */
document.getElementById('bot-use-proxy').addEventListener('change', (e) => {
    document.getElementById('proxy-selector').style.display = e.target.checked ? 'block' : 'none';
});

document.getElementById('createBotBtn').addEventListener('click', async () => {
    const btn = document.getElementById('createBotBtn');
    const originalText = btn.textContent;
    btn.textContent = 'Creating...';
    btn.disabled = true;

    const username     = document.getElementById('bot-username').value.trim();
    const host         = document.getElementById('bot-host').value.trim();
    const port         = document.getElementById('bot-port').value;
    const version      = document.getElementById('bot-version').value.trim();
    const loginCommand = document.getElementById('bot-login-command').value.trim();
    const useProxy     = document.getElementById('bot-use-proxy').checked;
    const proxyIndex   = document.getElementById('bot-proxy').value;

    if (!username || !host || !version) {
        alert('Please fill in all required fields');
        btn.textContent = originalText;
        btn.disabled = false;
        return;
    }

    try {
        const response = await fetch('/api/bot/create?' + Date.now(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, host, port: parseInt(port), version, loginCommand, useProxy, proxyIndex: parseInt(proxyIndex) || 0 })
        });
        const data = await response.json();

        if (data.success) {
            document.getElementById('bot-username').value     = '';
            document.getElementById('bot-host').value        = '';
            document.getElementById('bot-port').value        = '25565';
            document.getElementById('bot-version').value     = '';
            document.getElementById('bot-login-command').value = '';
            document.getElementById('bot-use-proxy').checked = false;
            document.getElementById('proxy-selector').style.display = 'none';
            btn.textContent = '✓ Bot Created!';
            setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
            loadSessions();
        } else {
            throw new Error(data.error || 'Failed to create bot');
        }
    } catch (err) {
        btn.textContent = '✗ Error';
        alert('Error creating bot: ' + err.message);
        setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
    }
});

/* ═══════════════════════════════════════════════
   NORMAL MODE — PROXY MANAGEMENT
═══════════════════════════════════════════════ */
document.getElementById('addProxyBtn').addEventListener('click', async () => {
    const btn = document.getElementById('addProxyBtn');
    const originalText = btn.textContent;
    btn.textContent = 'Adding...';
    btn.disabled = true;

    const host     = document.getElementById('proxy-host').value.trim();
    const port     = document.getElementById('proxy-port').value;
    const username = document.getElementById('proxy-username').value.trim();
    const password = document.getElementById('proxy-password').value.trim();

    if (!host || !port) {
        alert('Please fill in host and port');
        btn.textContent = originalText;
        btn.disabled = false;
        return;
    }

    try {
        const response = await fetch('/api/proxy/add?' + Date.now(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ host, port: parseInt(port), username, password })
        });
        const data = await response.json();

        if (data.success) {
            document.getElementById('proxy-host').value     = '';
            document.getElementById('proxy-port').value     = '';
            document.getElementById('proxy-username').value = '';
            document.getElementById('proxy-password').value = '';
            btn.textContent = '✓ Proxy Added!';
            setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
            loadProxies();
        } else {
            throw new Error(data.error || 'Failed to add proxy');
        }
    } catch (err) {
        btn.textContent = '✗ Error';
        alert('Error adding proxy: ' + err.message);
        setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
    }
});

document.getElementById('checkAllProxies').addEventListener('click', async () => {
    try {
        await fetch('/api/proxy/check-all?' + Date.now(), { method: 'POST' });
        setTimeout(loadProxies, 1000);
    } catch (err) {
        alert('Error checking proxies: ' + err.message);
    }
});

async function loadProxies() {
    try {
        const response = await fetch('/api/proxy/list?' + Date.now());
        const data = await response.json();

        const proxyList   = document.getElementById('proxy-list');
        const proxySelect = document.getElementById('bot-proxy');

        if (data.proxies.length === 0) {
            proxyList.innerHTML   = '<p style="color:#666;font-size:14px;">No proxies added yet</p>';
            proxySelect.innerHTML = '<option value="">No proxies available</option>';
        } else {
            proxyList.innerHTML = data.proxies.map((proxy, index) => `
                <div class="proxy-item ${proxy.status}">
                    <div class="proxy-info">
                        <strong>${proxy.host}:${proxy.port}</strong>
                        ${proxy.username ? `<div style="font-size:12px;color:#666;">Auth: ${proxy.username}</div>` : ''}
                        <span class="proxy-status ${proxy.status}">${proxy.status}</span>
                    </div>
                    <div class="proxy-actions">
                        <button class="btn-secondary btn-small" onclick="recheckProxy(${index})">Recheck</button>
                        <button class="btn-danger btn-small" onclick="deleteProxy(${index})">Delete</button>
                    </div>
                </div>
            `).join('');

            proxySelect.innerHTML = data.proxies.map((proxy, index) =>
                `<option value="${index}">${proxy.host}:${proxy.port} (${proxy.status})</option>`
            ).join('');
        }
    } catch (err) {
        console.error('Error loading proxies:', err);
    }
}

async function recheckProxy(index) {
    try {
        await fetch(`/api/proxy/check/${index}?` + Date.now(), { method: 'POST' });
        setTimeout(loadProxies, 1000);
    } catch (err) {
        alert('Error checking proxy: ' + err.message);
    }
}

async function deleteProxy(index) {
    if (!confirm('Delete this proxy?')) return;
    try {
        await fetch(`/api/proxy/${index}?` + Date.now(), { method: 'DELETE' });
        loadProxies();
    } catch (err) {
        alert('Error deleting proxy: ' + err.message);
    }
}

/* ═══════════════════════════════════════════════
   NORMAL MODE — SESSIONS
═══════════════════════════════════════════════ */
async function loadSessions() {
    try {
        const response = await fetch('/api/sessions?' + Date.now());
        const data = await response.json();
        const sessionsGrid = document.getElementById('sessions-grid');

        if (data.sessions.length === 0) {
            sessionsGrid.innerHTML = '<p style="color:#666;font-size:14px;text-align:center;width:100%;">No active bots. Create one to get started!</p>';
        } else {
            sessionsGrid.innerHTML = data.sessions.map(session => {
                const uptime = formatUptime(session.uptime);
                const connectionIcon = session.connectionType === 'proxy' ? '🔒' : '🌐';
                return `
                    <div class="session-card" onclick="openSession(${session.id})">
                        <div class="session-username">${session.username}</div>
                        <div class="session-info">🌐 IP: Loading...</div>
                        <div class="session-info">📍 ${session.host}:${session.port}</div>
                        <div class="session-info">${connectionIcon} ${session.connectionType === 'proxy' ? 'Proxy: ' + session.proxyInfo : 'Direct'}</div>
                        <div class="session-info">⏱ Uptime: ${uptime}</div>
                        <div class="session-status">${session.status}</div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        console.error('Error loading sessions:', err);
    }
}

function openSession(id) { window.location.href = `/session.html?id=${id}`; }

function formatUptime(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours   = Math.floor(minutes / 60);
    const days    = Math.floor(hours / 24);
    if (days > 0)    return `${days}d ${hours % 24}h`;
    if (hours > 0)   return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

/* ═══════════════════════════════════════════════
   EVIL MODE — PROXY SELECT
   ═══════════════════════════════════════════════ */
async function loadEvilProxies() {
    try {
        const response = await fetch('/api/proxy/list?' + Date.now());
        const data = await response.json();
        const sel = document.getElementById('ev-proxy');

        if (data.proxies.length === 0) {
            sel.innerHTML = '<option value="">— No proxies available —</option>';
        } else {
            sel.innerHTML = data.proxies.map((p, i) =>
                `<option value="${i}">${p.host}:${p.port} [${p.status}]</option>`
            ).join('');
        }
    } catch (err) {
        console.error('Error loading evil proxies:', err);
    }
}

/* ═══════════════════════════════════════════════
   EVIL MODE — START / STOP
   ═══════════════════════════════════════════════ */
let evilRunning = false;

document.getElementById('ev-start-btn').addEventListener('click', async () => {
    const host         = document.getElementById('ev-host').value.trim();
    const port         = document.getElementById('ev-port').value;
    const version      = document.getElementById('ev-version').value.trim();
    const usernameBase = document.getElementById('ev-username').value.trim();
    const loginCmd     = document.getElementById('ev-login-cmd').value.trim();
    const threads      = parseInt(document.getElementById('ev-threads').value) || 5;
    const proxyIndex   = document.getElementById('ev-proxy').value;

    if (!host || !version || !usernameBase) {
        evilLogClient('⚠ Fill in Server Address, Version and Username Base.', 'log-warn');
        return;
    }

    if (proxyIndex === '' || proxyIndex === undefined) {
        evilLogClient('✗ A proxy must be selected — proxy is required in Evil Mode.', 'log-error');
        return;
    }

    try {
        const res = await fetch('/api/evil/start?' + Date.now(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ host, port: parseInt(port) || 25565, version, usernameBase, loginCmd, threads, proxyIndex: parseInt(proxyIndex) })
        });
        const data = await res.json();

        if (data.success) {
            evilRunning = true;
            setEvilUI(true, threads);
            startEvilPoll();
        } else {
            evilLogClient('✗ ' + (data.error || 'Failed to start'), 'log-error');
        }
    } catch (err) {
        evilLogClient('✗ Network error: ' + err.message, 'log-error');
    }
});

document.getElementById('ev-stop-btn').addEventListener('click', async () => {
    try {
        await fetch('/api/evil/stop?' + Date.now(), { method: 'POST' });
        evilRunning = false;
        setEvilUI(false, 0);
        evilLogClient('⏹ Stopped — all evil connections cleared.', 'log-warn');
    } catch (err) {
        evilLogClient('✗ Stop error: ' + err.message, 'log-error');
    }
});

function setEvilUI(running, threads) {
    document.getElementById('ev-start-btn').disabled = running;
    document.getElementById('ev-stop-btn').disabled  = !running;
    document.getElementById('ev-send-btn').disabled  = !running;

    const dot    = document.querySelector('.ev-status-dot');
    const status = document.getElementById('ev-run-status');
    const target = document.getElementById('ev-target-count');

    if (running) {
        dot.className    = 'ev-status-dot running';
        status.innerHTML = '<span class="ev-status-dot running"></span> Running';
        target.textContent = threads;
    } else {
        dot.className    = 'ev-status-dot idle';
        status.innerHTML = '<span class="ev-status-dot idle"></span> Inactive';
        target.textContent = '—';
    }
}

/* ═══════════════════════════════════════════════
   EVIL MODE — POLL (status + log streaming)
   ═══════════════════════════════════════════════ */
let evilPollTimer = null;
let lastLogTs = 0;

function startEvilPoll() {
    if (evilPollTimer) return;
    evilPollTimer = setInterval(evilPoll, 1200);
    evilPoll(); // immediate first tick
}

function stopEvilPoll() {
    if (evilPollTimer) {
        clearInterval(evilPollTimer);
        evilPollTimer = null;
    }
}

async function evilPoll() {
    try {
        const res  = await fetch(`/api/evil/status?since=${lastLogTs}&` + Date.now());
        const data = await res.json();

        // Update stat counters
        document.getElementById('ev-connected-count').textContent = data.connected;

        // Sync running state
        if (data.running !== evilRunning) {
            evilRunning = data.running;
            setEvilUI(data.running, data.threads);
        }

        // Append new log entries
        if (data.log && data.log.length > 0) {
            const logEl = document.getElementById('ev-log');
            data.log.forEach(entry => {
                appendEvilLog(entry.text, logTypeClass(entry.type), entry.ts);
                if (entry.ts > lastLogTs) lastLogTs = entry.ts;
            });
            logEl.scrollTop = logEl.scrollHeight;
        }
    } catch (err) {
        // silently ignore poll failures
    }
}

function logTypeClass(type) {
    const map = { info: 'log-info', success: 'log-success', error: 'log-error', chat: 'log-chat', warn: 'log-warn' };
    return map[type] || 'log-info';
}

/* ═══════════════════════════════════════════════
   EVIL MODE — LOG HELPERS
   ═══════════════════════════════════════════════ */
function appendEvilLog(text, cls, ts) {
    const logEl = document.getElementById('ev-log');
    const d = ts ? new Date(ts) : new Date();
    const timeStr = d.toTimeString().slice(0,8);
    const span = document.createElement('span');
    span.className = `ev-log-entry ${cls}`;
    span.innerHTML = `<span class="ev-ts">${timeStr}</span>${escHtml(text)}`;
    logEl.appendChild(span);
    // cap at 300 entries in DOM
    while (logEl.children.length > 300) logEl.removeChild(logEl.firstChild);
}

function evilLogClient(text, cls) {
    appendEvilLog(text, cls, Date.now());
    const logEl = document.getElementById('ev-log');
    logEl.scrollTop = logEl.scrollHeight;
}

function escHtml(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

document.getElementById('ev-clear-log').addEventListener('click', () => {
    document.getElementById('ev-log').innerHTML = '';
    lastLogTs = 0;
});

/* ═══════════════════════════════════════════════
   EVIL MODE — BROADCAST CHAT
   ═══════════════════════════════════════════════ */
document.getElementById('ev-send-btn').addEventListener('click', sendBroadcast);
document.getElementById('ev-chat-msg').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendBroadcast();
});

async function sendBroadcast() {
    const inp = document.getElementById('ev-chat-msg');
    const message = inp.value.trim();
    if (!message) return;

    try {
        const res = await fetch('/api/evil/broadcast?' + Date.now(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        const data = await res.json();

        if (data.success) {
            evilLogClient(`📤 Broadcast sent to ${data.sent} bots${data.failed ? ` (${data.failed} failed)` : ''}: "${message}"`, 'log-chat');
        } else {
            evilLogClient('✗ Broadcast failed: ' + (data.error || 'unknown'), 'log-error');
        }
    } catch (err) {
        evilLogClient('✗ Broadcast error: ' + err.message, 'log-error');
    }

    inp.value = '';
    inp.focus();
}

/* ═══════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════ */
if (savedMode === 'evil') {
    loadEvilProxies();
    startEvilPoll();
    // Keep evil stat bar synced on initial load
    evilPoll();
} else {
    startNormalPolling();
}