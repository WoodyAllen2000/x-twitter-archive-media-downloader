const defaults = require('./defaults');
const path = require('path');

/**
 * Load configuration from environment variables
 * @param {Object} env - Environment variables (default: process.env)
 * @returns {Object} Merged configuration
 */
function loadConfig(env = process.env) {
  return {
    concurrency: {
      download: parseInt(env.CONCURRENCY_DOWNLOAD, 10) || defaults.concurrency.download,
      pageFetch: parseInt(env.CONCURRENCY_PAGE_FETCH, 10) || defaults.concurrency.pageFetch,
    },
    request: {
      delay: parseInt(env.REQUEST_DELAY, 10) || defaults.request.delay,
      maxRetries: parseInt(env.MAX_RETRIES, 10) || defaults.request.maxRetries,
      timeout: parseInt(env.REQUEST_TIMEOUT, 10) || defaults.request.timeout,
    },
    progress: {
      saveEvery: parseInt(env.PROGRESS_SAVE_EVERY, 10) || defaults.progress.saveEvery,
      downloadSaveEvery: parseInt(env.DOWNLOAD_PROGRESS_EVERY, 10) || defaults.progress.downloadSaveEvery,
    },
    pageLimit: parseInt(env.PAGE_LIMIT, 10) || defaults.pageLimit,
    retryFailed: env.RETRY_FAILED === '1' || defaults.retryFailed,
    retryFailedDownloads: env.RETRY_FAILED_DOWNLOADS === '1' || defaults.retryFailedDownloads,
    downloadDir: env.DOWNLOAD_DIR || defaults.downloadDir,
    mediaPatterns: defaults.mediaPatterns,
    extensions: defaults.extensions,
  };
}

/**
 * Validate configuration
 * @param {Object} config 
 * @throws {Error} If configuration is invalid
 */
function validateConfig(config) {
  if (config.concurrency.download < 1) {
    throw new Error('CONCURRENCY_DOWNLOAD must be >= 1');
  }
  if (config.concurrency.pageFetch < 1) {
    throw new Error('CONCURRENCY_PAGE_FETCH must be >= 1');
  }
  if (config.request.delay < 0) {
    throw new Error('REQUEST_DELAY must be >= 0');
  }
  if (config.request.maxRetries < 0) {
    throw new Error('MAX_RETRIES must be >= 0');
  }
  if (config.request.timeout < 1000) {
    throw new Error('REQUEST_TIMEOUT must be >= 1000');
  }
}

/**
 * Get download base directory for a username
 * @param {Object} config 
 * @param {string} username 
 * @returns {string}
 */
function getBaseDir(config, username) {
  return path.join(config.downloadDir, username);
}

module.exports = {
  loadConfig,
  validateConfig,
  getBaseDir,
  defaults,
};
