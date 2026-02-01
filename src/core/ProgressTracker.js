const path = require('path');
const { writeJsonFile, readJsonFile, countLines } = require('../utils/fs');

/**
 * Manages progress persistence for archive exploration and downloads
 */
class ProgressTracker {
  /**
   * @param {string} baseDir - Base directory for the user
   * @param {Object} [options={}]
   * @param {number} [options.saveEvery=25] - Save progress every N records
   */
  constructor(baseDir, options = {}) {
    this.baseDir = baseDir;
    this.saveEvery = options.saveEvery || 25;
    
    this.paths = {
      progress: path.join(baseDir, 'progress.json'),
      mediaList: path.join(baseDir, 'media-list.jsonl'),
      downloadCursor: path.join(baseDir, 'download-cursor.json'),
      failedDownloads: path.join(baseDir, 'failed-downloads.txt'),
    };

    // In-memory cache
    this._progress = null;
    this._sinceLastSave = 0;
  }

  /**
   * Load or initialize progress data
   * @returns {Promise<import('../types').ProgressData>}
   */
  async load() {
    if (this._progress) {
      return this._progress;
    }

    const loaded = await readJsonFile(this.paths.progress, null);
    
    if (loaded) {
      this._progress = loaded;
      return loaded;
    }

    // Initialize new progress
    this._progress = {
      version: 1,
      targetUrl: '',
      username: '',
      processedPages: [],
      failedPages: [],
      mediaMap: {},
    };

    return this._progress;
  }

  /**
   * Set basic info for progress
   * @param {Object} info
   * @param {string} info.targetUrl
   * @param {string} info.username
   */
  async setInfo(info) {
    const progress = await this.load();
    progress.targetUrl = info.targetUrl;
    progress.username = info.username;
    await this._save();
  }

  /**
   * Check if a record has been processed
   * @param {import('../types').ArchiveRecord} record 
   * @returns {Promise<boolean>}
   */
  async isProcessed(record) {
    const progress = await this.load();
    const key = this._makeKey(record);
    return progress.processedPages.includes(key);
  }

  /**
   * Mark a record as processed
   * @param {import('../types').ArchiveRecord} record 
   */
  async markProcessed(record) {
    const progress = await this.load();
    const key = this._makeKey(record);
    
    if (!progress.processedPages.includes(key)) {
      progress.processedPages.push(key);
    }
    
    // Remove from failed if present
    const failedIndex = progress.failedPages.indexOf(key);
    if (failedIndex !== -1) {
      progress.failedPages.splice(failedIndex, 1);
    }

    this._sinceLastSave++;
    if (this._sinceLastSave >= this.saveEvery) {
      await this._save();
    }
  }

  /**
   * Mark a record as failed
   * @param {import('../types').ArchiveRecord} record 
   * @param {Error} [error]
   */
  async markFailed(record, error) {
    const progress = await this.load();
    const key = this._makeKey(record);
    
    if (!progress.failedPages.includes(key)) {
      progress.failedPages.push(key);
    }

    this._sinceLastSave++;
    if (this._sinceLastSave >= this.saveEvery) {
      await this._save();
    }
  }

  /**
   * Add media to the media map
   * @param {import('../types').MediaRecord} media 
   */
  async addMedia(media) {
    const progress = await this.load();
    progress.mediaMap[media.original] = media;
  }

  /**
   * Get all media as array
   * @returns {Promise<Array<import('../types').MediaRecord>>}
   */
  async getMediaList() {
    const progress = await this.load();
    return Object.values(progress.mediaMap);
  }

  /**
   * Save progress to disk immediately
   */
  async save() {
    await this._save();
  }

  /**
   * @private
   */
  async _save() {
    if (this._progress) {
      await writeJsonFile(this.paths.progress, this._progress);
      this._sinceLastSave = 0;
    }
  }

  /**
   * Load download cursor
   * @returns {Promise<import('../types').DownloadCursor|null>}
   */
  async loadDownloadCursor() {
    return readJsonFile(this.paths.downloadCursor, null);
  }

  /**
   * Save download cursor
   * @param {import('../types').DownloadCursor} cursor 
   */
  async saveDownloadCursor(cursor) {
    await writeJsonFile(this.paths.downloadCursor, cursor);
  }

  /**
   * Load failed downloads list
   * @returns {Promise<{records: Array<import('../types').MediaRecord>, invalid: number, missing: boolean}>}
   */
  async loadFailedDownloads() {
    const fs = require('fs/promises');
    
    try {
      const raw = await fs.readFile(this.paths.failedDownloads, 'utf8');
      const records = [];
      let invalid = 0;
      const lines = raw.split(/\r?\n/);

      for (const line of lines) {
        if (!line) continue;
        const parts = line.split('\t');
        if (parts.length < 2 || !parts[0] || !parts[1]) {
          invalid++;
          continue;
        }

        const original = parts[0].trim();
        const archiveUrl = parts[1].trim();
        
        if (!original || !archiveUrl) {
          invalid++;
          continue;
        }

        const timestamp = this._extractTimestampFromArchiveUrl(archiveUrl);
        records.push({ original, archiveUrl, timestamp });
      }

      return { records, invalid, missing: false };
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { records: [], invalid: 0, missing: true };
      }
      throw error;
    }
  }

  /**
   * Save failed downloads list
   * @param {Array<string>} failedUrls - Array of "original\tarchiveUrl" strings
   */
  async saveFailedDownloads(failedUrls) {
    const fs = require('fs/promises');
    await fs.writeFile(this.paths.failedDownloads, failedUrls.join('\n') + '\n', 'utf8');
  }

  /**
   * Get media list file path
   * @returns {string}
   */
  getMediaListPath() {
    return this.paths.mediaList;
  }

  /**
   * Count lines in media list file
   * @returns {Promise<number>}
   */
  async countMediaListLines() {
    try {
      return await countLines(this.paths.mediaList);
    } catch {
      return 0;
    }
  }

  /**
   * @private
   * @param {import('../types').ArchiveRecord} record 
   * @returns {string}
   */
  _makeKey(record) {
    return `${record.timestamp}\t${record.original}`;
  }

  /**
   * @private
   * @param {string} archiveUrl 
   * @returns {string|null}
   */
  _extractTimestampFromArchiveUrl(archiveUrl) {
    if (!archiveUrl || typeof archiveUrl !== 'string') return null;
    const match = archiveUrl.match(/\/web\/(\d{1,14})/);
    return match ? match[1] : null;
  }
}

module.exports = { ProgressTracker };
