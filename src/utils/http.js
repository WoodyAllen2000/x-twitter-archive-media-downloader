const https = require('https');
const http = require('http');
const { URL } = require('url');

// Reuse connections to reduce TLS handshakes
const HTTP_AGENT = new http.Agent({ keepAlive: true, maxSockets: 10 });
const HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 10 });

/**
 * HTTP/HTTPS request wrapper
 * @param {string} url - Request URL
 * @param {Object} options - Request options
 * @param {string} [options.method='GET'] - HTTP method
 * @param {Object} [options.headers={}] - Additional headers
 * @param {number} [options.timeout=60000] - Request timeout in ms
 * @param {boolean} [options.stream=false] - Return stream instead of buffer
 * @returns {Promise<{statusCode: number, body?: string, stream?: import('stream').Readable, headers: Object}>}
 */
function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const client = parsedUrl.protocol === 'https:' ? https : http;

    const reqOptions = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port,
      path: parsedUrl.pathname + parsedUrl.search,
      method: options.method || 'GET',
      agent: parsedUrl.protocol === 'https:' ? HTTPS_AGENT : HTTP_AGENT,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; IADownloader/1.0)',
        ...options.headers,
      },
      timeout: options.timeout || 60000,
    };

    const req = client.request(reqOptions, (res) => {
      // Handle redirects
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, url).href;
        resolve(request(redirectUrl, options));
        return;
      }

      if (options.stream) {
        resolve({ statusCode: res.statusCode, stream: res, headers: res.headers });
        return;
      }

      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ statusCode: res.statusCode, body, headers: res.headers });
      });
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });

    req.end();
  });
}

/**
 * Detect if error is a transient network error
 * @param {Error} error 
 * @returns {boolean}
 */
function isTransientNetworkError(error) {
  if (!error) return false;
  if (error.code) {
    return [
      'ECONNRESET',
      'ETIMEDOUT',
      'EPIPE',
      'ENOTFOUND',
      'EAI_AGAIN',
    ].includes(error.code);
  }
  return /TLS|socket|hang up|timeout/i.test(error.message || '');
}

module.exports = {
  request,
  isTransientNetworkError,
  HTTP_AGENT,
  HTTPS_AGENT,
};
