/**
 * Default configuration values
 * @readonly
 */
module.exports = {
  /** Download concurrency settings */
  concurrency: {
    download: 1,
    pageFetch: 1,
  },

  /** HTTP request settings */
  request: {
    delay: 1000,
    maxRetries: 5,
    timeout: 60000,
  },

  /** Progress saving settings */
  progress: {
    saveEvery: 25,
    downloadSaveEvery: 25,
  },

  /** Base directory for downloads */
  downloadDir: './downloads',

  /** Page limit for processing (null = unlimited) */
  pageLimit: null,

  /** Retry failed pages flag */
  retryFailed: false,

  /** Retry failed downloads flag */
  retryFailedDownloads: false,

  /** Media URL patterns for extraction */
  mediaPatterns: {
    twitter: [
      /pbs\.twimg\.com\/media\/[^"'\s]+/g,
      /pbs\.twimg\.com\/ext_tw_video_thumb\/[^"'\s]+/g,
      /video\.twimg\.com\/[^"'\s]+\.mp4/g,
      /pbs\.twimg\.com\/tweet_video_thumb\/[^"'\s]+/g,
      /pbs\.twimg\.com\/tweet_video\/[^"'\s]+/g,
    ],
    wayback: [
      /https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/https:\/\/pbs\.twimg\.com\/media\/[^"'\s]+/g,
      /https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/https:\/\/pbs\.twimg\.com\/ext_tw_video_thumb\/[^"'\s]+/g,
      /https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/https:\/\/video\.twimg\.com\/[^"'\s]+\.mp4/g,
      /https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/https:\/\/pbs\.twimg\.com\/tweet_video_thumb\/[^"'\s]+/g,
      /https:\/\/web\.archive\.org\/web\/\d+(?:[a-z_]+)?\/https:\/\/pbs\.twimg\.com\/tweet_video\/[^"'\s]+/g,
    ],
  },

  /** File type detection */
  extensions: {
    images: ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
    videos: ['.mp4', '.webm', '.mov', '.m3u8'],
  },
};
