const EventEmitter = require('events');

/**
 * Explores Internet Archive for media in archived pages
 * Emits events: 'phase', 'progress', 'media', 'error'
 */
class ArchiveExplorer extends EventEmitter {
  /**
   * @param {Object} dependencies
   * @param {import('../services/WaybackService').WaybackService} dependencies.waybackService
   * @param {import('../services/MediaExtractor').MediaExtractor} dependencies.mediaExtractor
   * @param {import('./ProgressTracker').ProgressTracker} dependencies.progressTracker
   * @param {Object} dependencies.config
   * @param {number} [dependencies.config.pageLimit]
   * @param {boolean} [dependencies.config.retryFailed]
   * @param {number} [dependencies.config.pageFetchConcurrency=1]
   * @param {number} [dependencies.config.pageFetchDelay=500]
   */
  constructor(dependencies) {
    super();
    this.waybackService = dependencies.waybackService;
    this.mediaExtractor = dependencies.mediaExtractor;
    this.progressTracker = dependencies.progressTracker;
    this.config = dependencies.config;
  }

  /**
   * Execute full exploration flow
   * @param {string} targetUrl - Target URL to explore
   * @returns {Promise<Array<import('../types').MediaRecord>>} - Discovered media
   */
  async explore(targetUrl) {
    // Phase 1: Fetch archive records
    this.emit('phase', { phase: 'fetch_records', status: 'started' });
    
    const records = await this.waybackService.fetchArchiveList(targetUrl);
    const limitedRecords = this._applyLimit(records);
    
    this.emit('phase', { 
      phase: 'fetch_records', 
      status: 'completed', 
      total: records.length,
      limited: limitedRecords.length,
    });

    if (limitedRecords.length === 0) {
      return [];
    }

    // Phase 2: Extract media from each archived page
    this.emit('phase', { phase: 'extract_media', status: 'started', count: limitedRecords.length });

    const mediaList = await this._processRecords(limitedRecords);

    this.emit('phase', { 
      phase: 'extract_media', 
      status: 'completed', 
      count: mediaList.length,
    });

    return mediaList;
  }

  /**
   * Process archive records with concurrency control
   * @private
   * @param {Array<import('../types').ArchiveRecord>} records 
   * @returns {Promise<Array<import('../types').MediaRecord>>}
   */
  async _processRecords(records) {
    const concurrency = this.config.pageFetchConcurrency || 1;
    const mediaMap = new Map();
    let processed = 0;
    let skipped = 0;
    let failed = 0;

    // Sequential processing for single concurrency
    if (concurrency <= 1) {
      for (const record of records) {
        const result = await this._processSingleRecord(record);
        
        if (result.skipped) skipped++;
        if (result.failed) failed++;
        if (result.media) {
          for (const item of result.media) {
            mediaMap.set(item.original, item);
          }
        }
        
        processed++;
        this.emit('progress', { 
          current: processed, 
          total: records.length,
          skipped: result.skipped,
        });
      }
    } else {
      // Concurrent processing with worker pattern
      let index = 0;
      const workers = [];

      for (let i = 0; i < concurrency; i++) {
        workers.push((async () => {
          while (index < records.length) {
            const currentIndex = index++;
            const record = records[currentIndex];
            
            const result = await this._processSingleRecord(record);
            
            if (result.skipped) skipped++;
            if (result.failed) failed++;
            if (result.media) {
              for (const item of result.media) {
                mediaMap.set(item.original, item);
              }
            }
            
            processed++;
            this.emit('progress', { 
              current: processed, 
              total: records.length,
              skipped: result.skipped,
            });
          }
        })());
      }

      await Promise.all(workers);
    }

    // Save final progress
    await this.progressTracker.save();

    return Array.from(mediaMap.values());
  }

  /**
   * Process a single archive record
   * @private
   * @param {import('../types').ArchiveRecord} record 
   * @returns {Promise<{media?: Array<import('../types').MediaRecord>, skipped?: boolean, failed?: boolean}>}
   */
  async _processSingleRecord(record) {
    const isProcessed = await this.progressTracker.isProcessed(record);
    const isFailed = await this._isFailed(record);
    const shouldSkip = isProcessed && (!this.config.retryFailed || !isFailed);

    if (shouldSkip) {
      return { skipped: true };
    }

    try {
      const response = await this.waybackService.fetchArchivedPage(
        record.timestamp, 
        record.original
      );

      if (response.statusCode !== 200) {
        await this.progressTracker.markFailed(record);
        return { failed: true };
      }

      let media;
      
      // For JSON records, try tweet-specific extraction first
      if (this.mediaExtractor.isJsonRecord(record)) {
        media = this.mediaExtractor.extractFromTweetHtml(response.body, record.timestamp);
        if (media.length === 0) {
          media = this.mediaExtractor.extractFromHtml(response.body, record.timestamp);
        }
      } else {
        media = this.mediaExtractor.extractFromHtml(response.body, record.timestamp);
      }

      // Save media to progress
      for (const item of media) {
        await this.progressTracker.addMedia(item);
      }

      await this.progressTracker.markProcessed(record);

      this.emit('media', { record, media, count: media.length });

      return { media };

    } catch (error) {
      await this.progressTracker.markFailed(record, error);
      this.emit('error', { record, error });
      return { failed: true };
    }
  }

  /**
   * Apply page limit to records
   * @private
   * @param {Array<import('../types').ArchiveRecord>} records 
   * @returns {Array<import('../types').ArchiveRecord>}
   */
  _applyLimit(records) {
    if (!this.config.pageLimit || records.length <= this.config.pageLimit) {
      return records;
    }
    return records.slice(0, this.config.pageLimit);
  }

  /**
   * Check if record is in failed list
   * @private
   * @param {import('../types').ArchiveRecord} record 
   * @returns {Promise<boolean>}
   */
  async _isFailed(record) {
    const progress = await this.progressTracker.load();
    const key = `${record.timestamp}\t${record.original}`;
    return progress.failedPages.includes(key);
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

module.exports = { ArchiveExplorer };
