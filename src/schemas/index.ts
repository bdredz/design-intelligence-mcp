// =============================================================================
// design-intelligence-mcp-server/src/schemas/index.ts
// Zod validation schemas for all MCP tool inputs
// =============================================================================

import { z } from "zod";

// --- Shared Enums ---

export const AnimationLibraryEnum = z.enum([
  "gsap", "gsap-scrolltrigger", "framer-motion", "lenis",
  "locomotive-scroll", "aos", "animate.css", "motion-one",
  "popmotion", "react-spring", "css-native", "scroll-driven-api", "unknown"
]);

export const ComponentCategoryEnum = z.enum([
  "hero", "navigation", "text-reveal", "parallax", "scroll-progress",
  "image-gallery", "card-animation", "page-transition", "loading",
  "hover-effect", "background-effect", "cursor-effect", "3d-transform",
  "morphing", "counter", "timeline", "accordion", "marquee",
  "sticky-section", "split-text", "gradient-animation", "particle-effect", "other"
]);

export const AnimationTriggerEnum = z.enum([
  "scroll-into-view", "scroll-position", "scroll-progress", "page-load",
  "hover", "click", "time-delay", "viewport-enter", "viewport-exit", "continuous"
]);

// =============================================================================
// Tool 1: di_scroll_capture
// Navigates to a URL, scrolls through the page, and captures animation events
// =============================================================================
export const ScrollCaptureInputSchema = z.object({
  url: z.string()
    .url("Must be a valid URL")
    .describe("The full URL of the website to capture (e.g., 'https://www.cosmos.so/')"),

  viewport_width: z.number()
    .int().min(320).max(3840)
    .default(1440)
    .describe("Viewport width in pixels (default: 1440)"),

  viewport_height: z.number()
    .int().min(480).max(2160)
    .default(900)
    .describe("Viewport height in pixels (default: 900)"),

  scroll_step_px: z.number()
    .int().min(50).max(500)
    .default(100)
    .describe("Pixels to scroll per step (default: 100). Smaller = more granular detection but slower"),

  scroll_delay_ms: z.number()
    .int().min(100).max(2000)
    .default(300)
    .describe("Delay between scroll steps in ms (default: 300). Higher = more time for animations to trigger"),

  capture_screenshots: z.boolean()
    .default(true)
    .describe("Whether to capture screenshots at key animation points (default: true)"),

  max_scroll_depth: z.number()
    .int().min(1000).max(50000)
    .optional()
    .describe("Max scroll depth in pixels. Omit to scroll entire page"),

  wait_for_load_ms: z.number()
    .int().min(1000).max(30000)
    .default(5000)
    .describe("Time to wait after page load before starting scroll (default: 5000ms)")
}).strict();

export type ScrollCaptureInput = z.infer<typeof ScrollCaptureInputSchema>;

// =============================================================================
// Tool 2: di_extract_animations
// Extracts animation code and configuration from captured scroll data
// =============================================================================
export const ExtractAnimationsInputSchema = z.object({
  url: z.string()
    .url("Must be a valid URL")
    .describe("The URL to extract animations from (must have been captured first with di_scroll_capture, or will auto-capture)"),

  scroll_capture_data: z.string()
    .optional()
    .describe("JSON string of ScrollCaptureResult from di_scroll_capture. If omitted, will run a fresh scroll capture."),

  target_selectors: z.array(z.string())
    .optional()
    .describe("Specific CSS selectors to focus extraction on. Omit to extract all detected animated elements."),

  include_html: z.boolean()
    .default(true)
    .describe("Include cleaned HTML of animated components (default: true)"),

  include_css: z.boolean()
    .default(true)
    .describe("Include relevant CSS rules (default: true)"),

  include_js: z.boolean()
    .default(true)
    .describe("Include JavaScript/animation configuration code (default: true)")
}).strict();

export type ExtractAnimationsInput = z.infer<typeof ExtractAnimationsInputSchema>;

