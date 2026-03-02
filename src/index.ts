// =============================================================================
// design-intelligence-mcp-server/src/index.ts
// Main entry point — MCP Server initialization and tool registration
// =============================================================================

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";

import { initDatabase } from "./services/database.js";
import { closeBrowser } from "./services/browser.js";
import {
  ScrollCaptureInputSchema,
  ExtractAnimationsInputSchema,
  CatalogComponentInputSchema,
  SearchLibraryInputSchema,
  CaptureAndCatalogInputSchema,
  DeleteComponentInputSchema,
} from "./schemas/index.js";
import {
  handleScrollCapture,
  handleExtractAnimations,
  handleCatalogComponent,
  handleSearchLibrary,
  handleCaptureAndCatalog,
  handleDeleteComponent,
  handleLibraryStats,
} from "./tools/index.js";

// =============================================================================
// Server Initialization
// =============================================================================

const server = new McpServer({
  name: "design-intelligence-mcp-server",
  version: "1.0.0",
});

// Initialize database on startup
const dbPath = process.env.DI_DB_PATH || "./design-library.db";
initDatabase(dbPath);

// =============================================================================
// Tool Registration
// =============================================================================

// --- Tool 1: Scroll Capture ---
server.tool(
  "di_scroll_capture",
  `Navigate to a URL with a headless browser, scroll through the entire page,
and capture all animation events that fire during scrolling.

Detects: class changes, style mutations, intersection events, CSS animations,
CSS transitions, and GSAP tweens. Identifies animation libraries (GSAP, Lenis,
Framer Motion, AOS, Locomotive Scroll, etc.).

Returns structured JSON with all animation events, detected libraries,
and scroll metadata. Feed this output into di_extract_animations.

Args:
  - url (string, required): Full URL to capture
  - viewport_width (number): Browser width in px (default: 1440)
  - viewport_height (number): Browser height in px (default: 900)
  - scroll_step_px (number): Pixels per scroll step (default: 100)
  - scroll_delay_ms (number): Delay between steps in ms (default: 300)
  - capture_screenshots (boolean): Take screenshots at animation points (default: true)
  - max_scroll_depth (number): Max scroll depth in px (omit for full page)
  - wait_for_load_ms (number): Wait after page load in ms (default: 5000)`,
  ScrollCaptureInputSchema.shape,
  async (params) => handleScrollCapture(params as Parameters<typeof handleScrollCapture>[0])
);

// --- Tool 2: Extract Animations ---
server.tool(
  "di_extract_animations",
  `Extract structured animation data for individual components from a captured page.

Takes scroll capture data (from di_scroll_capture) and extracts per-element:
- Cleaned HTML markup
- Relevant CSS rules and @keyframes
- JavaScript/animation configuration (GSAP tweens, AOS data attrs, etc.)
- Animation behavior model (trigger, properties, timing, easing)

Args:
  - url (string, required): The website URL
  - scroll_capture_data (string, optional): JSON from di_scroll_capture
  - target_selectors (string[], optional): Specific CSS selectors to extract
  - include_html (boolean): Include HTML markup (default: true)
  - include_css (boolean): Include CSS rules (default: true)
  - include_js (boolean): Include JS/animation config (default: true)`,
  ExtractAnimationsInputSchema.shape,
  async (params) => handleExtractAnimations(params as Parameters<typeof handleExtractAnimations>[0])
);

// --- Tool 3: Catalog Component ---
server.tool(
  "di_catalog_component",
  `Save an extracted animation component to the local design library database.

Generates structured markdown documentation and auto-rates the component
for reusability, premium feel, complexity, and performance impact.

Args:
  - component_data (string, required): JSON of ExtractedComponent from di_extract_animations
  - name_override (string): Override auto-generated name
  - category_override (string): Override auto-detected category
  - custom_tags (string[]): Additional tags
  - reusability_rating (1-5): Manual reusability score
  - premium_feel_rating (1-5): Manual premium feel score
  - notes (string): Personal notes`,
  CatalogComponentInputSchema.shape,
  async (params) => handleCatalogComponent(params as Parameters<typeof handleCatalogComponent>[0])
);

// --- Tool 4: Search Library ---
server.tool(
  "di_search_library",
  `Search and browse the saved component library with flexible filters.

Supports filtering by: text query, category, animation library, trigger type,
tags, reusability rating, premium feel rating, and complexity.

Args:
  - query (string): Free-text search
  - category (string): Filter by category (hero, text-reveal, parallax, etc.)
  - library (string): Filter by animation library (gsap, framer-motion, css-native, etc.)
  - trigger (string): Filter by trigger type
  - tags (string[]): Filter by tags (AND logic)
  - min_reusability (1-5): Minimum reusability rating
  - min_premium_feel (1-5): Minimum premium feel rating
  - max_complexity (1-5): Maximum complexity rating
  - limit (number): Results per page (default: 10)
  - offset (number): Pagination offset (default: 0)
  - response_format ("markdown" | "json"): Output format (default: markdown)`,
  SearchLibraryInputSchema.shape,
  async (params) => handleSearchLibrary(params as Parameters<typeof handleSearchLibrary>[0])
);

// --- Tool 5: Capture and Catalog (Full Pipeline) ---
server.tool(
  "di_capture_and_catalog",
  `One-shot pipeline: scroll-capture a website, extract all animated components,
and save them to the design library.

Args:
  - url (string, required): Website URL to capture
  - custom_tags (string[]): Tags to apply to all captured components
  - category_hint (string): Category hint for classification
  - max_components (number): Max components to extract (default: 10)
  - notes (string): Notes to attach to all components`,
  CaptureAndCatalogInputSchema.shape,
  async (params) => handleCaptureAndCatalog(params as Parameters<typeof handleCaptureAndCatalog>[0])
);

// --- Tool 6: Delete Component ---
server.tool(
  "di_delete_component",
  `Delete a component from the design library by its UUID.

Args:
  - component_id (string, required): UUID of the component
  - confirm (boolean, required): Must be true to confirm deletion`,
  DeleteComponentInputSchema.shape,
  async (params) => handleDeleteComponent(params as Parameters<typeof handleDeleteComponent>[0])
);

// --- Tool 7: Library Stats ---
server.tool(
  "di_library_stats",
  `Get statistics about your design component library.

Returns: Total components, breakdown by category, library, source URL, and top tags.
No parameters needed.`,
  async () => handleLibraryStats()
);

// =============================================================================
// Transport Setup
// =============================================================================

async function runStdio(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Design Intelligence MCP server running on stdio");
}

async function runHTTP(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.post("/mcp", async (req, res) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => transport.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  const port = parseInt(process.env.PORT || "3100");
  app.listen(port, () => {
    console.error(`Design Intelligence MCP server running on http://localhost:${port}/mcp`);
  });
}

// Cleanup on exit
process.on("SIGINT", async () => {
  await closeBrowser();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await closeBrowser();
  process.exit(0);
});

// Choose transport
const transport = process.env.TRANSPORT || "stdio";
if (transport === "http") {
  runHTTP().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
  });
} else {
  runStdio().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
  });
}
