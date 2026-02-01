const path = require('path');
const { pipeline } = require('stream/promises');
const { request, isTransientNetworkError } = require('../utils/http');
const { fs, fsSync, ensureDir, safeUnlink, fileExists } = require('../utils/fs');

class Downloader {
  /**
   * @param {Object} options
   * @param {number} [options.timeout=60000]
   * @param {number} [options.maxRetries=5]
   * @param {number} [options.requestDelay=1000]
   * @param {Function} [options.request=request] - HTTP request function
   * @param {Object} [options.fs] - File system implementation
   * @param {Object} [options.fsSync] - Sync file system implementation
   */
  constructor(options = {}) {
    this.timeout = options.timeout || 60000;
    this.maxRetries = options.maxRetries || 5;
    this.requestDelay = options.requestDelay || 1000;
    this._request = options.request || request;
    this._fs = options.fs || fs;
    this._fsSync = options.fsSync || fsSync;
  }

  /**
   * Download a file from URL to save path
   * @param {string} url - Download URL
   * @param {string} savePath - Destination path
   * @param {Object} [options={}]
   * @param {boolean} [options.skipExisting=true] - Skip if file exists
   * @returns {Promise<import('../types').DownloadResult>}
   */
  async download(url, savePath, options = {}) {
    const { skipExisting = true } = options;

    // Check if file already exists
    if (skipExisting && await this._fileExists(savePath)) {
      return { success: true, skipped: true };
    }

    // Ensure directory exists
    await ensureDir(path.dirname(savePath));

    const tempPath = `${savePath}.tmp`;

    try {
      await this._downloadWithRetry(url, tempPath);
      await this._fs.rename(tempPath, savePath);
      return { success: true };
    } catch (error) {
      // Clean up temp file
      await safeUnlink(tempPath);
      
      // Classify error
      if (error instanceof NotFoundError) {
        return { success: false, error, notFound: true };
      }
      if (error instanceof RateLimitError) {
        return { success: false, error, rateLimited: true };
      }
      
      return { success: false, error };
    }
  }

  /**
   * Download with retry logic
   * @private
   * @param {string} url 
   * @param {string} savePath 
   * @param {number} [attempt=1]
   */
  async _downloadWithRetry(url, savePath, attempt = 1) {
    try {
      const response = await this._request(url, { 
        stream: true, 
        timeout: this.timeout 
      });

      // Handle rate limiting
      if (response.statusCode === 429) {
        const delay = Math.pow(2, attempt) * 1000;
        if (attempt >= this.maxRetries) {
          throw new RateLimitError('Rate limited, max retries exceeded');
        }
        await this._sleep(delay);
        return this._downloadWithRetry(url, savePath, attempt + 1);
      }

      // Handle 404
      if (response.statusCode === 404) {
        throw new NotFoundError(`Resource not found: ${url}`);
      }

      // Handle other non-200 status
      if (response.statusCode !== 200) {
        throw new DownloadError(`HTTP ${response.statusCode}`, { statusCode: response.statusCode });
      }

      // Stream to file
      await this._streamToFile(response.stream, savePath);
      
    } catch (error) {
      // Don't retry on 404
      if (error instanceof NotFoundError) {
        throw error;
      }

      if (attempt >= this.maxRetries) {
        throw new DownloadError(
          `Download failed after ${this.maxRetries} attempts: ${error.message}`,
          { cause: error }
        );
      }

      // Calculate backoff
      const isTransient = isTransientNetworkError(error);
      const delay = isTransient 
        ? Math.pow(2, attempt) * 1000 
        : this.requestDelay * attempt;

      await this._sleep(delay);
      return this._downloadWithRetry(url, savePath, attempt + 1);
    }
  }

  /**
   * Stream response to file
   * @private
   * @param {import('stream').Readable} stream 
   * @param {string} savePath 
   * @returns {Promise<void>}
   */
  async _streamToFile(stream, savePath) {
    const writeStream = this._fsSync.createWriteStream(savePath);
    
    try {
      await pipeline(stream, writeStream);
    } catch (error) {
      writeStream.destroy();
      throw error;
    }
  }

  /**
   * Check if file exists
   * @private
   * @param {string} filePath 
   * @returns {Promise<boolean>}
   */
  async _fileExists(filePath) {
    try {
      await this._fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @private
   * @param {number} ms 
   * @returns {Promise<void>}
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

class DownloadError extends Error {
  constructor(message, meta = {}) {
    super(message);
    this.name = 'DownloadError';
    Object.assign(this, meta);
  }
}

class NotFoundError extends DownloadError {
  constructor(message) {
    super(message);
    this.name = 'NotFoundError';
    this.code = 'NOT_FOUND';
  }
}

class RateLimitError extends DownloadError {
  constructor(message) {
    super(message);
    this.name = 'RateLimitError';
    this.code = 'RATE_LIMITED';
  }
}

module.exports = {
  Downloader,
  DownloadError,
  NotFoundError,
  RateLimitError,
};
