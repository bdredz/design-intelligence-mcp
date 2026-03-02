// =============================================================================
// design-intelligence-mcp-server/src/tools/index.ts
// MCP Tool handler implementations
// =============================================================================

import { v4 as uuid } from "uuid";
import { CHARACTER_LIMIT } from "../constants.js";
import type {
  ScrollCaptureResult,
  ExtractedComponent,
  CatalogEntry,
  ComponentRatings,
  AnimationEvent,
} from "../types.js";
import type {
  ScrollCaptureInput,
  ExtractAnimationsInput,
  CatalogComponentInput,
  SearchLibraryInput,
  CaptureAndCatalogInput,
  DeleteComponentInput,
} from "../schemas/index.js";
import {
  performScrollCapture,
  extractComponentsFromUrl,
} from "../services/browser.js";
import {
  saveComponent,
  searchComponents,
  deleteComponent,
  getLibraryStats,
} from "../services/database.js";
import { generateComponentMarkdown } from "../services/markdown.js";

// Helper: create MCP text result with correct literal type
type ToolResult = { content: [{ type: "text"; text: string }] };
const mkResult = (text: string): ToolResult => ({ content: [{ type: "text" as const, text }] });

// =============================================================================
// Tool 1: di_scroll_capture
// =============================================================================

export async function handleScrollCapture(
  params: ScrollCaptureInput
): Promise<ToolResult> {
  try {
    const result: ScrollCaptureResult = await performScrollCapture(params.url, {
      viewportWidth: params.viewport_width,
      viewportHeight: params.viewport_height,
      scrollStepPx: params.scroll_step_px,
      scrollDelayMs: params.scroll_delay_ms,
      captureScreenshots: params.capture_screenshots,
      maxScrollDepth: params.max_scroll_depth,
      waitForLoadMs: params.wait_for_load_ms,
    });

    const summary = {
      url: result.url,
      capturedAt: result.capturedAt,
      totalScrollHeight: result.totalScrollHeight,
      scrollSteps: result.scrollSteps,
      totalAnimationEvents: result.events.length,
      detectedLibraries: result.detectedLibraries,
      screenshotsCaptured: result.screenshots.length,
      eventBreakdown: summarizeEvents(result.events),
      events: result.events.slice(0, 100),
    };

    const text = JSON.stringify(summary, null, 2);
    return mkResult(
      text.length > CHARACTER_LIMIT
        ? text.slice(0, CHARACTER_LIMIT) +
            "\n\n[TRUNCATED — use target_selectors in di_extract_animations to focus on specific elements]"
        : text
    );
  } catch (error) {
    return mkResult(
      `Error capturing scroll data from ${params.url}: ${(error as Error).message}. ` +
        "Suggestions: (1) Check the URL is accessible, (2) Increase wait_for_load_ms for slow-loading sites, " +
        "(3) Some sites may block headless browsers — try a different URL."
    );
  }
}

// =============================================================================
// Tool 2: di_extract_animations
// =============================================================================

