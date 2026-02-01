/**
 * @typedef {Object} ArchiveRecord
 * @property {string} timestamp - Archive timestamp
 * @property {string} original - Original URL
 * @property {string} mimetype - MIME type
 * @property {string} statuscode - HTTP status code
 */

/**
 * @typedef {Object} MediaRecord
 * @property {string} original - Original media URL
 * @property {string} timestamp - Archive timestamp
 * @property {string} archiveUrl - Wayback machine URL
 * @property {string} [type] - Media type (images/videos)
 * @property {string} [filename] - Generated filename
 */

/**
 * @typedef {Object} DownloadResult
 * @property {boolean} success - Whether download succeeded
 * @property {boolean} [skipped] - Whether file was skipped (already exists)
 * @property {Error} [error] - Error if download failed
 */

/**
 * @typedef {Object} ProgressData
 * @property {number} version - Progress file format version
 * @property {string} targetUrl - Target URL being processed
 * @property {string} username - Username extracted from URL
 * @property {string[]} processedPages - List of processed record keys
 * @property {string[]} failedPages - List of failed record keys
 * @property {Object.<string, MediaRecord>} mediaMap - Map of media by original URL
 */

/**
 * @typedef {Object} DownloadCursor
 * @property {number} version - Cursor format version
 * @property {number} index - Current line index in media list
 */

/**
 * @typedef {Object} Config
 * @property {Object} concurrency
 * @property {number} concurrency.download
 * @property {number} concurrency.pageFetch
 * @property {Object} request
 * @property {number} request.delay
 * @property {number} request.maxRetries
 * @property {number} request.timeout
 * @property {Object} progress
 * @property {number} progress.saveEvery
 * @property {number} progress.downloadSaveEvery
 * @property {string} downloadDir
 * @property {number|null} pageLimit
 * @property {boolean} retryFailed
 * @property {boolean} retryFailedDownloads
 * @property {Object} mediaPatterns
 * @property {Object} extensions
 */

module.exports = {};
