-- Minecraft Bot Manager Database Schema
-- This file is for reference only - the application creates tables automatically
-- You can run this manually if you prefer: mysql -u root -p < database_schema.sql

-- Create database
CREATE DATABASE IF NOT EXISTS minecraft_bot_manager;
USE minecraft_bot_manager;

-- Proxies table
CREATE TABLE IF NOT EXISTS proxies (
    id INT AUTO_INCREMENT PRIMARY KEY,
    host VARCHAR(255) NOT NULL,
    port INT NOT NULL,
    username VARCHAR(255),
    password VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_host_port (host, port)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Bots table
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
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_username (username),
    INDEX idx_host_port (host, port)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Evil Mode table
CREATE TABLE IF NOT EXISTS evil_mode (
    id INT PRIMARY KEY,
    running BOOLEAN DEFAULT FALSE,
    host VARCHAR(255),
    port INT,
    version VARCHAR(50),
    username_base VARCHAR(255),
    login_cmd TEXT,
    threads INT,
    proxy_index INT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Display table information
SHOW TABLES;
DESCRIBE proxies;
DESCRIBE bots;
DESCRIBE evil_mode;