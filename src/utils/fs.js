const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Safely write JSON file with atomic rename
 * @param {string} filePath 
 * @param {Object} data 
 */
async function writeJsonFile(filePath, data) {
  const tmpPath = `${filePath}.tmp`;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

/**
 * Safely read JSON file
 * @param {string} filePath 
 * @param {Object|null} defaultValue 
 * @returns {Promise<Object|null>}
 */
async function readJsonFile(filePath, defaultValue = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultValue;
    return parsed;
  } catch {
    return defaultValue;
  }
}

/**
 * Check if file exists
 * @param {string} filePath 
 * @returns {Promise<boolean>}
 */
async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Count lines in a file
 * @param {string} filePath 
 * @returns {Promise<number>}
 */
async function countLines(filePath) {
  return new Promise((resolve, reject) => {
    let count = 0;
    const stream = fsSync.createReadStream(filePath);
    stream.on('data', (buffer) => {
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] === 10) count += 1;
      }
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(count));
  });
}

/**
 * Sanitize filename for cross-platform compatibility
 * @param {string} filename 
 * @param {number} [maxLength=200]
 * @returns {string}
 */
function sanitizeFilename(filename, maxLength = 200) {
  return filename
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .substring(0, maxLength);
}

/**
 * Calculate SHA256 hash of a file
 * @param {string} filePath 
 * @returns {Promise<string>}
 */
async function calculateFileHash(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fsSync.createReadStream(filePath);
    
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Ensure directory exists
 * @param {string} dirPath 
 */
async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

/**
 * Remove file if exists (ignore errors)
 * @param {string} filePath 
 */
async function safeUnlink(filePath) {
  try {
    await fs.unlink(filePath);
  } catch {
    // Ignore errors
  }
}

module.exports = {
  writeJsonFile,
  readJsonFile,
  fileExists,
  countLines,
  sanitizeFilename,
  calculateFileHash,
  ensureDir,
  safeUnlink,
  fs,
  fsSync,
};
