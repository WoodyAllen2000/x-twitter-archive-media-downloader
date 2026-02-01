#!/usr/bin/env node

const { loadConfig, validateConfig, getBaseDir } = require('./src/config');
const { WaybackService } = require('./src/services/WaybackService');
const { MediaExtractor } = require('./src/services/MediaExtractor');
const { Downloader } = require('./src/services/Downloader');
const { ArchiveExplorer } = require('./src/core/ArchiveExplorer');
const { DownloadManager } = require('./src/core/DownloadManager');
const { ProgressTracker } = require('./src/core/ProgressTracker');
const { fs: fsp } = require('./src/utils/fs');
const path = require('path');
const readline = require('readline');

// Register exit diagnostics
function registerExitDiagnostics() {
  let exiting = false;

  process.on('unhandledRejection', (reason) => {
    console.error('[FATAL] Unhandled promise rejection:', reason);
    process.exitCode = 1;
  });

  process.on('uncaughtException', (error) => {
    console.error('[FATAL] Uncaught exception:', error);
    process.exitCode = 1;
  });

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      if (exiting) return;
      exiting = true;
      console.error(`\n[FATAL] Received ${signal}, exiting...`);
      process.exit(1);
    });
  }
}

/**
 * Parse command line arguments
 * @param {string[]} args 
 * @returns {Object}
 */
function parseArgs(args) {
  const result = {
    url: null,
    extractOnly: false,
    downloadOnly: false,
    retryFailedDownloads: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '--extract') {
      result.extractOnly = true;
    } else if (arg === '--download') {
      result.downloadOnly = true;
    } else if (arg === '--retry-failed-downloads') {
      result.retryFailedDownloads = true;
    } else if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg === '--version' || arg === '-v') {
      result.version = true;
    } else if (!arg.startsWith('--')) {
      result.url = arg;
    }
  }

  return result;
}

/**
 * Extract username from URL
 * @param {string} url 
 * @returns {string}
 */