export async function handleExtractAnimations(
  params: ExtractAnimationsInput
): Promise<ToolResult> {
  try {
    let scrollData: ScrollCaptureResult;

    if (params.scroll_capture_data) {
      scrollData = JSON.parse(params.scroll_capture_data) as ScrollCaptureResult;
    } else {
      scrollData = await performScrollCapture(params.url);
    }

    const selectors = params.target_selectors ?? getUniqueSelectors(scrollData.events).slice(0, 20);

    // Extract real HTML/CSS/JS for all selectors
    let extractionResults = new Map<string, { html: string; css: string; js: string }>();
    if (selectors.length > 0 && (params.include_html || params.include_css || params.include_js)) {
      try {
        extractionResults = await extractComponentsFromUrl(params.url, selectors);
      } catch {
        // Extraction failed, proceed with empty content
      }
    }

    const components: ExtractedComponent[] = [];

    for (const selector of selectors) {
      const events = scrollData.events.filter((e) => e.selector === selector);
      if (events.length === 0) continue;

      const extracted = extractionResults.get(selector) || { html: "", css: "", js: "" };

      const component: ExtractedComponent = {
        id: uuid(),
        name: generateComponentName(selector, events),
        sourceUrl: params.url,
        rootSelector: selector,
        html: params.include_html ? extracted.html || "" : "",
        css: params.include_css ? extracted.css || "" : "",
        js: params.include_js ? extracted.js || "" : "",
        library: inferLibrary(events, scrollData.detectedLibraries),
        category: inferCategory(selector, events),
        behavior: {
          trigger: inferTrigger(events),
          description: generateBehaviorDescription(events),
          properties: extractPropertyAnimations(events),
          duration: events[0]?.details.animationDuration,
          easing:
            events[0]?.details.animationTimingFunction ||
            events[0]?.details.transitionTimingFunction,
          repeats: false,
          scrubbed: events.some((e) => e.details.gsapConfig?.scrollTrigger?.scrub === true),
        },
        tags: generateTags(selector, events, scrollData.detectedLibraries),
      };

      components.push(component);
    }

    const output = {
      url: params.url,
      componentsExtracted: components.length,
      detectedLibraries: scrollData.detectedLibraries,
      components,
    };

    return mkResult(JSON.stringify(output, null, 2));
  } catch (error) {
    return mkResult(
      `Error extracting animations: ${(error as Error).message}. ` +
        "Suggestions: (1) Run di_scroll_capture first and pass the result, " +
        "(2) Specify target_selectors to focus on specific elements."
    );
  }
}

// =============================================================================
// Tool 3: di_catalog_component
// =============================================================================

