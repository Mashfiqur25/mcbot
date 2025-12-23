// Logout functionality
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login.html';
});

// Proxy checkbox toggle
document.getElementById('useProxy').addEventListener('change', (e) => {
    const proxySection = document.getElementById('proxySection');
    proxySection.style.display = e.target.checked ? 'block' : 'none';
});

// Load proxies
async function loadProxies() {
    try {
        const response = await fetch('/api/proxy/list');
        const proxies = await response.json();
        
        const proxySelect = document.getElementById('proxySelect');
        const proxyListContent = document.getElementById('proxyListContent');
        
        if (proxies.length === 0) {
            proxySelect.innerHTML = '<option value="">No proxies available</option>';
            proxyListContent.innerHTML = '<p class="text-muted">No proxies added yet</p>';
        } else {
            proxySelect.innerHTML = proxies.map((proxy, index) => 
                `<option value="${index}">${proxy.host}:${proxy.port} - ${proxy.status === 'live' ? '✓ Live' : proxy.status === 'dead' ? '✗ Dead' : '⟳ Checking'}</option>`
            ).join('');
            
            proxyListContent.innerHTML = proxies.map((proxy, index) => {
                let statusClass = 'checking';
                let statusText = 'Checking';
                
                if (proxy.status === 'live') {
                    statusClass = 'live';
                    statusText = 'Live';
                } else if (proxy.status === 'dead') {
                    statusClass = 'dead';
                    statusText = 'Dead';
                }
                
                return `
                    <div class="proxy-item">
                        <div class="proxy-info">
                            <div class="proxy-host">${proxy.host}:${proxy.port}</div>
                            <div class="proxy-details">
                                ${proxy.username ? `User: ${proxy.username}` : 'No authentication'}
                            </div>
                        </div>
                        <div class="proxy-actions">
                            <span class="proxy-status ${statusClass}">${statusText}</span>
                            <button class="proxy-check" onclick="checkProxy(${index})">Recheck</button>
                            <button class="proxy-delete" onclick="deleteProxy(${index})">Delete</button>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        console.error('Failed to load proxies:', err);
    }
}

// Add proxy
document.getElementById('addProxyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const formData = {
        host: document.getElementById('proxyHost').value,
        port: document.getElementById('proxyPort').value,
        username: document.getElementById('proxyUsername').value || undefined,
        password: document.getElementById('proxyPassword').value || undefined
    };
    
    try {
        const response = await fetch('/api/proxy/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(formData)
        });
        
        const data = await response.json();
        
        if (data.success) {
            document.getElementById('addProxyForm').reset();
            loadProxies();
        }
    } catch (err) {
        console.error('Failed to add proxy:', err);
    }
});

// Delete proxy
async function deleteProxy(index) {
    try {
        const response = await fetch(`/api/proxy/${index}`, {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (data.success) {
            loadProxies();
        }
    } catch (err) {
        console.error('Failed to delete proxy:', err);
    }
}

// Check single proxy
async function checkProxy(index) {
    try {
        const response = await fetch(`/api/proxy/check/${index}`, {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (data.success) {
            loadProxies();
        }
    } catch (err) {
        console.error('Failed to check proxy:', err);
    }
}

// Check all proxies
document.getElementById('checkAllProxiesBtn').addEventListener('click', async () => {
    const btn = document.getElementById('checkAllProxiesBtn');
    btn.disabled = true;
    btn.textContent = 'Checking...';
    
    try {
        const response = await fetch('/api/proxy/check-all', {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (data.success) {
            loadProxies();
        }
    } catch (err) {
        console.error('Failed to check all proxies:', err);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Check All';
    }
});

// Make functions available globally
window.deleteProxy = deleteProxy;
window.checkProxy = checkProxy;

// Create bot
document.getElementById('createBotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const useProxy = document.getElementById('useProxy').checked;
    const proxyIndex = useProxy ? parseInt(document.getElementById('proxySelect').value) : undefined;
    
    const formData = {
        username: document.getElementById('username').value,
        host: document.getElementById('host').value,
        port: document.getElementById('port').value,
        version: document.getElementById('version').value,
        useProxy,
        proxyIndex
    };
    
    const messageDiv = document.getElementById('createBotMessage');
    messageDiv.textContent = 'Creating bot...';
    messageDiv.className = 'alert alert-success';
    messageDiv.style.display = 'block';
    
    try {
        const response = await fetch('/api/bot/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(formData)
        });
        
        const data = await response.json();
        
        if (data.success) {
            messageDiv.textContent = 'Bot created successfully!';
            messageDiv.className = 'alert alert-success';
            document.getElementById('createBotForm').reset();
            document.getElementById('proxySection').style.display = 'none';
            loadSessions();
            
            setTimeout(() => {
                messageDiv.style.display = 'none';
            }, 3000);
        } else {
            messageDiv.textContent = `Failed to create bot: ${data.message}`;
            messageDiv.className = 'alert alert-error';
        }
    } catch (err) {
        messageDiv.textContent = `Error: ${err.message}`;
        messageDiv.className = 'alert alert-error';
    }
});

// Load active sessions
async function loadSessions() {
    try {
        const response = await fetch('/api/sessions');
        const sessions = await response.json();
        
        const sessionsDiv = document.getElementById('activeSessions');
        
        if (sessions.length === 0) {
            sessionsDiv.innerHTML = '<p class="text-muted">No active sessions</p>';
        } else {
            sessionsDiv.innerHTML = sessions.map(session => {
                const uptime = formatUptime(session.uptime);
                return `
                    <div class="session-card" onclick="openSession('${session.id}')">
                        <div class="session-username">${session.username}</div>
                        <div class="session-uptime">Uptime: ${uptime}</div>
                        <div class="session-status">${session.status}</div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        console.error('Failed to load sessions:', err);
    }
}

// Format uptime
function formatUptime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
        return `${hours}h ${minutes}m ${secs}s`;
    } else if (minutes > 0) {
        return `${minutes}m ${secs}s`;
    } else {
        return `${secs}s`;
    }
}

// Open session
function openSession(sessionId) {
    window.location.href = `/session.html?id=${sessionId}`;
}

// Make openSession available globally
window.openSession = openSession;

// Initial load
loadProxies();
loadSessions();

// Refresh sessions every 2 seconds
setInterval(loadSessions, 2000);

// Refresh proxy status every 30 seconds
setInterval(loadProxies, 30000);