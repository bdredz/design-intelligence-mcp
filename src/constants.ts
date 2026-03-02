// =============================================================================
// design-intelligence-mcp-server/src/constants.ts
// Shared constants
// =============================================================================

/** Default viewport for captures */
export const DEFAULT_VIEWPORT = { width: 1440, height: 900 };

/** Scroll step size in pixels */
export const SCROLL_STEP_PX = 100;

/** Delay between scroll steps (ms) — allows animations to trigger */
export const SCROLL_STEP_DELAY_MS = 300;

/** Max scroll timeout per page (ms) */
export const MAX_SCROLL_TIMEOUT_MS = 120_000;

/** Max response character limit for MCP tool responses */
export const CHARACTER_LIMIT = 100_000;

/** Default database path */
export const DEFAULT_DB_PATH = "./design-library.db";

/** Screenshot quality (0-100) */
export const SCREENSHOT_QUALITY = 80;

/** Max screenshots to capture per page */
export const MAX_SCREENSHOTS_PER_PAGE = 20;

/** Scroll position proximity threshold for grouping events (px) */
export const EVENT_PROXIMITY_PX = 50;
