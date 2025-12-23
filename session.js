// Get bot ID from URL
const urlParams = new URLSearchParams(window.location.search);
const botId = urlParams.get('id');

if (!botId) {
    window.location.href = '/';
}

// Logout functionality
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login.html';
});

// Load bot session details
async function loadBotDetails() {
    try {
        const response = await fetch(`/api/bot/${botId}`);
        const data = await response.json();
        
        if (!data.success) {
            window.location.href = '/';
            return;
        }
        
        // Update bot info
        document.getElementById('botUsername').textContent = data.username;
        document.getElementById('botUptime').textContent = `Uptime: ${formatUptime(data.uptime)}`;
        
        // Update status with styling
        const statusElement = document.getElementById('botStatus');
        statusElement.textContent = data.status;
        statusElement.className = 'bot-status';
        
        if (data.status.toLowerCase().includes('connected')) {
            statusElement.classList.add('status-connected');
        } else if (data.status.toLowerCase().includes('disconnected')) {
            statusElement.classList.add('status-disconnected');
        } else if (data.status.toLowerCase().includes('reconnect')) {
            statusElement.classList.add('status-reconnecting');
        } else {
            statusElement.classList.add('status-error');
        }
        
        // Update chat history
        const chatDisplay = document.getElementById('chatDisplay');
        if (data.chatHistory && data.chatHistory.length > 0) {
            chatDisplay.innerHTML = data.chatHistory.map(msg => {
                const timestamp = new Date(msg.timestamp).toLocaleTimeString();
                if (msg.type === 'status') {
                    return `<div class="chat-status"><span class="chat-timestamp">${timestamp}</span>${escapeHtml(msg.message)}</div>`;
                } else {
                    return `<div class="chat-message"><span class="chat-timestamp">${timestamp}</span>${escapeHtml(msg.message)}</div>`;
                }
            }).join('');
            
            // Auto scroll to bottom
            chatDisplay.scrollTop = chatDisplay.scrollHeight;
        } else {
            chatDisplay.innerHTML = '<p class="text-muted">Waiting for messages...</p>';
        }
        
        // Update anti-AFK status
        const antiAfkToggle = document.getElementById('antiAfkToggle');
        const antiAfkStatus = document.getElementById('antiAfkStatus');
        antiAfkToggle.checked = data.antiAFK;
        antiAfkStatus.textContent = data.antiAFK ? 'Enabled' : 'Disabled';
        antiAfkStatus.style.color = data.antiAFK ? '#28a745' : '#6c757d';
        
    } catch (err) {
        console.error('Failed to load bot details:', err);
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

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Send chat message
document.getElementById('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const chatInput = document.getElementById('chatInput');
    const message = chatInput.value.trim();
    
    if (!message) return;
    
    try {
        const response = await fetch(`/api/bot/${botId}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        
        const data = await response.json();
        
        if (data.success) {
            chatInput.value = '';
            loadBotDetails(); // Refresh to show sent message
        } else {
            alert(`Failed to send message: ${data.message}`);
        }
    } catch (err) {
        alert(`Error: ${err.message}`);
    }
});

// Toggle anti-AFK
document.getElementById('antiAfkToggle').addEventListener('change', async (e) => {
    const enabled = e.target.checked;
    const antiAfkStatus = document.getElementById('antiAfkStatus');
    
    try {
        const response = await fetch(`/api/bot/${botId}/antiafk`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled })
        });
        
        const data = await response.json();
        
        if (data.success) {
            antiAfkStatus.textContent = enabled ? 'Enabled' : 'Disabled';
            antiAfkStatus.style.color = enabled ? '#28a745' : '#6c757d';
        } else {
            alert(`Failed to toggle anti-AFK: ${data.message}`);
            e.target.checked = !enabled;
        }
    } catch (err) {
        alert(`Error: ${err.message}`);
        e.target.checked = !enabled;
    }
});

// Delete bot
document.getElementById('deleteBotBtn').addEventListener('click', async () => {
    if (!confirm('Are you sure you want to stop and delete this bot?')) {
        return;
    }
    
    try {
        const response = await fetch(`/api/bot/${botId}`, {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert('Bot stopped and deleted successfully');
            window.location.href = '/';
        } else {
            alert(`Failed to delete bot: ${data.message}`);
        }
    } catch (err) {
        alert(`Error: ${err.message}`);
    }
});

// Handle Enter key in textarea (Shift+Enter for new line, Enter to send)
document.getElementById('chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        document.getElementById('chatForm').dispatchEvent(new Event('submit'));
    }
});

// Initial load
loadBotDetails();

// Refresh bot details every 2 seconds
setInterval(loadBotDetails, 2000);