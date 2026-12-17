const fs = require('fs');
const path = require('path');

function loadConfig() {
  try {
    const configPath = path.join(__dirname, 'config.json');
    const configData = fs.readFileSync(configPath, 'utf8');
    const config = JSON.parse(configData);

    // Override with environment variables if present. Never in the installed app:
    // pointing it at another server would let anyone fake an active licence.
    const adminUrl = process.env.BATSOS_ADMIN_URL || process.env.BATPOS_ADMIN_URL;
    if (adminUrl && !require('electron').app?.isPackaged) {
      config.licensing.adminPanelUrl = adminUrl;
    }

    if (process.env.HTTP_BRIDGE_PORT) {
      config.ports.httpBridge = parseInt(process.env.HTTP_BRIDGE_PORT);
    }

    if (process.env.VITE_PORT) {
      config.ports.vite = parseInt(process.env.VITE_PORT);
    }

    config.app.isDev = process.env.NODE_ENV !== 'production';

    return config;
  } catch (err) {
    console.error('Failed to load config:', err.message);
    throw new Error('Config file not found or invalid: ' + err.message);
  }
}

module.exports = loadConfig();