function extractUsername(url) {
  try {
    const parsed = new URL(url);
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    return pathParts[0] || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Show help message
 */
function showHelp() {
  console.log(`
Internet Archive Media Downloader

Usage: node cli.js <url> [options]

Arguments:
  url                      Target URL to archive (e.g., https://twitter.com/username)

Options:
  --extract                Only extract media URLs, don't download
  --download               Only download from existing media list
  --retry-failed-downloads Retry failed downloads from failed-downloads.txt
  --help, -h               Show this help message
  --version, -v            Show version

Environment Variables:
  PAGE_LIMIT               Limit number of pages to process
  CONCURRENCY_DOWNLOAD     Download concurrency (default: 1)
  CONCURRENCY_PAGE_FETCH   Page fetch concurrency (default: 1)
  REQUEST_DELAY            Delay between requests in ms (default: 1000)
  MAX_RETRIES              Max retry attempts (default: 5)
  DOWNLOAD_DIR             Base download directory (default: ./downloads)

Examples:
  node cli.js "https://twitter.com/username"
  node cli.js "https://twitter.com/username" --extract
  node cli.js "https://twitter.com/username" --download
  PAGE_LIMIT=100 node cli.js "https://twitter.com/username"
`);
}

/**
 * Show version
 */
function showVersion() {
  console.log('IA Media Downloader v2.0.0');
}

/**
 * Render progress bar
 * @param {string} label 
 * @param {number} current 
 * @param {number} total 
 * @param {number} startTime 
 */
function renderProgress(label, current, total, startTime) {
  if (!process.stdout.isTTY) return;
  
  const width = 30;
  const ratio = total > 0 ? current / total : 0;
  const filled = Math.round(ratio * width);
  const bar = '#'.repeat(filled) + '-'.repeat(width - filled);
  const percent = (ratio * 100).toFixed(1);
  const elapsedSeconds = (Date.now() - startTime) / 1000;
  const rate = elapsedSeconds > 0 ? (current / elapsedSeconds).toFixed(1) : '0.0';
  const line = `${label} [${bar}] ${current}/${total} ${percent}% ${rate}/s`;

  readline.clearLine(process.stdout, 0);
  readline.cursorTo(process.stdout, 0);
  process.stdout.write(line);
}

/**
 * Finalize progress line
 */
function finalizeProgressLine() {
  if (process.stdout.isTTY) {
    process.stdout.write('\n');
  }
}

/**
 * Main function
 */
async function main() {
  registerExitDiagnostics();

  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    showHelp();
    return;
  }

  if (args.version) {
    showVersion();
    return;
  }

  if (!args.url && !args.retryFailedDownloads) {
    console.error('Error: URL is required (unless using --retry-failed-downloads)');
    showHelp();
    process.exit(1);
  }

  // Load and validate config
  const config = loadConfig(process.env);
  validateConfig(config);

  const username = extractUsername(args.url);
  const baseDir = getBaseDir(config, username);
  const progressTracker = new ProgressTracker(baseDir, { saveEvery: config.progress.saveEvery });

  console.log('\n=== Internet Archive Media Downloader ===');
  console.log(`Username: ${username}`);
  console.log(`Download directory: ${baseDir}`);
  console.log('');

  try {
    // Handle retry failed downloads mode
    if (args.retryFailedDownloads) {
      const { records, invalid, missing } = await progressTracker.loadFailedDownloads();
      
      if (missing) {
        console.log('No failed downloads file found.');
        return;
      }
      
      if (invalid > 0) {
        console.log(`Skipped ${invalid} invalid entries in failed downloads list`);
      }
      
      if (records.length === 0) {
        console.log('No failed downloads to retry.');
        return;
      }

      console.log(`Retrying ${records.length} failed downloads...`);

      const downloadManager = new DownloadManager({
        downloader: new Downloader(config.request),
        progressTracker,
        config,
      });

      const failedLines = records.map(record => `${record.original}\t${record.archiveUrl}`);
      let failedListDirty = false;

      const saveFailedList = async () => {
        if (!failedListDirty) return;
        const remaining = failedLines.filter(Boolean);
        await progressTracker.saveFailedDownloads(remaining);
        failedListDirty = false;
      };

      // Progress listener
      const startTime = Date.now();
      downloadManager.on('progress', ({ current, total }) => {
        renderProgress('Retrying', current, total, startTime);
      });

      const { completed, failed } = await downloadManager.retryFailed(records, baseDir, {
        onResult: async ({ index }) => {
          failedLines[index] = null;
          failedListDirty = true;
          await saveFailedList();
        },
      });
      finalizeProgressLine();

      // Save remaining failed URLs (including empty to clear the file)
      failedListDirty = true;
      await saveFailedList();
      if (failed > 0) {
        console.log(`\n${failed} downloads still failed. Saved to failed-downloads.txt`);
      } else {
        console.log('\nAll failed downloads recovered!');
      }

      console.log(`\n=== Retry Complete: ${completed} succeeded, ${failed} failed ===`);
      return;
    }

    // Normal flow
    let mediaList = [];

    if (!args.downloadOnly) {
      // Phase 1 & 2: Explore and extract media
      const explorer = new ArchiveExplorer({
        waybackService: new WaybackService(config.request),
        mediaExtractor: new MediaExtractor(),
        progressTracker,
        config,
      });

      // Set basic info
      await progressTracker.setInfo({ targetUrl: args.url, username });

      // Event listeners
      const startTime = Date.now();
      
      explorer.on('phase', ({ phase, status, count, total }) => {
        if (status === 'started') {
          if (phase === 'extract_media') {
            console.log(`\nFetching ${count} archived pages...`);
          }
        } else if (status === 'completed') {
          finalizeProgressLine();
          if (phase === 'fetch_records') {
            console.log(`Found ${total} archive records`);
          } else if (phase === 'extract_media') {
            console.log(`Found ${count} unique media files`);
          }
        }
      });

      explorer.on('progress', ({ current, total, skipped }) => {
        renderProgress('Processing', current, total, startTime);
      });

      mediaList = await explorer.explore(args.url);

      // Save media list to file
      const mediaListPath = progressTracker.getMediaListPath();
      const lines = mediaList.map(item => JSON.stringify(item));
      await fsp.writeFile(mediaListPath, lines.join('\n') + '\n', 'utf8');
      console.log(`\nMedia list saved to: ${mediaListPath}`);
    } else {
      // Load existing media list
      const mediaListPath = progressTracker.getMediaListPath();
      const content = await fsp.readFile(mediaListPath, 'utf8');
      mediaList = content.trim().split('\n').map(line => JSON.parse(line));
      console.log(`Loaded ${mediaList.length} media items from existing list`);
    }

    if (args.extractOnly) {
      console.log('\n=== Extraction Complete ===');
      return;
    }

    if (mediaList.length === 0) {
      console.log('\nNo media files to download.');
      return;
    }

    // Phase 3: Download media
    const downloadManager = new DownloadManager({
      downloader: new Downloader(config.request),
      progressTracker,
      config,
    });

    const downloadStartTime = Date.now();
    
    downloadManager.on('phase', ({ phase, status, count, total }) => {
      if (status === 'started') {
        console.log(`\nDownloading ${count} media files...`);
      } else if (status === 'completed') {
        finalizeProgressLine();
      }
    });

    downloadManager.on('progress', ({ current, total, completed, failed }) => {
      renderProgress('Downloading', current, total, downloadStartTime);
    });

    const { failedUrls } = await downloadManager.downloadFromFile(
      progressTracker.getMediaListPath(),
      baseDir
    );

    // Save failed URLs
    if (failedUrls.length > 0) {
      await progressTracker.saveFailedDownloads(failedUrls);
      console.log(`\nFailed downloads saved to: ${path.join(baseDir, 'failed-downloads.txt')}`);
    }

    console.log('\n=== Download Complete ===');
    console.log(`Files saved to: ${baseDir}`);

  } catch (error) {
    console.error(`\nError: ${error.message}`);
    if (process.env.DEBUG) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

main();
