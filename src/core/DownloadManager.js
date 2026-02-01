const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { URL } = require('url');
const { fs: fsp } = require('../utils/fs');

/**
 * Manages media file downloads with progress tracking
 * Emits events: 'phase', 'progress', 'download', 'error'
 */
class DownloadManager extends EventEmitter {
  /**
   * @param {Object} dependencies
   * @param {import('../services/Downloader').Downloader} dependencies.downloader
   * @param {import('./ProgressTracker').ProgressTracker} dependencies.progressTracker
   * @param {Object} dependencies.config
   * @param {number} [dependencies.config.concurrency=1]
   * @param {number} [dependencies.config.requestDelay=1000]
   */
  constructor(dependencies) {
    super();
    this.downloader = dependencies.downloader;
    this.progressTracker = dependencies.progressTracker;
    this.config = dependencies.config;
  }

  /**
   * Download all media from a list
   * @param {Array<import('../types').MediaRecord>} mediaList 
   * @param {string} baseDir 
   * @returns {Promise<{completed: number, failed: number, failedUrls: Array<string>}>}
   */
  async downloadFromList(mediaList, baseDir) {
    this.emit('phase', { phase: 'download', status: 'started', count: mediaList.length });

    const failedUrls = [];
    let completed = 0;
    let failed = 0;
    let skipped = 0;

    // Create directories
    await fsp.mkdir(path.join(baseDir, 'images'), { recursive: true });
    await fsp.mkdir(path.join(baseDir, 'videos'), { recursive: true });

    const concurrency = this.config.concurrency || 1;

    if (concurrency <= 1) {
      // Sequential download
      for (let i = 0; i < mediaList.length; i++) {
        const record = mediaList[i];
        const result = await this._downloadSingle(record, baseDir);
        
        if (result.success) {
          if (result.skipped) {
            skipped++;
          } else {
            completed++;
          }
        } else {
          failed++;
          failedUrls.push(`${record.original}\t${record.archiveUrl}`);
        }

        this.emit('progress', { current: i + 1, total: mediaList.length, completed, failed, skipped });
      }
    } else {
      // Concurrent download with worker pattern
      let index = 0;
      const workers = [];

      for (let i = 0; i < concurrency; i++) {
        workers.push((async () => {
          while (index < mediaList.length) {
            const currentIndex = index++;
            const record = mediaList[currentIndex];
            
            const result = await this._downloadSingle(record, baseDir);
            
            if (result.success) {
              if (result.skipped) {
                skipped++;
              } else {
                completed++;
              }
            } else {
              failed++;
              failedUrls.push(`${record.original}\t${record.archiveUrl}`);
            }

            this.emit('progress', { current: index, total: mediaList.length, completed, failed, skipped });
          }
        })());
      }

      await Promise.all(workers);
    }

    this.emit('phase', { phase: 'download', status: 'completed', completed, failed, skipped });

    return { completed, failed, failedUrls };
  }

