// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const bodyParser = require('body-parser');
const mineflayer = require('mineflayer');
const { SocksClient } = require('socks');
const crypto = require('crypto');
const path = require('path');
const mysql = require('mysql2/promise');

const app = express();
const PORT = process.env.PORT || 3000;
const PASSWORD = 'admin123';

// MySQL Database Configuration
const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'minecraft_bot_manager',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

let dbPool;

// In-memory storage
const authTokens = new Set();
const bots = new Map();
const proxies = [];
let botIdCounter = 1;

// Initialize Database Connection
async function initDatabase() {
  try {
    const connection = await mysql.createConnection({
      host: DB_CONFIG.host,
      port: DB_CONFIG.port,
      user: DB_CONFIG.user,
      password: DB_CONFIG.password
    });
    
    await connection.query(`CREATE DATABASE IF NOT EXISTS ${DB_CONFIG.database}`);
    await connection.end();
    
    dbPool = mysql.createPool(DB_CONFIG);
    await createTables();
    
    console.log('[DATABASE] Connected to MySQL successfully');
    console.log(`[DATABASE] Using database: ${DB_CONFIG.database}`);
    console.log(`[DATABASE] Host: ${DB_CONFIG.host}:${DB_CONFIG.port}`);
  } catch (err) {
    console.error('[DATABASE ERROR] Failed to connect to MySQL:', err.message);
    console.error('[DATABASE ERROR] Please ensure MySQL is running and credentials are correct');
    process.exit(1);
  }
}

// Create Database Tables
async function createTables() {
  const createProxiesTable = `
    CREATE TABLE IF NOT EXISTS proxies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      host VARCHAR(255) NOT NULL,
      port INT NOT NULL,
      username VARCHAR(255),
      password VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `;
  
  const createBotsTable = `
    CREATE TABLE IF NOT EXISTS bots (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(255) NOT NULL,
      host VARCHAR(255) NOT NULL,
      port INT NOT NULL,
      version VARCHAR(50) NOT NULL,
      use_proxy BOOLEAN DEFAULT FALSE,
      proxy_index INT DEFAULT 0,
      login_command TEXT,
      anti_afk BOOLEAN DEFAULT TRUE,
      auto_mining BOOLEAN DEFAULT FALSE,
      auto_attack BOOLEAN DEFAULT FALSE,
      attack_interval DECIMAL(4,2) DEFAULT 1.0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `;
  
  await dbPool.query(createProxiesTable);
  await dbPool.query(createBotsTable);
  
  console.log('[DATABASE] Tables created/verified successfully');
}

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

const noCacheHeaders = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
};

app.use(noCacheHeaders);

app.get('/', (req, res) => {
  const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
  if (token && authTokens.has(token)) {
    return res.redirect('/index.html');
  } else {
    return res.redirect('/login.html');
  }
});

