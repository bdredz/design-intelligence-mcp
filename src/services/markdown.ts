// =============================================================================
// design-intelligence-mcp-server/src/services/markdown.ts
// Generates structured markdown documentation for cataloged components
// =============================================================================

import type { ExtractedComponent, ComponentRatings } from "../types.js";

/**
 * Generate structured markdown documentation for a component.
 * This is what gets stored in the DB and returned in search results.
 *
 * The markdown format is designed to be:
 * 1. Human-readable for browsing the library
 * 2. Machine-parseable by coding agents for implementation
 * 3. Searchable via full-text queries
 */
export function generateComponentMarkdown(
  component: ExtractedComponent,
  ratings: ComponentRatings,
  notes?: string
): string {
  const lines: string[] = [];

  // --- Header ---
  lines.push(`## ${component.name}`);
  lines.push("");
  lines.push(`**Source:** [${component.sourceUrl}](${component.sourceUrl})`);
  lines.push(`**Category:** ${formatCategory(component.category)}`);
  lines.push(`**Animation Library:** ${formatLibrary(component.library)}`);
  lines.push(`**Trigger:** ${formatTrigger(component.behavior.trigger)}`);
  lines.push(`**Tags:** ${component.tags.map((t) => `\`${t}\``).join(", ")}`);
  lines.push("");

  // --- Ratings ---
  lines.push("### Ratings");
  lines.push(`- **Reusability:** ${starRating(ratings.reusability)} (${ratings.reusability}/5)`);
  lines.push(`- **Premium Feel:** ${starRating(ratings.premiumFeel)} (${ratings.premiumFeel}/5)`);
  lines.push(`- **Complexity:** ${starRating(ratings.complexity)} (${ratings.complexity}/5)`);
  lines.push(`- **Performance Impact:** ${starRating(ratings.performanceImpact)} (${ratings.performanceImpact}/5)`);
  lines.push("");

  // --- Behavior Description ---
  lines.push("### Animation Behavior");
  lines.push(component.behavior.description);
  lines.push("");

  if (component.behavior.scrollRange) {
    lines.push(`**Scroll Range:** ${component.behavior.scrollRange.start}px → ${component.behavior.scrollRange.end}px`);
  }
  if (component.behavior.duration) {
    lines.push(`**Duration:** ${component.behavior.duration}`);
  }
  if (component.behavior.easing) {
    lines.push(`**Easing:** ${component.behavior.easing}`);
  }
  if (component.behavior.delay) {
    lines.push(`**Delay:** ${component.behavior.delay}`);
  }
  if (component.behavior.stagger) {
    lines.push(`**Stagger:** ${component.behavior.stagger.amount}ms${component.behavior.stagger.from ? ` from ${component.behavior.stagger.from}` : ""}`);
  }
  if (component.behavior.scrubbed) {
    lines.push(`**Scrubbed:** Yes (tied to scroll position)`);
  }
  lines.push("");

  // --- Property Animations ---
  if (component.behavior.properties.length > 0) {
    lines.push("### Property Animations");
    lines.push("| Property | From | To |");
    lines.push("|----------|------|----|");
    for (const prop of component.behavior.properties) {
      lines.push(`| \`${prop.property}\` | \`${prop.from}\` | \`${prop.to}\` |`);
    }
    lines.push("");
  }

  // --- CSS Selector ---
  lines.push("### Selector");
  lines.push(`\`\`\`css\n${component.rootSelector}\n\`\`\``);
  lines.push("");

  // --- HTML ---
  if (component.html) {
    lines.push("### HTML");
    lines.push("```html");
    lines.push(truncateCode(component.html, 3000));
    lines.push("```");
    lines.push("");
  }

  // --- CSS ---
  if (component.css) {
    lines.push("### CSS");
    lines.push("```css");
    lines.push(truncateCode(component.css, 3000));
    lines.push("```");
    lines.push("");
  }

  // --- JS ---
  if (component.js) {
    lines.push("### JavaScript / Animation Config");
    lines.push("```javascript");
    lines.push(truncateCode(component.js, 3000));
    lines.push("```");
    lines.push("");
  }

  // --- Notes ---
  if (notes) {
    lines.push("### Notes");
    lines.push(notes);
    lines.push("");
  }

  // --- Implementation Hints ---
  lines.push("### Implementation Hints");
  lines.push(generateImplementationHints(component));
  lines.push("");

  return lines.join("\n");
}

