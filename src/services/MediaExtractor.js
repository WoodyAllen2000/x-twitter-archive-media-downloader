const defaults = require('../config/defaults');

class MediaExtractor {
  /**
   * @param {Object} options
   * @param {RegExp[]} [options.patterns] - Custom patterns for extraction
   * @param {RegExp[]} [options.waybackPatterns] - Custom wayback patterns
   */
  constructor(options = {}) {
    this.patterns = options.patterns || defaults.mediaPatterns.twitter;
    this.waybackPatterns = options.waybackPatterns || defaults.mediaPatterns.wayback;
  }

  /**
   * Extract media URLs from HTML content
   * @param {string} html - HTML content
   * @param {string} timestamp - Archive timestamp
   * @returns {Array<import('../types').MediaRecord>} - Array of media records
   */
  extractFromHtml(html, timestamp) {
    const mediaUrls = new Set();

    // Extract from standard patterns
    for (const pattern of this.patterns) {
      pattern.lastIndex = 0;
      const matches = html.match(pattern) || [];
      
      for (const match of matches) {
        const cleanUrl = this._cleanUrl(match);
        if (cleanUrl) {
          mediaUrls.add(cleanUrl);
        }
      }
    }

    // Extract from wayback patterns (already archived URLs)
    for (const pattern of this.waybackPatterns) {
      pattern.lastIndex = 0;
      const matches = html.match(pattern) || [];
      
      for (const match of matches) {
        const cleanUrl = this._cleanUrl(match);
        if (cleanUrl) {
          mediaUrls.add(cleanUrl);
        }
      }
    }

    // Convert to records
    return Array.from(mediaUrls).map(url => this._buildRecord(url, timestamp));
  }

  /**
   * Extract media from tweet content HTML (for JSON responses)
   * @param {string} html - HTML content
   * @param {string} timestamp - Archive timestamp
   * @returns {Array<import('../types').MediaRecord>}
   */
  extractFromTweetHtml(html, timestamp) {
    if (typeof html !== 'string') return [];
    
    const mediaUrls = new Set();

    // Try to scope to tweet content area first
    const contentMatch = html.match(/<div[^>]+class=["'][^"']*tweet-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const scopedHtml = contentMatch ? contentMatch[1] : html;

    // Find image tags with tweet-image classes
    const tagRegex = /<(img|div)[^>]+class=["'][^"']*(tweet-image|tweet-img)[^"']*["'][^>]*>/gi;
    
    const collectMatches = (scope) => {
      tagRegex.lastIndex = 0;
      let match;
      while ((match = tagRegex.exec(scope)) !== null) {
        const tag = match[0];
        const srcMatch = tag.match(/src=["']([^"']+)["']/i)
          || tag.match(/data-src=["']([^"']+)["']/i);
        if (srcMatch && srcMatch[1]) {
          mediaUrls.add(srcMatch[1]);
        }
      }
    };

    collectMatches(scopedHtml);
    
    // Fallback to full HTML if no matches in scoped content
    if (mediaUrls.size === 0) {
      collectMatches(html);
    }

    return Array.from(mediaUrls).map(url => {
      // If already an archive URL, extract original
      if (url.startsWith('https://web.archive.org/web/')) {
        const match = url.match(/https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/(https?:\/\/.+)$/);
        const original = match ? match[1] : url;
        return {
          original,
          timestamp,
          archiveUrl: url,
        };
      }
      return this._buildRecord(url, timestamp);
    });
  }

  /**
   * Clean and normalize URL
   * @private
   * @param {string} url 
   * @returns {string|null}
   */
  _cleanUrl(url) {
    if (typeof url !== 'string') return null;
    
    let clean = url.replace(/[)'\];]+$/, '');
    
    if (!clean.startsWith('http')) {
      clean = 'https://' + clean;
    }
    
    return clean;
  }

  /**
   * Build media record from URL
   * @private
   * @param {string} url 
   * @param {string} timestamp 
   * @returns {import('../types').MediaRecord}
   */
  _buildRecord(url, timestamp) {
    const normalized = this._normalizeWaybackUrl(url);
    
    return {
      original: normalized.original,
      timestamp,
      archiveUrl: normalized.archiveUrl || `https://web.archive.org/web/${timestamp}if_/${normalized.original}`,
    };
  }

  /**
   * Normalize wayback URL to extract original
   * @private
   * @param {string} url 
   * @returns {{original: string, archiveUrl: string|null}}
   */
  _normalizeWaybackUrl(url) {
    if (typeof url !== 'string') {
      return { original: url, archiveUrl: null };
    }
    
    if (!url.startsWith('http')) {
      return { original: url, archiveUrl: null };
    }
    
    if (!url.startsWith('https://web.archive.org/web/')) {
      return { original: url, archiveUrl: null };
    }

    const match = url.match(/https:\/\/web\.archive\.org\/web\/(\d+)([a-z_]+)?\/(https?:\/\/.+)$/);
    if (!match) {
      return { original: url, archiveUrl: url };
    }

    const modifier = match[2] || '';
    let inner = match[3];
    
    try {
      inner = decodeURIComponent(inner);
    } catch {
      // Keep original if decode fails
    }

    const hasRawModifier = modifier.includes('if_')
      || modifier.includes('im_')
      || modifier.includes('id_')
      || modifier.includes('raw');

    return {
      original: inner,
      archiveUrl: hasRawModifier ? url : null,
    };
  }

  /**
   * Check if record is JSON type
   * @param {import('../types').ArchiveRecord} record 
   * @returns {boolean}
   */
  isJsonRecord(record) {
    const mime = record && typeof record.mimetype === 'string' ? record.mimetype : '';
    return mime.includes('application/json');
  }
}

module.exports = { MediaExtractor };