app.use((req, res, next) => {
  if (req.path === '/login.html' || req.path === '/styles.css') {
    return next();
  }
  
  if (req.path.endsWith('.html') || req.path.endsWith('.js')) {
    const token = req.headers.cookie?.split('auth_token=')[1]?.split(';')[0];
    if (!token || !authTokens.has(token)) {
      return res.redirect('/login.html');
    }
  }
  
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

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
    
    checkProxyStatus(proxies.length - 1);
    await savePersistence();
    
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

app.delete('/api/proxy/:index', requireAuth, async (req, res) => {
  const index = parseInt(req.params.index);
  if (index >= 0 && index < proxies.length) {
    proxies.splice(index, 1);
    await savePersistence();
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
app.post('/api/bot/create', requireAuth, async (req, res) => {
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
      autoMining: false,
      autoAttack: false,
      attackInterval: 1.0,
      status: 'Connecting...',
      chatHistory: [],
      startTime: Date.now(),
      reconnecting: false,
      loginCommandExecuted: false
    };
    
    bots.set(botId, botConfig);
    createBot(botId);
    await savePersistence();
    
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
    autoMining: bot.autoMining,
    autoAttack: bot.autoAttack,
    attackInterval: bot.attackInterval,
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

app.post('/api/bot/:id/antiafk', requireAuth, async (req, res) => {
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
  
  await savePersistence();
  res.json({ success: true, enabled: bot.antiAFK });
});

app.post('/api/bot/:id/automining', requireAuth, async (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  bot.autoMining = !bot.autoMining;
  
  if (bot.autoMining && bot.instance && bot.instance.entity) {
    startAutoMining(botId);
  } else if (!bot.autoMining && bot.autoMiningInterval) {
    clearInterval(bot.autoMiningInterval);
    bot.autoMiningInterval = null;
    addChatMessage(botId, '⛏️ Auto-mining disabled', 'success');
    console.log(`[AUTO-MINING] Stopped for bot: ${bot.username}`);
  }
  
  await savePersistence();
  res.json({ success: true, enabled: bot.autoMining });
});

app.post('/api/bot/:id/autoattack', requireAuth, async (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  const { interval, updateOnly } = req.body;
  
  if (interval !== undefined) {
    bot.attackInterval = parseFloat(interval);
  }
  
  if (updateOnly) {
    if (bot.autoAttack) {
      if (bot.autoAttackInterval) {
        clearInterval(bot.autoAttackInterval);
        bot.autoAttackInterval = null;
      }
      startAutoAttack(botId);
    }
    await savePersistence();
    return res.json({ success: true, enabled: bot.autoAttack });
  }
  
  bot.autoAttack = !bot.autoAttack;
  
  if (bot.autoAttack && bot.instance && bot.instance.entity) {
    startAutoAttack(botId);
  } else if (!bot.autoAttack && bot.autoAttackInterval) {
    clearInterval(bot.autoAttackInterval);
    bot.autoAttackInterval = null;
    addChatMessage(botId, '⚔️ Auto-attack disabled', 'success');
    console.log(`[AUTO-ATTACK] Stopped for bot: ${bot.username}`);
  }
  
  await savePersistence();
  res.json({ success: true, enabled: bot.autoAttack });
});

app.post('/api/bot/:id/logincommand', requireAuth, async (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  const { command } = req.body;
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  bot.loginCommand = command || '';
  await savePersistence();
  res.json({ success: true });
});

app.delete('/api/bot/:id', requireAuth, async (req, res) => {
  const botId = parseInt(req.params.id);
  const bot = bots.get(botId);
  
  if (!bot) {
    return res.status(404).json({ error: 'Bot not found' });
  }
  
  console.log(`[API] Deleting bot: ${bot.username} (ID: ${botId}, Instance: ${bot.instanceId || 'none'})`);
  
  // CRITICAL: Mark as deleted FIRST to stop all event handlers
  bot.deleted = true;
  bot.reconnecting = false;
  
  // Stop reconnection countdown immediately
  if (bot.reconnectTimeout) {
    console.log(`[BOT] Stopping reconnect timeout for ${bot.username}`);
    clearInterval(bot.reconnectTimeout);
    clearTimeout(bot.reconnectTimeout);
    bot.reconnectTimeout = null;
  }
  
  // Clear all feature intervals
  if (bot.antiAFKInterval) {
    console.log(`[BOT] Stopping Anti-AFK for ${bot.username}`);
    clearInterval(bot.antiAFKInterval);
    bot.antiAFKInterval = null;
  }
  if (bot.autoMiningInterval) {
    console.log(`[BOT] Stopping Auto-Mining for ${bot.username}`);
    clearInterval(bot.autoMiningInterval);
    bot.autoMiningInterval = null;
  }
  if (bot.autoAttackInterval) {
    console.log(`[BOT] Stopping Auto-Attack for ${bot.username}`);
    clearInterval(bot.autoAttackInterval);
    bot.autoAttackInterval = null;
  }
  
  // CRITICAL: Properly end the Minecraft connection
  if (bot.instance) {
    try {
      console.log(`[BOT] Ending Minecraft connection for ${bot.username}`);
      
      // Remove all event listeners to prevent any callbacks
      bot.instance.removeAllListeners();
      
      // Send quit packet and close connection
      bot.instance.quit();
      
      // Force end connection after a short delay
      setTimeout(() => {
        try {
          if (bot.instance) {
            bot.instance.end();
            bot.instance = null;
          }
        } catch (err) {
          console.log(`[BOT] Force end error (ignored): ${err.message}`);
        }
      }, 500);
      
    } catch (err) {
      console.log(`[BOT] Error ending connection (ignored): ${err.message}`);
      // Force end even if quit fails
      try {
        bot.instance.end();
      } catch (e) {}
      bot.instance = null;
    }
  }
  
  // Remove from bots map
  bots.delete(botId);
  
  // Save to database (removes bot from database)
  await savePersistence();
  
  console.log(`[SUCCESS] Bot ${bot.username} (ID: ${botId}) completely deleted and disconnected`);
  res.json({ success: true });
});

// Bot creation and management functions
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
    
    botInstance.on('error', (err) => {
      if (bot.deleted || !bots.has(botId)) return;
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
            } catch (err) {}
          }
        }, 1000);
      }
    });
    
    botInstance.once('spawn', () => {
      if (bot.deleted || !bots.has(botId)) return;
      bot.status = '✓ Spawned in game - Ready!';
      addChatMessage(botId, '✓ Spawned in game - Ready!', 'success');
      
      if (bot.antiAFK) startAntiAFK(botId);
      if (bot.autoMining) startAutoMining(botId);
      if (bot.autoAttack) startAutoAttack(botId);
    });
    
    botInstance.on('message', (message) => {
      if (bot.deleted || !bots.has(botId)) return;
      try {
        // Extract message text
        const messageText = message.toString();
        
        // Try to extract username from message format
        // Minecraft chat formats: "<username> text" or "username: text" or "[username] text"
        let username = null;
        let cleanMessage = messageText;
        
        // Pattern 1: <username> message
        const pattern1 = /^<([^>]+)>\s*(.*)$/;
        const match1 = messageText.match(pattern1);
        if (match1) {
          username = match1[1];
          cleanMessage = match1[2];
        } else {
          // Pattern 2: [username] message
          const pattern2 = /^\[([^\]]+)\]\s*(.*)$/;
          const match2 = messageText.match(pattern2);
          if (match2) {
            username = match2[1];
            cleanMessage = match2[2];
          } else {
            // Pattern 3: username: message
            const pattern3 = /^([^:]+):\s*(.*)$/;
            const match3 = messageText.match(pattern3);
            if (match3 && !match3[1].includes(' ') && match3[1].length < 20) {
              username = match3[1];
              cleanMessage = match3[2];
            }
          }
        }
        
        addChatMessage(botId, messageText, 'chat', username);
      } catch (err) {}
    });
    
    botInstance.on('kicked', (reason) => {
      if (bot.deleted || !bots.has(botId)) return;
      try {
        const kickMsg = typeof reason === 'string' ? reason : JSON.stringify(reason);
        addChatMessage(botId, `✗ Kicked: ${kickMsg}`, 'error');
        bot.status = `✗ Kicked: ${kickMsg}`;
        scheduleReconnect(botId);
      } catch (err) {}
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
  if (!bot || bot.reconnecting || bot.deleted) {
    if (bot && bot.deleted) {
      console.log(`[BOT] Not reconnecting ${bot.username} - bot is deleted`);
    }
    return;
  }
  
  console.log(`[BOT] Scheduling reconnect for ${bot.username}`);
  bot.reconnecting = true;
  bot.loggedIn = false;
  
  // Clean up existing instance
  if (bot.instance) {
    try {
      console.log(`[BOT] Cleaning up old instance for ${bot.username}`);
      bot.instance.removeAllListeners();
      bot.instance.end();
      bot.instance = null;
    } catch (err) {
      console.log(`[BOT] Error cleaning up instance: ${err.message}`);
    }
  }
  
  // Clear all feature intervals
  if (bot.antiAFKInterval) {
    clearInterval(bot.antiAFKInterval);
    bot.antiAFKInterval = null;
  }
  if (bot.autoMiningInterval) {
    clearInterval(bot.autoMiningInterval);
    bot.autoMiningInterval = null;
  }
  if (bot.autoAttackInterval) {
    clearInterval(bot.autoAttackInterval);
    bot.autoAttackInterval = null;
  }
  
  // Clear any existing reconnect timeout
  if (bot.reconnectTimeout) {
    clearInterval(bot.reconnectTimeout);
    bot.reconnectTimeout = null;
  }
  
  let countdown = 5;
  const countdownMsg = { text: '', type: 'error', timestamp: Date.now() };
  
  const countdownInterval = setInterval(() => {
    // Double-check bot still exists and isn't deleted
    if (bot.deleted || !bots.has(botId)) {
      console.log(`[BOT] Stopping reconnect countdown - bot deleted`);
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
      bot.reconnectTimeout = null;
      
      // Final check before creating new bot
      if (!bot.deleted && bots.has(botId)) {
        console.log(`[BOT] Countdown complete, creating new instance for ${bot.username}`);
        createBot(botId);
      } else {
        console.log(`[BOT] Not creating bot - was deleted during countdown`);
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
    } catch (err) {}
    
    actionIndex++;
  }, 2000);
}

function startAutoMining(botId) {
  const bot = bots.get(botId);
  if (!bot || !bot.instance || !bot.instance.entity) return;
  
  if (bot.autoMiningInterval) clearInterval(bot.autoMiningInterval);
  
  console.log(`[AUTO-MINING] Started for bot: ${bot.username}`);
  addChatMessage(botId, '⛏️ Auto-mining enabled - Holding left click', 'success');
  
  let digging = false;
  
  bot.autoMiningInterval = setInterval(() => {
    if (!bot.instance || !bot.instance.entity || bot.deleted) {
      clearInterval(bot.autoMiningInterval);
      return;
    }
    
    try {
      bot.instance.swingArm('right');
      
      if (!digging) {
        const block = bot.instance.blockAtCursor(5);
        if (block && block.name !== 'air') {
          digging = true;
          bot.instance.dig(block, false).then(() => {
            digging = false;
          }).catch(() => {
            digging = false;
          });
        }
      }
    } catch (err) {
      digging = false;
    }
  }, 100);
}

function startAutoAttack(botId) {
  const bot = bots.get(botId);
  if (!bot || !bot.instance || !bot.instance.entity) return;
  
  if (bot.autoAttackInterval) clearInterval(bot.autoAttackInterval);
  
  const intervalMs = (bot.attackInterval || 1.0) * 1000;
  console.log(`[AUTO-ATTACK] Started for bot: ${bot.username} (interval: ${bot.attackInterval}s)`);
  addChatMessage(botId, `⚔️ Auto-attack enabled - Attacking every ${bot.attackInterval}s`, 'success');
  
  bot.autoAttackInterval = setInterval(() => {
    if (!bot.instance || !bot.instance.entity || bot.deleted) {
      clearInterval(bot.autoAttackInterval);
      return;
    }
    
    try {
      const entity = bot.instance.nearestEntity((e) => {
        if (e === bot.instance.entity) return false;
        const isMob = e.type === 'mob' || e.type === 'player' || e.type === 'hostile' || e.type === 'animal';
        const distance = bot.instance.entity.position.distanceTo(e.position);
        return isMob && distance <= 4;
      });
      
      if (entity) {
        bot.instance.attack(entity);
        console.log(`[AUTO-ATTACK] ${bot.username} attacked ${entity.name || entity.username || 'entity'}`);
      }
    } catch (err) {}
  }, intervalMs);
}

function addChatMessage(botId, text, type = 'chat', username = null) {
  const bot = bots.get(botId);
  if (!bot) return;
  
  bot.chatHistory.push({
    text,
    type,
    username,
    timestamp: Date.now()
  });
  
  if (bot.chatHistory.length > 50) {
    bot.chatHistory.shift();
  }
}

// Database Persistence
async function savePersistence() {
  try {
    await dbPool.query('DELETE FROM proxies');
    
    if (proxies.length > 0) {
      const proxyValues = proxies.map(p => [p.host, p.port, p.username || '', p.password || '']);
      await dbPool.query(
        'INSERT INTO proxies (host, port, username, password) VALUES ?',
        [proxyValues]
      );
    }
    
    await dbPool.query('DELETE FROM bots');
    
    const botArray = Array.from(bots.values());
    if (botArray.length > 0) {
      const botValues = botArray.map(bot => [
        bot.username,
        bot.host,
        bot.port,
        bot.version,
        bot.useProxy ? 1 : 0,
        bot.proxyIndex,
        bot.loginCommand || '',
        bot.antiAFK ? 1 : 0,
        bot.autoMining ? 1 : 0,
        bot.autoAttack ? 1 : 0,
        bot.attackInterval
      ]);
      
      await dbPool.query(
        `INSERT INTO bots (username, host, port, version, use_proxy, proxy_index, 
         login_command, anti_afk, auto_mining, auto_attack, attack_interval) VALUES ?`,
        [botValues]
      );
    }
    
    console.log(`[DATABASE] Saved state: ${botArray.length} bots, ${proxies.length} proxies`);
  } catch (err) {
    console.error('[DATABASE ERROR] Failed to save persistence:', err.message);
  }
}

async function loadPersistence() {
  try {
    console.log('[DATABASE] Loading previous session...');
    
    const [proxyRows] = await dbPool.query('SELECT * FROM proxies ORDER BY id');
    
    if (proxyRows.length > 0) {
      proxyRows.forEach(row => {
        proxies.push({
          host: row.host,
          port: row.port,
          username: row.username,
          password: row.password,
          status: 'unchecked'
        });
        console.log(`[DATABASE] Restored proxy: ${row.host}:${row.port}`);
      });
      
      proxies.forEach((_, index) => checkProxyStatus(index));
      console.log(`[DATABASE] Checking ${proxies.length} restored proxies...`);
    }
    
    const [botRows] = await dbPool.query('SELECT * FROM bots ORDER BY id');
    
    if (botRows.length > 0) {
      setTimeout(() => {
        console.log(`[DATABASE] Restoring ${botRows.length} bots...`);
        botRows.forEach(row => {
          const botId = botIdCounter++;
          const botConfig = {
            id: botId,
            username: row.username,
            host: row.host,
            port: row.port,
            version: row.version,
            useProxy: row.use_proxy === 1,
            proxyIndex: row.proxy_index,
            loginCommand: row.login_command,
            antiAFK: row.anti_afk === 1,
            autoMining: row.auto_mining === 1,
            autoAttack: row.auto_attack === 1,
            attackInterval: parseFloat(row.attack_interval),
            status: 'Connecting...',
            chatHistory: [{ 
              text: '🔄 Restored from database - Reconnecting...', 
              type: 'success', 
              timestamp: Date.now() 
            }],
            startTime: Date.now(),
            reconnecting: false,
            loginCommandExecuted: false
          };
          
          bots.set(botId, botConfig);
          console.log(`[DATABASE] Restoring bot: ${row.username} -> ${row.host}:${row.port}`);
          createBot(botId);
        });
        console.log(`[DATABASE] All bots restored and reconnecting...`);
      }, 2000);
    } else {
      console.log('[DATABASE] No bots to restore.');
    }
    
    if (proxyRows.length === 0 && botRows.length === 0) {
      console.log('[DATABASE] No previous session found. Starting fresh.');
    }
  } catch (err) {
    console.error('[DATABASE ERROR] Failed to load persistence:', err.message);
  }
}

// Auto-save to database every 30 seconds
setInterval(() => {
  savePersistence();
}, 30000);

// Auto-check proxies every 60 seconds
setInterval(() => {
  proxies.forEach((_, index) => checkProxyStatus(index));
}, 60000);

// CRITICAL: Ghost bot cleanup - runs every 60 seconds
setInterval(() => {
  console.log(`[CLEANUP] Checking for ghost bots... (${bots.size} bots in memory)`);
  
  bots.forEach((bot, botId) => {
    // Check for bots that should be deleted
    if (bot.deleted) {
      console.log(`[CLEANUP] Found ghost bot ${bot.username} (ID: ${botId}) - removing`);
      
      // Force cleanup
      if (bot.instance) {
        try {
          bot.instance.removeAllListeners();
          bot.instance.quit();
          setTimeout(() => {
            try {
              bot.instance.end();
            } catch (err) {}
          }, 500);
        } catch (err) {}
      }
      
      // Clear all intervals
      if (bot.antiAFKInterval) clearInterval(bot.antiAFKInterval);
      if (bot.autoMiningInterval) clearInterval(bot.autoMiningInterval);
      if (bot.autoAttackInterval) clearInterval(bot.autoAttackInterval);
      if (bot.reconnectTimeout) clearInterval(bot.reconnectTimeout);
      
      // Remove from map
      bots.delete(botId);
    }
  });
}, 60000);

process.on('uncaughtException', (err) => {
  console.error('[CRITICAL ERROR] Uncaught Exception:', err.message);
  console.error('Stack:', err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL ERROR] Unhandled Rejection at:', promise);
  console.error('Reason:', reason);
});

async function startServer() {
  try {
    await initDatabase();
    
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
  } catch (err) {
    console.error('[ERROR] Failed to start server:', err);
    process.exit(1);
  }
}

startServer();