  /**
   * Download from media list file (streaming for large files)
   * @param {string} listPath - Path to media-list.jsonl
   * @param {string} baseDir 
   * @returns {Promise<{completed: number, failed: number, failedUrls: Array<string>}>}
   */
  async downloadFromFile(listPath, baseDir) {
    if (!fs.existsSync(listPath)) {
      throw new Error(`Media list not found: ${listPath}`);
    }

    const totalLines = await this.progressTracker.countMediaListLines();
    const cursor = await this.progressTracker.loadDownloadCursor() || { version: 1, index: 0 };
    
    let index = cursor.index || 0;
    let completed = 0;
    let failed = 0;
    const failedUrls = [];

    this.emit('phase', { 
      phase: 'download', 
      status: 'started', 
      total: totalLines,
      resumed: index > 0,
      processed: index,
    });

    // Create directories
    await fsp.mkdir(path.join(baseDir, 'images'), { recursive: true });
    await fsp.mkdir(path.join(baseDir, 'videos'), { recursive: true });

    const stream = fs.createReadStream(listPath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    let currentLine = 0;
    let sinceLastSave = 0;
    const saveEvery = this.config.progress?.downloadSaveEvery || 25;

    for await (const line of rl) {
      if (!line) {
        currentLine++;
        continue;
      }

      if (currentLine < index) {
        currentLine++;
        continue;
      }

      let record;
      try {
        record = JSON.parse(line);
      } catch (error) {
        this.emit('error', { line: currentLine + 1, error });
        failed++;
        currentLine++;
        cursor.index = currentLine;
        sinceLastSave++;
        
        if (sinceLastSave >= saveEvery) {
          await this.progressTracker.saveDownloadCursor(cursor);
          sinceLastSave = 0;
        }
        this.emit('progress', { current: cursor.index, total: totalLines, completed, failed });
        continue;
      }

      const result = await this._downloadSingle(record, baseDir);
      
      if (result.success) {
        completed++;
      } else {
        failed++;
        failedUrls.push(`${record.original}\t${record.archiveUrl}`);
      }

      currentLine++;
      cursor.index = currentLine;
      sinceLastSave++;

      if (sinceLastSave >= saveEvery) {
        await this.progressTracker.saveDownloadCursor(cursor);
        sinceLastSave = 0;
      }

      this.emit('progress', { current: cursor.index, total: totalLines, completed, failed });

      // Delay between requests
      if (this.config.requestDelay > 0) {
        await this._sleep(this.config.requestDelay);
      }
    }

    await this.progressTracker.saveDownloadCursor(cursor);

    this.emit('phase', { phase: 'download', status: 'completed', completed, failed });

    return { completed, failed, failedUrls };
  }

  /**
   * Retry failed downloads from failed-downloads.txt
   * @param {Array<import('../types').MediaRecord>} failedRecords 
   * @param {string} baseDir 
   * @param {Object} [options]
   * @param {Function} [options.onResult] - Called after each retry result
   * @returns {Promise<{completed: number, failed: number, failedUrls: Array<string>}>}
   */
  async retryFailed(failedRecords, baseDir, options = {}) {
    this.emit('phase', { phase: 'retry_failed', status: 'started', count: failedRecords.length });

    const failedUrls = [];
    let completed = 0;
    let failed = 0;

    for (let i = 0; i < failedRecords.length; i++) {
      const record = failedRecords[i];
      const result = await this._downloadSingle(record, baseDir);
      
      if (result.success) {
        completed++;
      } else {
        failed++;
        failedUrls.push(`${record.original}\t${record.archiveUrl}`);
      }

      this.emit('progress', { 
        current: completed + failed, 
        total: failedRecords.length, 
        completed, 
        failed,
      });

      if (options.onResult) {
        await options.onResult({
          index: i,
          record,
          result,
          completed,
          failed,
          total: failedRecords.length,
        });
      }
    }

    this.emit('phase', { phase: 'retry_failed', status: 'completed', completed, failed });

    return { completed, failed, failedUrls };
  }

  /**
   * Download a single media file
   * @private
   * @param {import('../types').MediaRecord} record 
   * @param {string} baseDir 
   * @returns {Promise<{success: boolean, skipped?: boolean}>}
   */
  async _downloadSingle(record, baseDir) {
    const savePath = this._getSavePath(record, baseDir);
    
    this.emit('download', { record, savePath, status: 'started' });

    const result = await this.downloader.download(record.archiveUrl, savePath, {
      skipExisting: true,
    });

    this.emit('download', { record, savePath, status: result.skipped ? 'skipped' : (result.success ? 'completed' : 'failed'), error: result.error });

    return result;
  }

  /**
   * Generate save path for media file
   * @private
   * @param {import('../types').MediaRecord} record 
   * @param {string} baseDir 
   * @returns {string}
   */
  _getSavePath(record, baseDir) {
    const url = new URL(record.original);
    let filename = path.basename(url.pathname);

    // Add query params to filename if present
    if (url.search) {
      const params = new URLSearchParams(url.search);
      const name = params.get('name') || params.get('filename');
      if (name) {
        filename = name;
      }
    }

    // Ensure extension based on URL patterns
    if (!path.extname(filename)) {
      if (record.original.includes('/media/') || record.original.includes('_thumb/')) {
        filename += '.jpg';
      } else if (record.original.includes('.mp4')) {
        filename += '.mp4';
      }
    }

    const type = this._getMediaType(record.original);
    const timestamp = record.timestamp || this._extractTimestampFromArchiveUrl(record.archiveUrl) || 'unknown';
    const safeFilename = this._sanitizeFilename(`${timestamp}_${filename}`);
    
    return path.join(baseDir, type, safeFilename);
  }

  /**
   * Determine media type from URL
   * @private
   * @param {string} url 
   * @returns {'images'|'videos'}
   */
  _getMediaType(url) {
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    const extensions = this.config.extensions || {};
    
    if ((extensions.videos || []).includes(ext)) return 'videos';
    if ((extensions.images || []).includes(ext)) return 'images';
    
    // Default to images for URLs without clear extension
    if (url.includes('/media/') || url.includes('_thumb/')) return 'images';
    
    return 'images';
  }

  /**
   * Extract timestamp from archive URL
   * @private
   * @param {string} archiveUrl 
   * @returns {string|null}
   */
  _extractTimestampFromArchiveUrl(archiveUrl) {
    if (!archiveUrl || typeof archiveUrl !== 'string') return null;
    const match = archiveUrl.match(/\/web\/(\d{1,14})/);
    return match ? match[1] : null;
  }

  /**
   * Sanitize filename
   * @private
   * @param {string} filename 
   * @returns {string}
   */
  _sanitizeFilename(filename) {
    return filename
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .substring(0, 200);
  }

  /**
   * Sleep helper
   * @private
   * @param {number} ms 
   * @returns {Promise<void>}
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = { DownloadManager };
