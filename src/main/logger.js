// BATPOS Logger Module
// Controls console output based on NODE_ENV
// In production (NODE_ENV=production), all logs are suppressed
// In development, logs appear with tag prefix

const isDev = process.env.NODE_ENV !== 'production';

module.exports = {
  log: (tag, msg, data) => {
    if (isDev) {
      console.log(`[${tag}]`, msg, data || '');
    }
  },

  error: (tag, msg, err) => {
    if (isDev) {
      console.error(`[${tag}]`, msg, err || '');
    }
  },

  warn: (tag, msg, data) => {
    if (isDev) {
      console.warn(`[${tag}]`, msg, data || '');
    }
  },

  debug: (tag, msg, data) => {
    if (isDev && process.env.DEBUG) {
      console.log(`[${tag}:DEBUG]`, msg, data || '');
    }
  },

  info: (tag, msg, data) => {
    if (isDev) {
      console.info(`[${tag}]`, msg, data || '');
    }
  },
};
