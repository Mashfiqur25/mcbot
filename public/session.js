// Get bot ID from URL
const urlParams = new URLSearchParams(window.location.search);
const botId = urlParams.get('id');

if (!botId) {
    window.location.href = '/index.html';
}

let lastChatHash = '';
let saveCommandTimeout = null;

// Check authentication
async function checkAuth() {
    try {
        const response = await fetch('/api/check-auth?' + new Date().getTime());
        const data = await response.json();
        if (!data.authenticated) {
            window.location.href = '/login.html';
        }
    } catch (err) {
        window.location.href = '/login.html';
    }
}

checkAuth();

// Logout
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout?' + new Date().getTime(), { method: 'POST' });
    document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    window.location.href = '/login.html';
});

// Load Bot Data
async function loadBotData() {
    try {
        const response = await fetch(`/api/bot/${botId}?` + new Date().getTime());
        
        if (!response.ok) {
            window.location.href = '/index.html';
            return;
        }
        
        const bot = await response.json();
        
        // Update header info
        document.getElementById('bot-username').textContent = bot.username;
        document.getElementById('bot-ip').textContent = 'IP: Loading...';
        document.getElementById('bot-server').textContent = `${bot.host}:${bot.port}`;
        
        const connectionIcon = document.getElementById('connection-icon');
        const connectionText = document.getElementById('bot-connection');
        if (bot.connectionType === 'proxy') {
            connectionIcon.textContent = '🔒';
            connectionText.textContent = `Proxy: ${bot.proxyInfo}`;
        } else {
            connectionIcon.textContent = '🌐';
            connectionText.textContent = 'Direct Connection';
        }
        
        // Update uptime
        const uptime = formatUptime(bot.uptime);
        document.getElementById('bot-uptime').textContent = uptime;
        
        // Update status
        const statusBox = document.getElementById('status-box');
        const statusText = document.getElementById('bot-status');
        statusText.textContent = bot.status;
        
        // Set status color
        statusBox.className = 'status-box';
        if (bot.status.includes('✓') || bot.status.includes('Ready')) {
            statusBox.classList.add('success');
        } else if (bot.status.includes('✗') || bot.status.includes('Kicked')) {
            statusBox.classList.add('error');
        } else if (bot.status.includes('⟳') || bot.status.includes('Reconnecting')) {
            statusBox.classList.add('warning');
        } else {
            statusBox.classList.add('warning');
        }
        
        // Update chat (only if content changed)
        const chatHash = JSON.stringify(bot.chatHistory);
        if (chatHash !== lastChatHash) {
            lastChatHash = chatHash;
            updateChat(bot.chatHistory);
        }
        
        // Update anti-AFK toggle
        const antiafkToggle = document.getElementById('antiafk-toggle');
        const antiafkStatus = document.getElementById('antiafk-status');
        antiafkToggle.checked = bot.antiAFK;
        antiafkStatus.textContent = bot.antiAFK ? 'Enabled' : 'Disabled';
        antiafkStatus.style.color = bot.antiAFK ? '#28a745' : '#dc3545';
        
        // Update auto-mining toggle
        const autominingToggle = document.getElementById('automining-toggle');
        const autominingStatus = document.getElementById('automining-status');
        autominingToggle.checked = bot.autoMining || false;
        autominingStatus.textContent = bot.autoMining ? 'Enabled' : 'Disabled';
        autominingStatus.style.color = bot.autoMining ? '#28a745' : '#dc3545';
        
        // Update auto-attack toggle
        const autoattackToggle = document.getElementById('autoattack-toggle');
        const autoattackStatus = document.getElementById('autoattack-status');
        autoattackToggle.checked = bot.autoAttack || false;
        autoattackStatus.textContent = bot.autoAttack ? 'Enabled' : 'Disabled';
        autoattackStatus.style.color = bot.autoAttack ? '#28a745' : '#dc3545';
        
        // Update attack interval
        const attackIntervalInput = document.getElementById('attack-interval');
        if (bot.attackInterval && attackIntervalInput.value !== bot.attackInterval.toString()) {
            attackIntervalInput.value = bot.attackInterval;
        }
        
        // Update login command
        const loginCommandInput = document.getElementById('login-command');
        if (loginCommandInput.value !== bot.loginCommand) {
            loginCommandInput.value = bot.loginCommand;
        }
        
    } catch (err) {
        console.error('Error loading bot data:', err);
    }
}