export async function handleCatalogComponent(
  params: CatalogComponentInput
): Promise<ToolResult> {
  try {
    const component: ExtractedComponent = JSON.parse(params.component_data);

    if (params.name_override) component.name = params.name_override;
    if (params.category_override) component.category = params.category_override;
    if (params.custom_tags) {
      component.tags = [...new Set([...component.tags, ...params.custom_tags])];
    }

    const ratings: ComponentRatings = {
      reusability: params.reusability_rating ?? autoRateReusability(component),
      premiumFeel: params.premium_feel_rating ?? autoRatePremiumFeel(component),
      complexity: autoRateComplexity(component),
      performanceImpact: autoRatePerformance(component),
    };

    const markdown = generateComponentMarkdown(component, ratings, params.notes);

    const entry: CatalogEntry = {
      id: component.id || uuid(),
      component,
      markdown,
      ratings,
      capturedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    saveComponent(entry);

    return mkResult(
      `Component "${component.name}" saved to library.\n\n` +
        `ID: ${entry.id}\n` +
        `Category: ${component.category}\n` +
        `Library: ${component.library}\n` +
        `Tags: ${component.tags.join(", ")}\n` +
        `Ratings: Reusability ${ratings.reusability}/5, Premium ${ratings.premiumFeel}/5\n\n` +
        `---\n\n${markdown}`
    );
  } catch (error) {
    return mkResult(
      `Error cataloging component: ${(error as Error).message}. ` +
        "Ensure component_data is valid JSON from di_extract_animations."
    );
  }
}

// =============================================================================
// Tool 4: di_search_library
// =============================================================================

export async function handleSearchLibrary(
  params: SearchLibraryInput
): Promise<ToolResult> {
  try {
    const result = searchComponents({
      query: params.query,
      category: params.category,
      library: params.library,
      trigger: params.trigger,
      tags: params.tags,
      minReusability: params.min_reusability,
      minPremiumFeel: params.min_premium_feel,
      maxComplexity: params.max_complexity,
      limit: params.limit,
      offset: params.offset,
    });

    if (result.total === 0) {
      return mkResult(
        "No components found matching your search criteria. " +
          "Try broadening your search or use di_scroll_capture to add new components."
      );
    }

    if (params.response_format === "json") {
      return mkResult(JSON.stringify(result, null, 2));
    }

    const lines: string[] = [
      `# Design Library Search Results`,
      `**Found:** ${result.total} components | **Showing:** ${result.count} (offset ${result.offset})`,
      "",
    ];

    for (const entry of result.entries) {
      lines.push(entry.markdown);
      lines.push("---");
      lines.push("");
    }

    if (result.hasMore) {
      lines.push(
        `*More results available. Use offset=${result.nextOffset} to see next page.*`
      );
    }

    return mkResult(lines.join("\n"));
  } catch (error) {
    return mkResult(`Error searching library: ${(error as Error).message}.`);
  }
}

// =============================================================================
// Tool 5: di_capture_and_catalog
// =============================================================================

export async function handleCaptureAndCatalog(
  params: CaptureAndCatalogInput
): Promise<ToolResult> {
  try {
    const scrollData = await performScrollCapture(params.url);

    const selectors = getUniqueSelectors(scrollData.events).slice(0, params.max_components);

    if (selectors.length === 0) {
      return mkResult(
        `No animation events detected on ${params.url}. ` +
          "This could mean: (1) The site uses canvas/WebGL animations not detectable via DOM, " +
          "(2) Animations only trigger on specific interactions, " +
          "(3) The page needs more load time — try with higher wait_for_load_ms."
      );
    }

    // Extract real HTML/CSS/JS for all selectors
    let extractionResults = new Map<string, { html: string; css: string; js: string }>();
    try {
      extractionResults = await extractComponentsFromUrl(params.url, selectors);
    } catch {
      // Continue without extraction
    }

    const cataloged: string[] = [];

    for (const selector of selectors) {
      const events = scrollData.events.filter((e) => e.selector === selector);
      if (events.length === 0) continue;

      const extracted = extractionResults.get(selector) || { html: "", css: "", js: "" };

      const component: ExtractedComponent = {
        id: uuid(),
        name: generateComponentName(selector, events),
        sourceUrl: params.url,
        rootSelector: selector,
        html: extracted.html || "",
        css: extracted.css || "",
        js: extracted.js || "",
        library: inferLibrary(events, scrollData.detectedLibraries),
        category: params.category_hint ?? inferCategory(selector, events),
        behavior: {
          trigger: inferTrigger(events),
          description: generateBehaviorDescription(events),
          properties: extractPropertyAnimations(events),
          repeats: false,
          scrubbed: events.some((e) => e.details.gsapConfig?.scrollTrigger?.scrub === true),
        },
        tags: [
          ...generateTags(selector, events, scrollData.detectedLibraries),
          ...(params.custom_tags || []),
        ],
      };

      const ratings: ComponentRatings = {
        reusability: autoRateReusability(component),
        premiumFeel: autoRatePremiumFeel(component),
        complexity: autoRateComplexity(component),
        performanceImpact: autoRatePerformance(component),
      };

      const markdown = generateComponentMarkdown(component, ratings, params.notes);

      const entry: CatalogEntry = {
        id: component.id,
        component,
        markdown,
        ratings,
        capturedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      saveComponent(entry);
      cataloged.push(`- **${component.name}** (${component.category}, ${component.library})`);
    }

    return mkResult(
      `Captured and cataloged ${cataloged.length} components from ${params.url}\n\n` +
        `Libraries detected: ${scrollData.detectedLibraries.join(", ") || "none detected"}\n` +
        `Total animation events: ${scrollData.events.length}\n\n` +
        `Components saved:\n${cataloged.join("\n")}\n\n` +
        `Use di_search_library to browse and retrieve these components.`
    );
  } catch (error) {
    return mkResult(`Error in capture pipeline: ${(error as Error).message}.`);
  }
}

// =============================================================================
// Tool 6: di_delete_component
// =============================================================================

export async function handleDeleteComponent(
  params: DeleteComponentInput
): Promise<ToolResult> {
  if (!params.confirm) {
    return mkResult("Deletion not confirmed. Set confirm=true to delete the component.");
  }

  const deleted = deleteComponent(params.component_id);

  return mkResult(
    deleted
      ? `Component ${params.component_id} deleted from library.`
      : `Component ${params.component_id} not found in library.`
  );
}

// =============================================================================
// Tool 7: di_library_stats
// =============================================================================

export async function handleLibraryStats(): Promise<ToolResult> {
  const stats = getLibraryStats();
  return mkResult(JSON.stringify(stats, null, 2));
}

// =============================================================================
// Internal Helper Functions
// =============================================================================

function summarizeEvents(events: AnimationEvent[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of events) {
    counts[e.eventType] = (counts[e.eventType] || 0) + 1;
  }
  return counts;
}

function getUniqueSelectors(events: AnimationEvent[]): string[] {
  const selectorCounts = new Map<string, number>();
  for (const e of events) {
    selectorCounts.set(e.selector, (selectorCounts.get(e.selector) || 0) + 1);
  }
  return Array.from(selectorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([selector]) => selector);
}

function generateComponentName(selector: string, events: AnimationEvent[]): string {
  const parts = selector.split(/[>\s]+/).pop() || selector;
  const className = parts.replace(/[.#:]/g, " ").trim().split(/\s+/)[0] || "component";

  const types = new Set(events.map((e) => e.eventType));
  let prefix = "Animated";
  if (types.has("gsap-tween")) prefix = "GSAP";
  if (types.has("css-animation-start")) prefix = "CSS Animated";
  if (types.has("intersection")) prefix = "Scroll Revealed";

  return `${prefix} ${className.charAt(0).toUpperCase() + className.slice(1)}`;
}

function inferLibrary(
  events: AnimationEvent[],
  detectedLibraries: string[]
): ExtractedComponent["library"] {
  if (events.some((e) => e.eventType === "gsap-tween")) {
    return events.some((e) => e.details.gsapConfig?.scrollTrigger)
      ? "gsap-scrolltrigger"
      : "gsap";
  }
  if (events.some((e) => e.eventType === "framer-motion")) return "framer-motion";
  if (detectedLibraries.includes("aos")) return "aos";
  if (detectedLibraries.includes("locomotive-scroll")) return "locomotive-scroll";
  if (detectedLibraries.includes("lenis")) return "lenis";
  if (events.some((e) => e.eventType === "css-animation-start")) return "css-native";
  if (events.some((e) => e.eventType === "css-transition")) return "css-native";
  return "unknown";
}

function inferCategory(
  selector: string,
  events: AnimationEvent[]
): ExtractedComponent["category"] {
  const s = selector.toLowerCase();
  if (s.includes("hero") || s.includes("banner")) return "hero";
  if (s.includes("nav") || s.includes("header") || s.includes("menu")) return "navigation";
  if (
    s.includes("text") ||
    s.includes("heading") ||
    s.includes("title") ||
    s.includes("h1") ||
    s.includes("h2")
  )
    return "text-reveal";
  if (s.includes("parallax")) return "parallax";
  if (s.includes("card")) return "card-animation";
  if (s.includes("gallery") || s.includes("image") || s.includes("img")) return "image-gallery";
  if (s.includes("marquee") || s.includes("ticker")) return "marquee";
  if (s.includes("accordion") || s.includes("collapse")) return "accordion";
  if (s.includes("sticky")) return "sticky-section";
  if (s.includes("counter") || s.includes("number")) return "counter";
  if (s.includes("timeline")) return "timeline";
  if (s.includes("loader") || s.includes("loading")) return "loading";
  if (s.includes("cursor")) return "cursor-effect";

  for (const e of events) {
    if (e.details.classesAdded?.some((c) => c.includes("hero"))) return "hero";
    if (e.details.classesAdded?.some((c) => c.includes("reveal") || c.includes("fade")))
      return "text-reveal";
  }

  return "other";
}

function inferTrigger(events: AnimationEvent[]): ExtractedComponent["behavior"]["trigger"] {
  if (events.some((e) => e.details.gsapConfig?.scrollTrigger?.scrub)) return "scroll-progress";
  if (events.some((e) => e.details.gsapConfig?.scrollTrigger)) return "scroll-position";
  if (events.some((e) => e.eventType === "intersection" && e.details.isIntersecting))
    return "viewport-enter";
  if (events.some((e) => e.eventType === "intersection")) return "scroll-into-view";
  if (events.some((e) => e.eventType === "css-animation-start")) return "page-load";
  return "scroll-into-view";
}

function generateBehaviorDescription(events: AnimationEvent[]): string {
  const types = [...new Set(events.map((e) => e.eventType))];
  const parts: string[] = [];

  for (const event of events.slice(0, 5)) {
    if (event.details.classesAdded?.length) {
      parts.push(`Classes added: ${event.details.classesAdded.join(", ")}`);
    }
    if (event.details.styleChanges) {
      for (const [prop, change] of Object.entries(event.details.styleChanges)) {
        parts.push(`${prop}: ${change.from} → ${change.to}`);
      }
    }
    if (event.details.animationName) {
      parts.push(`Animation: ${event.details.animationName}`);
    }
  }

  return parts.length > 0
    ? parts.join("; ")
    : `Animation detected via ${types.join(", ")}`;
}

function extractPropertyAnimations(
  events: AnimationEvent[]
): ExtractedComponent["behavior"]["properties"] {
  const props: ExtractedComponent["behavior"]["properties"] = [];

  for (const event of events) {
    if (event.details.styleChanges) {
      for (const [property, change] of Object.entries(event.details.styleChanges)) {
        if (!props.some((p) => p.property === property)) {
          props.push({ property, from: change.from, to: change.to });
        }
      }
    }
  }

  return props;
}

function generateTags(
  selector: string,
  events: AnimationEvent[],
  detectedLibraries: string[]
): string[] {
  const tags = new Set<string>();

  for (const lib of detectedLibraries) tags.add(lib);

  for (const e of events) {
    tags.add(e.eventType);
    if (e.details.gsapConfig?.scrollTrigger) tags.add("scroll-trigger");
    if (e.details.gsapConfig?.stagger) tags.add("stagger");
    if (e.details.classesAdded?.some((c) => c.includes("split"))) tags.add("split-text");
  }

  const keywords = [
    "hero", "parallax", "text", "reveal", "fade", "slide",
    "card", "marquee", "sticky", "cursor", "loader",
  ];
  for (const kw of keywords) {
    if (selector.toLowerCase().includes(kw)) tags.add(kw);
  }

  for (const e of events) {
    if (e.details.styleChanges) {
      if (e.details.styleChanges.opacity) tags.add("fade");
      if (e.details.styleChanges.transform) tags.add("transform");
      if (e.details.styleChanges.clipPath) tags.add("clip-path");
    }
  }

  return Array.from(tags);
}

// --- Auto-rating helpers ---

function autoRateReusability(component: ExtractedComponent): number {
  let score = 3;
  if (component.rootSelector.split(">").length <= 2) score++;
  if (component.html.length < 1000) score++;
  if (["gsap", "css-native", "aos"].includes(component.library)) score++;
  return Math.min(5, Math.max(1, score));
}

function autoRatePremiumFeel(component: ExtractedComponent): number {
  let score = 2;
  if (component.behavior.stagger) score++;
  if (component.behavior.scrubbed) score++;
  if (component.behavior.properties.length > 2) score++;
  if (["gsap", "gsap-scrolltrigger", "framer-motion"].includes(component.library)) score++;
  return Math.min(5, Math.max(1, score));
}

function autoRateComplexity(component: ExtractedComponent): number {
  let score = 1;
  if (component.js.length > 500) score++;
  if (component.behavior.properties.length > 3) score++;
  if (component.behavior.stagger) score++;
  if (["gsap-scrolltrigger", "framer-motion"].includes(component.library)) score++;
  return Math.min(5, Math.max(1, score));
}

function autoRatePerformance(component: ExtractedComponent): number {
  let score = 1;
  for (const prop of component.behavior.properties) {
    if (["width", "height", "top", "left", "margin", "padding"].includes(prop.property)) {
      score += 2;
    }
  }
  if (component.behavior.scrubbed) score++;
  return Math.min(5, Math.max(1, score));
}