// --- Formatting Helpers ---

function formatCategory(category: string): string {
  return category
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function formatLibrary(lib: string): string {
  const map: Record<string, string> = {
    gsap: "GSAP",
    "gsap-scrolltrigger": "GSAP + ScrollTrigger",
    "framer-motion": "Framer Motion",
    lenis: "Lenis (Smooth Scroll)",
    "locomotive-scroll": "Locomotive Scroll",
    aos: "AOS (Animate On Scroll)",
    "animate.css": "Animate.css",
    "motion-one": "Motion One",
    popmotion: "Popmotion",
    "react-spring": "React Spring",
    "css-native": "Native CSS",
    "scroll-driven-api": "CSS Scroll-Driven Animations",
    unknown: "Unknown / Custom",
  };
  return map[lib] || lib;
}

function formatTrigger(trigger: string): string {
  return trigger
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function starRating(n: number): string {
  return "★".repeat(n) + "☆".repeat(5 - n);
}

function truncateCode(code: string, maxChars: number): string {
  if (code.length <= maxChars) return code;
  return code.slice(0, maxChars) + "\n/* ... truncated ... */";
}

/**
 * Generate implementation hints based on the component's characteristics.
 * These help coding agents know how to reproduce the effect.
 */
function generateImplementationHints(component: ExtractedComponent): string {
  const hints: string[] = [];

  // Library-specific hints
  switch (component.library) {
    case "gsap":
    case "gsap-scrolltrigger":
      hints.push("- Requires GSAP library (`npm install gsap`)");
      if (component.library === "gsap-scrolltrigger") {
        hints.push("- Requires ScrollTrigger plugin: `gsap.registerPlugin(ScrollTrigger)`");
      }
      break;
    case "framer-motion":
      hints.push("- Requires Framer Motion (`npm install framer-motion`)");
      hints.push("- Use `<motion.div>` wrapper with `whileInView` prop for scroll triggers");
      break;
    case "lenis":
      hints.push("- Requires Lenis for smooth scroll (`npm install lenis`)");
      hints.push("- Initialize Lenis on page load and call `raf()` in animation loop");
      break;
    case "aos":
      hints.push("- Requires AOS (`npm install aos`)");
      hints.push("- Initialize with `AOS.init()` on page load");
      break;
    case "css-native":
      hints.push("- Pure CSS implementation — no JS library needed");
      hints.push("- Uses native CSS animations/transitions");
      break;
    case "scroll-driven-api":
      hints.push("- Uses CSS Scroll-Driven Animations API (modern browsers only)");
      hints.push("- Requires `animation-timeline: scroll()` or `view()`");
      hints.push("- Consider GSAP fallback for broader browser support");
      break;
  }

  // Trigger-specific hints
  switch (component.behavior.trigger) {
    case "scroll-into-view":
      hints.push("- Use IntersectionObserver or ScrollTrigger for activation");
      break;
    case "scroll-progress":
      hints.push("- Animation is scrubbed to scroll position (not time-based)");
      hints.push("- Use GSAP ScrollTrigger with `scrub: true` or CSS `animation-timeline`");
      break;
  }

  // Stagger hints
  if (component.behavior.stagger) {
    hints.push(`- Uses stagger effect (${component.behavior.stagger.amount}ms between elements)`);
    hints.push("- Split text elements or child elements need to be individually wrapped");
  }

  // Reusability hints
  if (component.tags.includes("split-text") || component.tags.includes("text-reveal")) {
    hints.push("- Text splitting: use SplitType or GSAP SplitText plugin to split into chars/words/lines");
  }

  return hints.join("\n");
}