function updateChat(chatHistory) {
    const chatDisplay = document.getElementById('chat-display');

    chatDisplay.innerHTML = chatHistory.map(msg => {
        const time = new Date(msg.timestamp).toLocaleTimeString();

        let messageContent = msg.text;
        if (msg.username && msg.type === 'chat') {
            const cleanText = msg.text
                .replace(msg.username + ':', '')
                .replace('<' + msg.username + '>', '')
                .replace('[' + msg.username + ']', '')
                .trim();
            messageContent = `<strong style="color:#a78bfa;">${msg.username}:</strong> ${cleanText}`;
        }

        // No leading/trailing whitespace inside the template — this is what caused the gaps
        return `<div class="chat-message ${msg.type}">${messageContent}<span class="chat-timestamp">${time}</span></div>`;
    }).join('');

    chatDisplay.scrollTop = chatDisplay.scrollHeight;
}

function formatUptime(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ${hours % 24}h ${minutes % 60}m`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

// Send Chat Message
document.getElementById('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const message = document.getElementById('chat-message').value;
    const errorDiv = document.getElementById('chat-error');
    
    try {
        const response = await fetch(`/api/bot/${botId}/chat?` + new Date().getTime(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        
        const data = await response.json();
        
        if (data.success) {
            document.getElementById('chat-message').value = '';
            errorDiv.style.display = 'none';
            loadBotData();
        } else {
            errorDiv.textContent = data.error || 'Failed to send message';
            errorDiv.style.display = 'block';
        }
    } catch (err) {
        errorDiv.textContent = err.message;
        errorDiv.style.display = 'block';
    }
});

// Toggle Anti-AFK
document.getElementById('antiafk-toggle').addEventListener('change', async (e) => {
    try {
        const response = await fetch(`/api/bot/${botId}/antiafk?` + new Date().getTime(), {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (data.success) {
            const statusSpan = document.getElementById('antiafk-status');
            statusSpan.textContent = data.enabled ? 'Enabled' : 'Disabled';
            statusSpan.style.color = data.enabled ? '#28a745' : '#dc3545';
        }
    } catch (err) {
        alert('Error toggling anti-AFK: ' + err.message);
    }
});

// Toggle Auto Mining
document.getElementById('automining-toggle').addEventListener('change', async (e) => {
    try {
        const response = await fetch(`/api/bot/${botId}/automining?` + new Date().getTime(), {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (data.success) {
            const statusSpan = document.getElementById('automining-status');
            statusSpan.textContent = data.enabled ? 'Enabled' : 'Disabled';
            statusSpan.style.color = data.enabled ? '#28a745' : '#dc3545';
        }
    } catch (err) {
        alert('Error toggling auto-mining: ' + err.message);
    }
});

// Toggle Auto Attack
document.getElementById('autoattack-toggle').addEventListener('change', async (e) => {
    try {
        const interval = parseFloat(document.getElementById('attack-interval').value);
        
        const response = await fetch(`/api/bot/${botId}/autoattack?` + new Date().getTime(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ interval })
        });
        
        const data = await response.json();
        
        if (data.success) {
            const statusSpan = document.getElementById('autoattack-status');
            statusSpan.textContent = data.enabled ? 'Enabled' : 'Disabled';
            statusSpan.style.color = data.enabled ? '#28a745' : '#dc3545';
        }
    } catch (err) {
        alert('Error toggling auto-attack: ' + err.message);
    }
});

// Attack Interval Input - Auto-save
let attackIntervalTimeout = null;
document.getElementById('attack-interval').addEventListener('input', () => {
    if (attackIntervalTimeout) clearTimeout(attackIntervalTimeout);
    
    attackIntervalTimeout = setTimeout(async () => {
        const interval = parseFloat(document.getElementById('attack-interval').value);
        const isEnabled = document.getElementById('autoattack-toggle').checked;
        
        if (isEnabled) {
            try {
                await fetch(`/api/bot/${botId}/autoattack?` + new Date().getTime(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ interval, updateOnly: true })
                });
            } catch (err) {
                console.error('Error updating attack interval:', err);
            }
        }
    }, 1000);
});

// Login Command Auto-save
document.getElementById('login-command').addEventListener('input', () => {
    if (saveCommandTimeout) clearTimeout(saveCommandTimeout);
    
    saveCommandTimeout = setTimeout(async () => {
        const command = document.getElementById('login-command').value;
        
        try {
            await fetch(`/api/bot/${botId}/logincommand?` + new Date().getTime(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ command })
            });
        } catch (err) {
            console.error('Error saving login command:', err);
        }
    }, 1000);
});

// Delete Bot
document.getElementById('deleteBot').addEventListener('click', async () => {
    if (!confirm('Are you sure you want to stop and delete this bot? This action cannot be undone.')) {
        return;
    }
    
    try {
        const response = await fetch(`/api/bot/${botId}?` + new Date().getTime(), {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (data.success) {
            window.location.href = '/index.html';
        }
    } catch (err) {
        alert('Error deleting bot: ' + err.message);
    }
});

// Initial load and auto-refresh
loadBotData();
setInterval(loadBotData, 3000);