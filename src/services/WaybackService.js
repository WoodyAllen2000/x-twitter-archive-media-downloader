const { request, isTransientNetworkError } = require('../utils/http');

class WaybackService {
  /**
   * @param {Object} options
   * @param {string} [options.baseUrl='https://web.archive.org']
   * @param {number} [options.timeout=60000]
   * @param {number} [options.maxRetries=5]
   * @param {Function} [options.request=request] - HTTP request function (for testing)
   */
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || 'https://web.archive.org';
    this.timeout = options.timeout || 60000;
    this.maxRetries = options.maxRetries || 5;
    this._request = options.request || request;
  }

  /**
   * Fetch archive list from CDX API
   * @param {string} urlPattern - URL pattern to search (e.g., "https://twitter.com/username")
   * @returns {Promise<Array<import('../types').ArchiveRecord>>}
   * @throws {WaybackError}
   */
  async fetchArchiveList(urlPattern) {
    const cdxUrl = `${this.baseUrl}/cdx/search/cdx?url=${encodeURIComponent(urlPattern)}*&output=json&fl=timestamp,original,mimetype,statuscode`;

    const response = await this._requestWithRetry(cdxUrl);

    if (response.statusCode !== 200) {
      throw new WaybackError(
        `CDX API returned status ${response.statusCode}`,
        'CDX_ERROR',
        { statusCode: response.statusCode }
      );
    }

    return this._parseCdxResponse(response.body);
  }

  /**
   * Fetch archived page content
   * @param {string} timestamp - Archive timestamp
   * @param {string} originalUrl - Original URL
   * @returns {Promise<{body: string, statusCode: number, headers: Object}>}
   * @throws {WaybackError}
   */
  async fetchArchivedPage(timestamp, originalUrl) {
    const archiveUrl = `${this.baseUrl}/web/${timestamp}if_/${originalUrl}`;
    return this._requestWithRetry(archiveUrl);
  }

  /**
   * Parse CDX API response
   * @private
   * @param {string} body 
   * @returns {Array<import('../types').ArchiveRecord>}
   */
  _parseCdxResponse(body) {
    let data;
    try {
      data = JSON.parse(body);
    } catch (error) {
      throw new WaybackError('Invalid JSON response from CDX API', 'PARSE_ERROR', { cause: error });
    }

    if (!Array.isArray(data) || data.length <= 1) {
      return [];
    }

    const headers = data[0];
    return data.slice(1).map(row => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = row[index];
      });
      return record;
    });
  }

  /**
   * Request with exponential backoff retry
   * @private
   * @param {string} url 
   * @param {number} [attempt=1]
   * @returns {Promise<Object>}
   */
  async _requestWithRetry(url, attempt = 1) {
    try {
      return await this._request(url, { timeout: this.timeout });
    } catch (error) {
      if (attempt >= this.maxRetries) {
        throw new WaybackError(
          `Request failed after ${this.maxRetries} attempts: ${error.message}`,
          'REQUEST_FAILED',
          { cause: error }
        );
      }

      const isTransient = isTransientNetworkError(error);
      const delay = isTransient ? Math.pow(2, attempt) * 1000 : 1000 * attempt;
      
      await this._sleep(delay);
      return this._requestWithRetry(url, attempt + 1);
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

class WaybackError extends Error {
  /**
   * @param {string} message 
   * @param {string} code 
   * @param {Object} [meta={}]
   */
  constructor(message, code, meta = {}) {
    super(message);
    this.name = 'WaybackError';
    this.code = code;
    Object.assign(this, meta);
  }
}

module.exports = {
  WaybackService,
  WaybackError,
};
