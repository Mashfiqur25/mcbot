const express = require('express');
const bodyParser = require('body-parser');
const mineflayer = require('mineflayer');
const { SocksClient } = require('socks');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const PASSWORD = 'admin123';
const PERSISTENCE_FILE = 'bot_persistence.json';

// In-memory storage
const authTokens = new Set();
const bots = new Map();
const proxies = [];
let botIdCounter = 1;

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Cache prevention headers
const noCacheHeaders = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
};

// Apply no-cache to all routes
app.use(noCacheHeaders);

// Root redirect - MUST be before authentication middleware
app.get('/', (req, res) => {
  const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
  if (token && authTokens.has(token)) {
    // Authenticated - redirect to index
    return res.redirect('/index.html');
  } else {
    // Not authenticated - redirect to login
    return res.redirect('/login.html');
  }
});

// Authentication middleware for static files
app.use((req, res, next) => {
  // Allow login page and styles without auth
  if (req.path === '/login.html' || req.path === '/styles.css') {
    return next();
  }
  
  // Check auth for protected files
  if (req.path.endsWith('.html') || req.path.endsWith('.js')) {
    const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
    if (!token || !authTokens.has(token)) {
      // Redirect to login page
      return res.redirect('/login.html');
    }
  }
  
  next();
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Authentication middleware for API
const requireAuth = (req, res, next) => {
  const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
  if (!token || !authTokens.has(token)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// API Routes
app.post('/api/login', (req, res) => {
  const { password } = req.body;
  if (password === PASSWORD) {
    const token = crypto.randomBytes(32).toString('hex');
    authTokens.add(token);
    res.json({ success: true, token });
  } else {
    res.status(401).json({ success: false, error: 'Invalid password' });
  }
});

app.post('/api/logout', (req, res) => {
  const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
  if (token) authTokens.delete(token);
  res.json({ success: true });
});

app.get('/api/check-auth', (req, res) => {
  const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
  res.json({ authenticated: token && authTokens.has(token) });
});

// Proxy Management
app.post('/api/proxy/add', requireAuth, async (req, res) => {
  try {
    const { host, port, username, password } = req.body;
    console.log(`[API] Adding proxy: ${host}:${port}`);
    
    const proxy = { 
      host, 
      port: parseInt(port), 
      username: username || '', 
      password: password || '', 
      status: 'checking' 
    };
    proxies.push(proxy);
    
    // Check proxy status
    checkProxyStatus(proxies.length - 1);
    savePersistence();
    
    console.log(`[SUCCESS] Proxy added: ${host}:${port}`);
    res.json({ success: true, index: proxies.length - 1 });
  } catch (err) {
    console.error('[ERROR] Failed to add proxy:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/proxy/list', requireAuth, (req, res) => {
  res.json({ proxies });
});

app.post('/api/proxy/check/:index', requireAuth, async (req, res) => {
  const index = parseInt(req.params.index);
  if (index >= 0 && index < proxies.length) {
    await checkProxyStatus(index);
    res.json({ success: true, status: proxies[index].status });
  } else {
    res.status(404).json({ error: 'Proxy not found' });
  }
});

app.post('/api/proxy/check-all', requireAuth, async (req, res) => {
  for (let i = 0; i < proxies.length; i++) {
    await checkProxyStatus(i);
  }
  res.json({ success: true });
});

app.delete('/api/proxy/:index', requireAuth, (req, res) => {
  const index = parseInt(req.params.index);
  if (index >= 0 && index < proxies.length) {
    proxies.splice(index, 1);
    savePersistence();
    res.json({ success: true });
  } else {
    res.status(404).json({ error: 'Proxy not found' });
  }
});

async function checkProxyStatus(index) {
  proxies[index].status = 'checking';
  try {
    const options = {
      proxy: {
        host: proxies[index].host,
        port: proxies[index].port,
        type: 5,
        userId: proxies[index].username,
        password: proxies[index].password
      },
      command: 'connect',
      destination: { host: 'google.com', port: 80 },
      timeout: 10000
    };
    
    await SocksClient.createConnection(options);
    proxies[index].status = 'live';
  } catch (err) {
    proxies[index].status = 'dead';
  }
}

// Bot Management
app.post('/api/bot/create', requireAuth, (req, res) => {
  try {
    const { username, host, port, version, useProxy, proxyIndex, loginCommand } = req.body;
    
    console.log(`[API] Creating bot: ${username} -> ${host}:${port}`);
    
    const botId = botIdCounter++;
    const botConfig = {
      id: botId,
      username,
      host,
      port: parseInt(port) || 25565,
      version,
      useProxy: useProxy === true || useProxy === 'true',
      proxyIndex: parseInt(proxyIndex) || 0,
      loginCommand: loginCommand || '',
      antiAFK: true,
      status: 'Connecting...',
      chatHistory: [],
      startTime: Date.now(),
      reconnecting: false,
      loginCommandExecuted: false
    };
    
    bots.set(botId, botConfig);
    createBot(botId);
    savePersistence();
    
    console.log(`[SUCCESS] Bot created with ID: ${botId}`);
    res.json({ success: true, id: botId });
  } catch (err) {
    console.error('[ERROR] Failed to create bot:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/sessions', requireAuth, (req, res) => {
  const sessions = Array.from(bots.values()).map(bot => ({
    id: bot.id,
    username: bot.username,
    host: bot.host,
    port: bot.port,
    status: bot.status,
    uptime: Date.now() - bot.startTime,
    connectionType: bot.useProxy ? 'proxy' : 'direct',
    proxyInfo: bot.useProxy && proxies[bot.proxyIndex] ? 
      `${proxies[bot.proxyIndex].host}:${proxies[bot.proxyIndex].port}` : null
  }));
  res.json({ sessions });
});

app.get('/api/bot/:id', requireAuth, (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  res.json({
    id: bot.id,
    username: bot.username,
    host: bot.host,
    port: bot.port,
    status: bot.status,
    uptime: Date.now() - bot.startTime,
    connectionType: bot.useProxy ? 'proxy' : 'direct',
    proxyInfo: bot.useProxy && proxies[bot.proxyIndex] ? 
      `${proxies[bot.proxyIndex].host}:${proxies[bot.proxyIndex].port}` : null,
    chatHistory: bot.chatHistory,
    antiAFK: bot.antiAFK,
    loginCommand: bot.loginCommand
  });
});

app.post('/api/bot/:id/chat', requireAuth, (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  const { message } = req.body;
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  if (!bot.instance || !bot.loggedIn) {
    return res.status(400).json({ error: 'Bot not logged in yet' });
  }
  
  try {
    bot.instance.chat(message);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/bot/:id/antiafk', requireAuth, (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  bot.antiAFK = !bot.antiAFK;
  
  if (bot.antiAFK && bot.instance && bot.instance.entity) {
    startAntiAFK(botId);
  } else if (!bot.antiAFK && bot.antiAFKInterval) {
    clearInterval(bot.antiAFKInterval);
    bot.antiAFKInterval = null;
  }
  
  savePersistence();
  res.json({ success: true, enabled: bot.antiAFK });
});

app.post('/api/bot/:id/logincommand', requireAuth, (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  const { command } = req.body;
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  bot.loginCommand = command || '';
  savePersistence();
  res.json({ success: true });
});

app.delete('/api/bot/:id', requireAuth, (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  console.log(`[API] Deleting bot: ${bot.username} (ID: ${botId})`);
  
  // Mark bot as deleted to prevent error handlers from triggering
  bot.deleted = true;
  
  // Clean up bot instance safely
  if (bot.instance) {
    try {
      // Remove all listeners first to prevent any callbacks
      bot.instance.removeAllListeners();
      // End the connection gracefully
      bot.instance.end();
    } catch (err) {
      // Ignore any errors during cleanup
      console.log(`[LOG] Bot cleanup error (ignored): ${err.message}`);
    }
  }
  
  // Clear all intervals and timeouts
  if (bot.antiAFKInterval) {
    clearInterval(bot.antiAFKInterval);
    bot.antiAFKInterval = null;
  }
  if (bot.reconnectTimeout) {
    clearTimeout(bot.reconnectTimeout);
    bot.reconnectTimeout = null;
  }
  
  // Remove from bots map
  bots.delete(botId);
  savePersistence();
  
  console.log(`[SUCCESS] Bot deleted: ${bot.username} (ID: ${botId})`);
  res.json({ success: true });
});

// Bot creation and management
function createBot(botId) {
  const bot = bots.get(botId);
  if (!bot) return;
  
  bot.reconnecting = false;
  bot.loginCommandExecuted = false;
  
  const botOptions = {
    host: bot.host,
    port: bot.port,
    username: bot.username,
    version: bot.version,
    profileKeys: false,
    hideErrors: true
  };
  
  if (bot.useProxy && proxies[bot.proxyIndex]) {
    const proxy = proxies[bot.proxyIndex];
    botOptions.connect = (client) => {
      SocksClient.createConnection({
        proxy: {
          host: proxy.host,
          port: proxy.port,
          type: 5,
          userId: proxy.username,
          password: proxy.password
        },
        command: 'connect',
        destination: { host: bot.host, port: bot.port },
        timeout: 15000
      }).then(info => {
        client.setSocket(info.socket);
        client.emit('connect');
      }).catch(err => {
        if (bots.has(botId) && !bot.deleted) {
          addChatMessage(botId, `⚠ Proxy error: ${err.message}`, 'error');
          scheduleReconnect(botId);
        }
      });
    };
  }
  
  try {
    const botInstance = mineflayer.createBot(botOptions);
    bot.instance = botInstance;
    bot.loggedIn = false;
    bot.deleted = false;
    
    // CRITICAL: Add error handler FIRST before any other event handlers
    // This prevents unhandled error crashes
    botInstance.on('error', (err) => {
      if (bot.deleted || !bots.has(botId)) {
        // Bot was deleted, ignore all errors silently
        return;
      }
      // Log error but don't crash
      console.log(`[BOT ERROR] ${bot.username}: ${err.message}`);
      addChatMessage(botId, `⚠ ${err.message}`, 'error');
      bot.status = `⚠ ${err.message}`;
      scheduleReconnect(botId);
    });
    
    const loginTimeout = setTimeout(() => {
      if (bot.deleted || !bots.has(botId)) return;
      addChatMessage(botId, '⚠ Connection timeout', 'error');
      scheduleReconnect(botId);
    }, 15000);
    
    botInstance.once('login', () => {
      if (bot.deleted || !bots.has(botId)) return;
      clearTimeout(loginTimeout);
      bot.loggedIn = true;
      bot.status = '✓ Logged in - Chat enabled';
      addChatMessage(botId, '✓ Logged in - Chat enabled', 'success');
      
      if (bot.loginCommand && !bot.loginCommandExecuted) {
        setTimeout(() => {
          if (bot.deleted || !bots.has(botId)) return;
          if (bot.instance && bot.loggedIn) {
            try {
              bot.instance.chat(bot.loginCommand);
              addChatMessage(botId, `✓ Executed login command: ${bot.loginCommand}`, 'success');
              bot.loginCommandExecuted = true;
            } catch (err) {
              // Ignore command errors
            }
          }
        }, 1000);
      }
    });
    
    botInstance.once('spawn', () => {
      if (bot.deleted || !bots.has(botId)) return;
      bot.status = '✓ Spawned in game - Ready!';
      addChatMessage(botId, '✓ Spawned in game - Ready!', 'success');
      
      if (bot.antiAFK) {
        startAntiAFK(botId);
      }
    });
    
    botInstance.on('message', (message) => {
      if (bot.deleted || !bots.has(botId)) return;
      try {
        addChatMessage(botId, message.toString(), 'chat');
      } catch (err) {
        // Ignore message errors
      }
    });
    
    botInstance.on('kicked', (reason) => {
      if (bot.deleted || !bots.has(botId)) return;
      try {
        const kickMsg = typeof reason === 'string' ? reason : JSON.stringify(reason);
        addChatMessage(botId, `✗ Kicked: ${kickMsg}`, 'error');
        bot.status = `✗ Kicked: ${kickMsg}`;
        scheduleReconnect(botId);
      } catch (err) {
        // Ignore kick handling errors
      }
    });
    
    botInstance.on('end', () => {
      if (bot.deleted || !bots.has(botId)) return;
      if (!bot.reconnecting) {
        scheduleReconnect(botId);
      }
    });
    
  } catch (err) {
    if (bot.deleted || !bots.has(botId)) return;
    console.log(`[BOT CREATE ERROR] ${bot.username}: ${err.message}`);
    addChatMessage(botId, `⚠ ${err.message}`, 'error');
    bot.status = `⚠ ${err.message}`;
    scheduleReconnect(botId);
  }
}

function scheduleReconnect(botId) {
  const bot = bots.get(botId);
  if (!bot || bot.reconnecting || bot.deleted) return;
  
  bot.reconnecting = true;
  bot.loggedIn = false;
  
  if (bot.instance) {
    try {
      bot.instance.removeAllListeners();
    } catch (err) {
      // Ignore cleanup errors
    }
  }
  if (bot.antiAFKInterval) {
    clearInterval(bot.antiAFKInterval);
    bot.antiAFKInterval = null;
  }
  
  let countdown = 5;
  const countdownMsg = { text: '', type: 'error', timestamp: Date.now() };
  
  const countdownInterval = setInterval(() => {
    if (bot.deleted || !bots.has(botId)) {
      clearInterval(countdownInterval);
      return;
    }
    
    countdownMsg.text = `⟳ Reconnecting in ${countdown} seconds...`;
    countdownMsg.timestamp = Date.now();
    
    if (bot.chatHistory.length > 0 && bot.chatHistory[bot.chatHistory.length - 1].text.startsWith('⟳')) {
      bot.chatHistory[bot.chatHistory.length - 1] = { ...countdownMsg };
    } else {
      bot.chatHistory.push({ ...countdownMsg });
    }
    
    bot.status = countdownMsg.text;
    countdown--;
    
    if (countdown < 0) {
      clearInterval(countdownInterval);
      if (!bot.deleted && bots.has(botId)) {
        createBot(botId);
      }
    }
  }, 1000);
  
  bot.reconnectTimeout = countdownInterval;
}

function startAntiAFK(botId) {
  const bot = bots.get(botId);
  if (!bot || !bot.instance || !bot.instance.entity) return;
  
  if (bot.antiAFKInterval) clearInterval(bot.antiAFKInterval);
  
  let actionIndex = 0;
  const actions = ['jump', 'look', 'forward', 'sneak', 'sprint', 'swing'];
  
  bot.antiAFKInterval = setInterval(() => {
    if (!bot.instance || !bot.instance.entity) {
      clearInterval(bot.antiAFKInterval);
      return;
    }
    
    const action = actions[actionIndex % actions.length];
    
    try {
      switch (action) {
        case 'jump':
          bot.instance.setControlState('jump', true);
          setTimeout(() => bot.instance?.setControlState('jump', false), 100);
          break;
        case 'look':
          bot.instance.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * Math.PI);
          break;
        case 'forward':
          bot.instance.setControlState('forward', true);
          setTimeout(() => bot.instance?.setControlState('forward', false), 200);
          break;
        case 'sneak':
          bot.instance.setControlState('sneak', true);
          setTimeout(() => bot.instance?.setControlState('sneak', false), 300);
          break;
        case 'sprint':
          bot.instance.setControlState('sprint', true);
          setTimeout(() => bot.instance?.setControlState('sprint', false), 200);
          break;
        case 'swing':
          if (Math.random() > 0.3) bot.instance.swingArm();
          break;
      }
    } catch (err) {
      // Ignore errors
    }
    
    actionIndex++;
  }, 2000);
}

function addChatMessage(botId, text, type = 'chat') {
  const bot = bots.get(botId);
  if (!bot) return;
  
  bot.chatHistory.push({
    text,
    type,
    timestamp: Date.now()
  });
  
  if (bot.chatHistory.length > 50) {
    bot.chatHistory.shift();
  }
}

// Persistence / Logging System
function savePersistence() {
  try {
    const data = {
      timestamp: new Date().toISOString(),
      proxies: proxies.map(p => ({
        host: p.host,
        port: p.port,
        username: p.username,
        password: p.password,
        status: 'unchecked'
      })),
      bots: Array.from(bots.values()).map(bot => ({
        username: bot.username,
        host: bot.host,
        port: bot.port,
        version: bot.version,
        useProxy: bot.useProxy,
        proxyIndex: bot.proxyIndex,
        loginCommand: bot.loginCommand,
        antiAFK: bot.antiAFK
      }))
    };
    
    fs.writeFileSync(PERSISTENCE_FILE, JSON.stringify(data, null, 2));
    console.log(`[LOG] Saved state: ${data.bots.length} bots, ${data.proxies.length} proxies`);
  } catch (err) {
    console.error('[ERROR] Failed to save persistence:', err);
  }
}

function loadPersistence() {
  if (!fs.existsSync(PERSISTENCE_FILE)) {
    console.log('[LOG] No previous session found. Starting fresh.');
    return;
  }
  
  try {
    const data = JSON.parse(fs.readFileSync(PERSISTENCE_FILE, 'utf8'));
    console.log(`[LOG] Loading previous session from ${data.timestamp}`);
    
    // Restore proxies
    if (data.proxies && data.proxies.length > 0) {
      data.proxies.forEach(proxy => {
        proxies.push(proxy);
        console.log(`[LOG] Restored proxy: ${proxy.host}:${proxy.port}`);
      });
      
      // Check all proxies after restore
      proxies.forEach((_, index) => checkProxyStatus(index));
      console.log(`[LOG] Checking ${proxies.length} restored proxies...`);
    }
    
    // Restore bots after a delay
    if (data.bots && data.bots.length > 0) {
      setTimeout(() => {
        console.log(`[LOG] Restoring ${data.bots.length} bots...`);
        data.bots.forEach(botData => {
          const botId = botIdCounter++;
          const botConfig = {
            id: botId,
            ...botData,
            status: 'Connecting...',
            chatHistory: [{ 
              text: '🔄 Restored from previous session - Reconnecting...', 
              type: 'success', 
              timestamp: Date.now() 
            }],
            startTime: Date.now(),
            reconnecting: false,
            loginCommandExecuted: false
          };
          
          bots.set(botId, botConfig);
          console.log(`[LOG] Restoring bot: ${botData.username} -> ${botData.host}:${botData.port}`);
          createBot(botId);
        });
        console.log(`[LOG] All bots restored and reconnecting...`);
      }, 2000);
    } else {
      console.log('[LOG] No bots to restore.');
    }
  } catch (err) {
    console.error('[ERROR] Failed to load persistence:', err);
  }
}

setInterval(savePersistence, 30000);
setInterval(() => {
  proxies.forEach((_, index) => checkProxyStatus(index));
}, 60000);

// Global error handlers to prevent ANY crashes
process.on('uncaughtException', (err) => {
  console.error('[CRITICAL ERROR] Uncaught Exception:', err.message);
  console.error('Stack:', err.stack);
  // Don't exit, keep server running
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL ERROR] Unhandled Rejection at:', promise);
  console.error('Reason:', reason);
  // Don't exit, keep server running
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('='.repeat(50));
  console.log(`[SERVER] Minecraft Bot Manager starting...`);
  console.log(`[SERVER] Running on http://localhost:${PORT}`);
  console.log(`[SERVER] Login password: ${PASSWORD}`);
  console.log('='.repeat(50));
  loadPersistence();
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[ERROR] Port ${PORT} is already in use`);
    process.exit(1);
  }
});