// Check authentication - if not authenticated, will be redirected by server
async function checkAuth() {
    try {
        const response = await fetch('/api/check-auth?' + new Date().getTime());
        const data = await response.json();
        if (!data.authenticated) {
            // Not authenticated, redirect to login
            window.location.replace('/login.html');
        }
    } catch (err) {
        // Error checking auth, redirect to login
        window.location.replace('/login.html');
    }
}

// Only check auth on page load
checkAuth();

// Logout
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout?' + new Date().getTime(), { method: 'POST' });
    document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    window.location.href = '/login.html';
});

// Toggle proxy selector
document.getElementById('bot-use-proxy').addEventListener('change', (e) => {
    document.getElementById('proxy-selector').style.display = e.target.checked ? 'block' : 'none';
});

// Create Bot Button Click
document.getElementById('createBotBtn').addEventListener('click', async () => {
    const btn = document.getElementById('createBotBtn');
    const originalText = btn.textContent;
    btn.textContent = 'Creating...';
    btn.disabled = true;
    
    const username = document.getElementById('bot-username').value.trim();
    const host = document.getElementById('bot-host').value.trim();
    const port = document.getElementById('bot-port').value;
    const version = document.getElementById('bot-version').value.trim();
    const loginCommand = document.getElementById('bot-login-command').value.trim();
    const useProxy = document.getElementById('bot-use-proxy').checked;
    const proxyIndex = document.getElementById('bot-proxy').value;
    
    if (!username || !host || !version) {
        alert('Please fill in all required fields');
        btn.textContent = originalText;
        btn.disabled = false;
        return;
    }
    
    try {
        const response = await fetch('/api/bot/create?' + new Date().getTime(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username,
                host,
                port: parseInt(port),
                version,
                loginCommand,
                useProxy,
                proxyIndex: parseInt(proxyIndex) || 0
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Clear form
            document.getElementById('bot-username').value = '';
            document.getElementById('bot-host').value = '';
            document.getElementById('bot-port').value = '25565';
            document.getElementById('bot-version').value = '';
            document.getElementById('bot-login-command').value = '';
            document.getElementById('bot-use-proxy').checked = false;
            document.getElementById('proxy-selector').style.display = 'none';
            
            btn.textContent = '✓ Bot Created!';
            setTimeout(() => {
                btn.textContent = originalText;
                btn.disabled = false;
            }, 2000);
            loadSessions();
        } else {
            throw new Error(data.error || 'Failed to create bot');
        }
    } catch (err) {
        console.error('Error creating bot:', err);
        btn.textContent = '✗ Error';
        alert('Error creating bot: ' + err.message);
        setTimeout(() => {
            btn.textContent = originalText;
            btn.disabled = false;
        }, 2000);
    }
});

// Add Proxy Button Click
document.getElementById('addProxyBtn').addEventListener('click', async () => {
    const btn = document.getElementById('addProxyBtn');
    const originalText = btn.textContent;
    btn.textContent = 'Adding...';
    btn.disabled = true;
    
    const host = document.getElementById('proxy-host').value.trim();
    const port = document.getElementById('proxy-port').value;
    const username = document.getElementById('proxy-username').value.trim();
    const password = document.getElementById('proxy-password').value.trim();
    
    if (!host || !port) {
        alert('Please fill in host and port');
        btn.textContent = originalText;
        btn.disabled = false;
        return;
    }
    
    try {
        const response = await fetch('/api/proxy/add?' + new Date().getTime(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ host, port: parseInt(port), username, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Clear form
            document.getElementById('proxy-host').value = '';
            document.getElementById('proxy-port').value = '';
            document.getElementById('proxy-username').value = '';
            document.getElementById('proxy-password').value = '';
            
            btn.textContent = '✓ Proxy Added!';
            setTimeout(() => {
                btn.textContent = originalText;
                btn.disabled = false;
            }, 2000);
            loadProxies();
        } else {
            throw new Error(data.error || 'Failed to add proxy');
        }
    } catch (err) {
        console.error('Error adding proxy:', err);
        btn.textContent = '✗ Error';
        alert('Error adding proxy: ' + err.message);
        setTimeout(() => {
            btn.textContent = originalText;
            btn.disabled = false;
        }, 2000);
    }
});

// Check All Proxies
document.getElementById('checkAllProxies').addEventListener('click', async () => {
    try {
        await fetch('/api/proxy/check-all?' + new Date().getTime(), { method: 'POST' });
        setTimeout(loadProxies, 1000);
    } catch (err) {
        alert('Error checking proxies: ' + err.message);
    }
});

// Load Proxies
async function loadProxies() {
    try {
        const response = await fetch('/api/proxy/list?' + new Date().getTime());
        const data = await response.json();
        
        const proxyList = document.getElementById('proxy-list');
        const proxySelect = document.getElementById('bot-proxy');
        
        // Update list display
        if (data.proxies.length === 0) {
            proxyList.innerHTML = '<p style="color: #666; font-size: 14px;">No proxies added yet</p>';
            proxySelect.innerHTML = '<option value="">No proxies available</option>';
        } else {
            proxyList.innerHTML = data.proxies.map((proxy, index) => `
                <div class="proxy-item ${proxy.status}">
                    <div class="proxy-info">
                        <strong>${proxy.host}:${proxy.port}</strong>
                        ${proxy.username ? `<div style="font-size: 12px; color: #666;">Auth: ${proxy.username}</div>` : ''}
                        <span class="proxy-status ${proxy.status}">${proxy.status}</span>
                    </div>
                    <div class="proxy-actions">
                        <button class="btn-secondary btn-small" onclick="recheckProxy(${index})">Recheck</button>
                        <button class="btn-danger btn-small" onclick="deleteProxy(${index})">Delete</button>
                    </div>
                </div>
            `).join('');
            
            // Update select dropdown
            proxySelect.innerHTML = data.proxies.map((proxy, index) => 
                `<option value="${index}">${proxy.host}:${proxy.port} (${proxy.status})</option>`
            ).join('');
        }
        
    } catch (err) {
        console.error('Error loading proxies:', err);
    }
}

// Recheck Proxy
async function recheckProxy(index) {
    try {
        await fetch(`/api/proxy/check/${index}?` + new Date().getTime(), { method: 'POST' });
        setTimeout(loadProxies, 1000);
    } catch (err) {
        alert('Error checking proxy: ' + err.message);
    }
}

// Delete Proxy
async function deleteProxy(index) {
    if (!confirm('Delete this proxy?')) return;
    
    try {
        await fetch(`/api/proxy/${index}?` + new Date().getTime(), { method: 'DELETE' });
        loadProxies();
    } catch (err) {
        alert('Error deleting proxy: ' + err.message);
    }
}

// Load Sessions
async function loadSessions() {
    try {
        const response = await fetch('/api/sessions?' + new Date().getTime());
        const data = await response.json();
        
        const sessionsGrid = document.getElementById('sessions-grid');
        
        if (data.sessions.length === 0) {
            sessionsGrid.innerHTML = '<p style="color: #666; font-size: 14px; text-align: center; width: 100%;">No active bots. Create one to get started!</p>';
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

function openSession(id) {
    window.location.href = `/session.html?id=${id}`;
}

function formatUptime(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

// Initial load and auto-refresh
loadProxies();
loadSessions();
setInterval(loadSessions, 3000);
setInterval(loadProxies, 60000);