// =============================================================================
// Tool 3: di_catalog_component
// Generates structured markdown and saves to the library database
// =============================================================================
export const CatalogComponentInputSchema = z.object({
  component_data: z.string()
    .describe("JSON string of ExtractedComponent from di_extract_animations"),

  name_override: z.string()
    .max(200)
    .optional()
    .describe("Override the auto-generated component name"),

  category_override: ComponentCategoryEnum
    .optional()
    .describe("Override the auto-detected category"),

  custom_tags: z.array(z.string().max(50))
    .max(20)
    .optional()
    .describe("Additional tags to add beyond auto-detected ones"),

  reusability_rating: z.number()
    .int().min(1).max(5)
    .optional()
    .describe("Manual reusability rating (1-5). Auto-rated if omitted."),

  premium_feel_rating: z.number()
    .int().min(1).max(5)
    .optional()
    .describe("Manual premium feel rating (1-5). Auto-rated if omitted."),

  notes: z.string()
    .max(2000)
    .optional()
    .describe("Personal notes about this component (e.g., 'Use for SaaS hero sections')")
}).strict();

export type CatalogComponentInput = z.infer<typeof CatalogComponentInputSchema>;

// =============================================================================
// Tool 4: di_search_library
// Search and retrieve components from the saved library
// =============================================================================
export const SearchLibraryInputSchema = z.object({
  query: z.string()
    .max(500)
    .optional()
    .describe("Free-text search across component names, descriptions, tags, and source URLs"),

  category: ComponentCategoryEnum
    .optional()
    .describe("Filter by component category"),

  library: AnimationLibraryEnum
    .optional()
    .describe("Filter by animation library used"),

  trigger: AnimationTriggerEnum
    .optional()
    .describe("Filter by animation trigger type"),

  tags: z.array(z.string())
    .optional()
    .describe("Filter by tags (AND logic — all tags must match)"),

  min_reusability: z.number()
    .int().min(1).max(5)
    .optional()
    .describe("Minimum reusability rating (1-5)"),

  min_premium_feel: z.number()
    .int().min(1).max(5)
    .optional()
    .describe("Minimum premium feel rating (1-5)"),

  max_complexity: z.number()
    .int().min(1).max(5)
    .optional()
    .describe("Maximum complexity rating (1-5)"),

  source_url: z.string()
    .optional()
    .describe("Filter by source website URL (partial match)"),

  limit: z.number()
    .int().min(1).max(50)
    .default(10)
    .describe("Max results to return (default: 10)"),

  offset: z.number()
    .int().min(0)
    .default(0)
    .describe("Pagination offset (default: 0)"),

  response_format: z.enum(["markdown", "json"])
    .default("markdown")
    .describe("Output format: 'markdown' for readable docs, 'json' for structured data")
}).strict();

export type SearchLibraryInput = z.infer<typeof SearchLibraryInputSchema>;

// =============================================================================
// Tool 5: di_capture_and_catalog (convenience workflow tool)
// Full pipeline: capture → extract → catalog in one call
// =============================================================================
export const CaptureAndCatalogInputSchema = z.object({
  url: z.string()
    .url("Must be a valid URL")
    .describe("The full URL of the website to capture and catalog"),

  custom_tags: z.array(z.string().max(50))
    .max(20)
    .optional()
    .describe("Tags to apply to all captured components"),

  category_hint: ComponentCategoryEnum
    .optional()
    .describe("Hint for component categorization (still auto-detects if possible)"),

  max_components: z.number()
    .int().min(1).max(50)
    .default(10)
    .describe("Maximum number of components to extract and catalog (default: 10)"),

  notes: z.string()
    .max(2000)
    .optional()
    .describe("Notes to attach to all captured components")
}).strict();

export type CaptureAndCatalogInput = z.infer<typeof CaptureAndCatalogInputSchema>;

// =============================================================================
// Tool 6: di_delete_component
// Remove a component from the library
// =============================================================================
export const DeleteComponentInputSchema = z.object({
  component_id: z.string()
    .uuid("Must be a valid UUID")
    .describe("The UUID of the component to delete"),

  confirm: z.boolean()
    .describe("Must be true to confirm deletion")
}).strict();

export type DeleteComponentInput = z.infer<typeof DeleteComponentInputSchema>;
