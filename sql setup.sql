-- SQLite schema reference; the application creates these tables automatically.
-- Run manually with: sqlite3 data/minecraft_bot_manager.sqlite < "sql setup.sql"

-- Proxies table
CREATE TABLE IF NOT EXISTS proxies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT,
    password TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_proxies_host_port ON proxies (host, port);

-- Bots table
CREATE TABLE IF NOT EXISTS bots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    version TEXT NOT NULL,
    use_proxy INTEGER DEFAULT 0,
    proxy_index INTEGER DEFAULT 0,
    login_command TEXT,
    anti_afk INTEGER DEFAULT 1,
    auto_mining INTEGER DEFAULT 0,
    auto_attack INTEGER DEFAULT 0,
    attack_interval REAL DEFAULT 1.0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_bots_username ON bots (username);
CREATE INDEX IF NOT EXISTS idx_bots_host_port ON bots (host, port);

-- Evil Mode table
CREATE TABLE IF NOT EXISTS evil_mode (
    id INTEGER PRIMARY KEY,
    running INTEGER DEFAULT 0,
    host TEXT,
    port INTEGER,
    version TEXT,
    username_base TEXT,
    login_cmd TEXT,
    threads INTEGER,
    proxy_index INTEGER
);

INSERT OR IGNORE INTO evil_mode (id, running) VALUES (1, 0);