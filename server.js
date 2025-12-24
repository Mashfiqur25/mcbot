const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');
const mineflayer = require('mineflayer');
const { SocksClient } = require('socks');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

// Store for active bot sessions
const activeBots = new Map();
const botChatHistory = new Map();
const antiAFKStatus = new Map();

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use(session({
    secret: 'minecraft-bot-secret-key-change-this',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Login password (change this to your desired password)
const LOGIN_PASSWORD = 'admin123';

// Store proxies with status
let proxies = [];

// Function to get external IP address
async function getExternalIP(proxyConfig = null) {
    return new Promise((resolve) => {
        if (proxyConfig && proxyConfig.host) {
            // Get IP through proxy
            SocksClient.createConnection({
                proxy: {
                    host: proxyConfig.host,
                    port: proxyConfig.port,
                    type: 5,
                    userId: proxyConfig.username || undefined,
                    password: proxyConfig.password || undefined
                },
                command: 'connect',
                destination: {
                    host: 'api.ipify.org',
                    port: 443
                },
                timeout: 10000
            }).then(info => {
                const options = {
                    hostname: 'api.ipify.org',
                    port: 443,
                    path: '/',
                    method: 'GET',
                    socket: info.socket
                };

                const req = https.request(options, (res) => {
                    let data = '';
                    res.on('data', (chunk) => { data += chunk; });
                    res.on('end', () => {
                        info.socket.destroy();
                        resolve(data.trim() || 'Unknown');
                    });
                });

                req.on('error', () => {
                    info.socket.destroy();
                    resolve('Unable to fetch IP');
                });

                req.end();
            }).catch(() => {
                resolve('Proxy connection failed');
            });
        } else {
            // Get IP without proxy
            https.get('https://api.ipify.org', (res) => {
                let data = '';
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => resolve(data.trim() || 'Unknown'));
            }).on('error', () => {
                resolve('Unable to fetch IP');
            });
        }
    });
}
// Function to check proxy status
async function checkProxyStatus(proxy) {
    return new Promise((resolve) => {
        const timeout = setTimeout(() => {
            resolve('dead');
        }, 8000);

        const options = {
            proxy: {
                host: proxy.host,
                port: proxy.port,
                type: 5,
                userId: proxy.username || undefined,
                password: proxy.password || undefined
            },
            command: 'connect',
            destination: {
                host: 'www.google.com',
                port: 80
            },
            timeout: 8000
        };

        SocksClient.createConnection(options)
            .then((info) => {
                clearTimeout(timeout);
                info.socket.destroy();
                resolve('live');
            })
            .catch(() => {
                clearTimeout(timeout);
                resolve('dead');
            });
    });
}

// Authentication middleware
function isAuthenticated(req, res, next) {
    if (req.session.authenticated) {
        return next();
    }
    res.status(401).json({ authenticated: false });
}

// Login endpoint
app.post('/api/login', (req, res) => {
    const { password } = req.body;
    if (password === LOGIN_PASSWORD) {
        req.session.authenticated = true;
        res.json({ success: true });
    } else {
        res.json({ success: false, message: 'Incorrect password' });
    }
});

// Logout endpoint
app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

// Check authentication status
app.get('/api/check-auth', (req, res) => {
    res.json({ authenticated: !!req.session.authenticated });
});

// Get all active sessions
app.get('/api/sessions', isAuthenticated, (req, res) => {
    const sessions = Array.from(activeBots.entries()).map(([id, bot]) => ({
        id,
        username: bot.username,
        uptime: bot.uptime,
        status: bot.status,
        startTime: bot.startTime
    }));
    res.json(sessions);
});

// Add proxy
app.post('/api/proxy/add', isAuthenticated, async (req, res) => {
    const { host, port, username, password } = req.body;
    const newProxy = { 
        host, 
        port: parseInt(port), 
        username, 
        password,
        status: 'checking'
    };
    proxies.push(newProxy);
    
    // Check proxy status in background
    checkProxyStatus(newProxy).then(status => {
        newProxy.status = status;
    });
    
    res.json({ success: true, proxies });
});

// Get proxies
app.get('/api/proxy/list', isAuthenticated, (req, res) => {
    res.json(proxies);
});

// Check single proxy status
app.post('/api/proxy/check/:index', isAuthenticated, async (req, res) => {
    const index = parseInt(req.params.index);
    if (index >= 0 && index < proxies.length) {
        proxies[index].status = 'checking';
        const status = await checkProxyStatus(proxies[index]);
        proxies[index].status = status;
        res.json({ success: true, status, proxies });
    } else {
        res.json({ success: false, message: 'Invalid proxy index' });
    }
});

// Check all proxies status
app.post('/api/proxy/check-all', isAuthenticated, async (req, res) => {
    // Set all to checking
    proxies.forEach(proxy => proxy.status = 'checking');
    
    // Check all proxies
    const statusChecks = proxies.map(proxy => checkProxyStatus(proxy));
    const statuses = await Promise.all(statusChecks);
    
    // Update statuses
    proxies.forEach((proxy, index) => {
        proxy.status = statuses[index];
    });
    
    res.json({ success: true, proxies });
});

// Delete proxy
app.delete('/api/proxy/:index', isAuthenticated, (req, res) => {
    const index = parseInt(req.params.index);
    if (index >= 0 && index < proxies.length) {
        proxies.splice(index, 1);
        res.json({ success: true, proxies });
    } else {
        res.json({ success: false, message: 'Invalid proxy index' });
    }
});

// Helper function to setup bot events
function setupBotEvents(bot, botData, chatHistory, botId, botConfig, proxyConfig) {
    let antiAFKInterval = null;
    let reconnectTimer = null;
    let isReconnecting = false;
    
    // Function to attempt reconnection
    const attemptReconnect = async () => {
        if (!activeBots.has(botId)) {
            // Bot was deleted, stop reconnecting
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            isReconnecting = false;
            return;
        }
        
        if (isReconnecting) {
            // Already reconnecting, schedule next attempt
            reconnectTimer = setTimeout(attemptReconnect, 5000);
            return;
        }
        
        isReconnecting = true;
        botData.status = 'Reconnecting...';
        chatHistory.push({ type: 'status', message: '⟳ Attempting to reconnect in 5 seconds...', timestamp: Date.now() });
        console.log(`Bot ${botId} will attempt reconnect in 5 seconds...`);
        
        reconnectTimer = setTimeout(async () => {
            if (!activeBots.has(botId)) {
                isReconnecting = false;
                return;
            }
            
            try {
                console.log(`Bot ${botId} reconnecting now...`);
                chatHistory.push({ type: 'status', message: '⟳ Reconnecting now...', timestamp: Date.now() });
                
                const newBot = await createBotWithProxy(botConfig, proxyConfig);
                botData.bot = newBot;
                isReconnecting = false;
                setupBotEvents(newBot, botData, chatHistory, botId, botConfig, proxyConfig);
                chatHistory.push({ type: 'status', message: '⟳ Reconnection initiated successfully', timestamp: Date.now() });
            } catch (err) {
                isReconnecting = false;
                chatHistory.push({ type: 'status', message: `✗ Reconnect failed: ${err.message}`, timestamp: Date.now() });
                console.error(`Bot ${botId} reconnect error:`, err.message);
                
                // Schedule next reconnection attempt
                attemptReconnect();
            }
        }, 5000);
    };
    
    bot.on('spawn', () => {
        botData.status = 'Connected';
        isReconnecting = false;
        chatHistory.push({ type: 'status', message: '✓ Bot spawned and ready in game', timestamp: Date.now() });
        console.log(`Bot ${botId} spawned successfully`);
    });

    bot.on('login', () => {
        botData.status = 'Connected';
        isReconnecting = false;
        chatHistory.push({ type: 'status', message: '✓ Bot logged in successfully', timestamp: Date.now() });
        console.log(`Bot ${botId} logged in`);
    });

    bot.on('message', (jsonMsg) => {
        try {
            const text = jsonMsg.toString();
            chatHistory.push({ type: 'chat', message: text, timestamp: Date.now() });
            if (chatHistory.length > 100) chatHistory.shift();
        } catch (err) {
            console.error('Error processing message:', err);
        }
    });

    bot.on('kicked', (reason) => {
        botData.status = 'Disconnected';
        const kickReason = typeof reason === 'string' ? reason : JSON.stringify(reason);
        chatHistory.push({ type: 'status', message: `✗ Kicked: ${kickReason}`, timestamp: Date.now() });
        console.log(`Bot ${botId} kicked: ${kickReason}`);
    });

    bot.on('error', (err) => {
        botData.status = 'Error';
        chatHistory.push({ type: 'status', message: `✗ Error: ${err.message}`, timestamp: Date.now() });
        console.error(`Bot ${botId} error:`, err.message);
    });

    bot.on('end', () => {
        botData.status = 'Disconnected';
        chatHistory.push({ type: 'status', message: '✗ Bot disconnected', timestamp: Date.now() });
        console.log(`Bot ${botId} disconnected`);
        
        if (antiAFKInterval) {
            clearInterval(antiAFKInterval);
            antiAFKInterval = null;
        }
        
        // Start continuous reconnection attempts
        attemptReconnect();
    });

    // Anti-AFK toggle handler
    botData.toggleAntiAFK = (enabled) => {
        if (enabled) {
            antiAFKInterval = setInterval(() => {
                if (bot && botData.status === 'Connected') {
                    try {
                        bot.setControlState('jump', true);
                        setTimeout(() => {
                            if (bot) bot.setControlState('jump', false);
                        }, 100);
                    } catch (err) {
                        console.error('Anti-AFK error:', err);
                    }
                }
            }, 5000);
        } else {
            if (antiAFKInterval) {
                clearInterval(antiAFKInterval);
                antiAFKInterval = null;
            }
        }
    };
    
    // Store reconnect timer reference for cleanup
    botData.reconnectTimer = reconnectTimer;
}

// Create bot function with proxy support
async function createBotWithProxy(config, proxyConfig) {
    const finalConfig = {
        username: config.username,
        version: config.version,
        auth: 'offline',
        hideErrors: false,
        checkTimeoutInterval: 60000,
        connect: (client) => {
            if (proxyConfig && proxyConfig.host) {
                // Connect through SOCKS5 proxy
                console.log(`Connecting to ${config.host}:${config.port} via proxy ${proxyConfig.host}:${proxyConfig.port}`);
                
                const options = {
                    proxy: {
                        host: proxyConfig.host,
                        port: proxyConfig.port,
                        type: 5,
                        userId: proxyConfig.username || undefined,
                        password: proxyConfig.password || undefined
                    },
                    command: 'connect',
                    destination: {
                        host: config.host,
                        port: config.port
                    },
                    timeout: 15000
                };

                SocksClient.createConnection(options)
                    .then(info => {
                        console.log('Proxy connection established, connecting to Minecraft server...');
                        client.setSocket(info.socket);
                        client.emit('connect');
                    })
                    .catch(err => {
                        console.error('Proxy connection failed:', err.message);
                        client.emit('error', new Error(`Proxy failed: ${err.message}`));
                    });
            } else {
                // Direct connection
                console.log(`Connecting directly to ${config.host}:${config.port}`);
                const net = require('net');
                const socket = net.createConnection({
                    host: config.host,
                    port: config.port
                });
                
                socket.on('connect', () => {
                    client.setSocket(socket);
                    client.emit('connect');
                });
                
                socket.on('error', (err) => {
                    client.emit('error', err);
                });
            }
        }
    };
    
    return mineflayer.createBot(finalConfig);
}

// Create bot endpoint
app.post('/api/bot/create', isAuthenticated, async (req, res) => {
    const { username, host, port, version, useProxy, proxyIndex } = req.body;
    
    const botId = `${username}_${Date.now()}`;
    const chatHistory = [];
    
    try {
        const botConfig = {
            username: username,
            host: host,
            port: parseInt(port),
            version: version
        };

        let proxyConfig = null;
        if (useProxy && proxyIndex !== undefined && proxyIndex !== '' && proxies[parseInt(proxyIndex)]) {
            proxyConfig = proxies[parseInt(proxyIndex)];
            console.log(`Bot will use proxy: ${proxyConfig.host}:${proxyConfig.port}`);
        } else {
            console.log(`Bot will connect directly (no proxy)`);
        }

        // Get IP address before creating bot
        const ipAddress = await getExternalIP(proxyConfig);
        console.log(`Connection IP: ${ipAddress}`);
        
        const bot = await createBotWithProxy(botConfig, proxyConfig);
        
        const botData = {
            bot,
            username,
            startTime: Date.now(),
            uptime: 0,
            status: 'Connecting...',
            botConfig,
            proxyConfig,
            ipAddress
        };
        
        activeBots.set(botId, botData);
        botChatHistory.set(botId, chatHistory);
        antiAFKStatus.set(botId, false);
        
        // Add IP info to chat history
        chatHistory.push({ 
            type: 'status', 
            message: `Connection IP: ${ipAddress} ${proxyConfig ? `(via proxy ${proxyConfig.host}:${proxyConfig.port})` : '(direct connection)'}`, 
            timestamp: Date.now() 
        });

        // Update uptime every second
        botData.uptimeInterval = setInterval(() => {
            botData.uptime = Math.floor((Date.now() - botData.startTime) / 1000);
        }, 1000);

        // Setup bot events
        setupBotEvents(bot, botData, chatHistory, botId, botConfig, proxyConfig);

        res.json({ success: true, botId });
    } catch (err) {
        console.error('Bot creation error:', err);
        res.json({ success: false, message: err.message });
    }
});

// Get bot session details
app.get('/api/bot/:id', isAuthenticated, (req, res) => {
    const botId = req.params.id;
    const botData = activeBots.get(botId);
    const chatHistory = botChatHistory.get(botId) || [];
    const antiAFK = antiAFKStatus.get(botId) || false;
    
    if (botData) {
        res.json({
            success: true,
            username: botData.username,
            status: botData.status,
            uptime: botData.uptime,
            chatHistory,
            antiAFK
        });
    } else {
        res.json({ success: false, message: 'Bot not found' });
    }
});

// Send chat message
app.post('/api/bot/:id/chat', isAuthenticated, (req, res) => {
    const botId = req.params.id;
    const { message } = req.body;
    const botData = activeBots.get(botId);
    
    if (botData && botData.bot) {
        try {
            botData.bot.chat(message);
            res.json({ success: true });
        } catch (err) {
            res.json({ success: false, message: err.message });
        }
    } else {
        res.json({ success: false, message: 'Bot not found' });
    }
});

// Toggle anti-AFK
app.post('/api/bot/:id/antiafk', isAuthenticated, (req, res) => {
    const botId = req.params.id;
    const { enabled } = req.body;
    const botData = activeBots.get(botId);
    
    if (botData) {
        antiAFKStatus.set(botId, enabled);
        if (botData.toggleAntiAFK) {
            botData.toggleAntiAFK(enabled);
        }
        res.json({ success: true, enabled });
    } else {
        res.json({ success: false, message: 'Bot not found' });
    }
});

// Stop bot
app.delete('/api/bot/:id', isAuthenticated, (req, res) => {
    const botId = req.params.id;
    const botData = activeBots.get(botId);
    
    if (botData) {
        if (botData.bot) {
            try {
                botData.bot.end();
            } catch (err) {
                console.error('Error ending bot:', err);
            }
        }
        if (botData.uptimeInterval) {
            clearInterval(botData.uptimeInterval);
        }
        if (botData.reconnectTimer) {
            clearTimeout(botData.reconnectTimer);
        }
        activeBots.delete(botId);
        botChatHistory.delete(botId);
        antiAFKStatus.delete(botId);
        console.log(`Bot ${botId} stopped and deleted`);
        res.json({ success: true });
    } else {
        res.json({ success: false, message: 'Bot not found' });
    }
});

// Serve HTML pages
app.get('/', (req, res) => {
    if (req.session.authenticated) {
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    } else {
        res.redirect('/login.html');
    }
});

app.get('/session.html', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'session.html'));
});

app.listen(PORT, () => {
    console.log(`Minecraft Bot Manager running on http://localhost:${PORT}`);
    console.log(`Default login password: ${LOGIN_PASSWORD}`);
});
