// =============================================================================
// design-intelligence-mcp-server/src/types.ts
// Core type definitions for the Design Intelligence MCP Server
// =============================================================================

// --- Scroll Capture Types ---

export interface ScrollPosition {
  y: number;
  viewportHeight: number;
  totalHeight: number;
  scrollPercentage: number;
}

export interface AnimationEvent {
  /** Scroll Y position when this event was detected */
  scrollY: number;
  /** CSS selector path to the animated element */
  selector: string;
  /** Type of animation event detected */
  eventType: AnimationEventType;
  /** Details about what changed */
  details: AnimationEventDetails;
  /** Timestamp in ms from scroll start */
  timestamp: number;
}

export type AnimationEventType =
  | "class-change"        // Element gained/lost CSS classes
  | "style-mutation"      // Inline style changed (opacity, transform, etc.)
  | "intersection"        // Element entered/exited viewport
  | "css-animation-start" // CSS @keyframes animation started
  | "css-transition"      // CSS transition triggered
  | "gsap-tween"          // GSAP animation detected
  | "framer-motion"       // Framer Motion variant change
  | "scroll-driven";      // CSS scroll-driven animation (scroll-timeline)

export interface AnimationEventDetails {
  /** Classes added to the element */
  classesAdded?: string[];
  /** Classes removed from the element */
  classesRemoved?: string[];
  /** Style properties that changed: { property: { from, to } } */
  styleChanges?: Record<string, { from: string; to: string }>;
  /** Computed animation properties */
  animationName?: string;
  animationDuration?: string;
  animationTimingFunction?: string;
  animationDelay?: string;
  /** Transition properties */
  transitionProperty?: string;
  transitionDuration?: string;
  transitionTimingFunction?: string;
  /** GSAP-specific data */
  gsapConfig?: {
    duration?: number;
    ease?: string;
    stagger?: number;
    scrollTrigger?: {
      start?: string;
      end?: string;
      scrub?: boolean | number;
    };
  };
  /** Framer Motion variant data */
  framerVariant?: {
    initial?: Record<string, unknown>;
    animate?: Record<string, unknown>;
    transition?: Record<string, unknown>;
  };
  /** Intersection observer data */
  intersectionRatio?: number;
  isIntersecting?: boolean;
}

export interface ScrollCaptureResult {
  url: string;
  capturedAt: string;
  viewportWidth: number;
  viewportHeight: number;
  totalScrollHeight: number;
  scrollSteps: number;
  /** All animation events detected during scroll */
  events: AnimationEvent[];
  /** Animation libraries detected on the page */
  detectedLibraries: AnimationLibrary[];
  /** Screenshots at key scroll positions (base64) */
  screenshots: ScrollScreenshot[];
}

export interface ScrollScreenshot {
  scrollY: number;
  scrollPercentage: number;
  base64: string;
  /** Animation events that occurred near this scroll position */
  nearbyEvents: number; // count of events within ±50px
}

// --- Animation Extraction Types ---

export type AnimationLibrary =
  | "gsap"
  | "gsap-scrolltrigger"
  | "framer-motion"
  | "lenis"
  | "locomotive-scroll"
  | "aos"
  | "animate.css"
  | "motion-one"
  | "popmotion"
  | "react-spring"
  | "css-native"
  | "scroll-driven-api"
  | "unknown";

export interface ExtractedComponent {
  /** Unique ID for this component */
  id: string;
  /** Human-readable name derived from analysis */
  name: string;
  /** Source URL */
  sourceUrl: string;
  /** CSS selector to locate the component root */
  rootSelector: string;
  /** HTML of the component (cleaned) */
  html: string;
  /** Relevant CSS rules affecting this component */
  css: string;
  /** JavaScript/animation configuration code */
  js: string;
  /** Animation library used */
  library: AnimationLibrary;
  /** Animation behavior description */
  behavior: AnimationBehavior;
  /** Component category */
  category: ComponentCategory;
  /** Tags for search/filtering */
  tags: string[];
  /** Screenshot of component in animated state (base64) */
  screenshot?: string;
}

export interface AnimationBehavior {
  /** What triggers the animation */
  trigger: AnimationTrigger;
  /** Scroll position range where animation is active (if scroll-triggered) */
  scrollRange?: { start: number; end: number };
  /** Description of what the animation does */
  description: string;
  /** Individual property animations */
  properties: PropertyAnimation[];
  /** Timing details */
  duration?: string;
  delay?: string;
  easing?: string;
  /** Stagger config if multiple elements animate */
  stagger?: {
    amount: number;
    from?: string;
  };
  /** Whether animation repeats */
  repeats: boolean;
  /** Whether animation is tied to scroll position (scrub) */
  scrubbed: boolean;
}

export type AnimationTrigger =
  | "scroll-into-view"     // IntersectionObserver / ScrollTrigger
  | "scroll-position"      // Based on absolute scroll Y
  | "scroll-progress"      // Scrubbed to scroll percentage
  | "page-load"            // Fires on DOMContentLoaded
  | "hover"                // Mouse hover
  | "click"                // User click
  | "time-delay"           // setTimeout/setInterval
  | "viewport-enter"       // Element enters viewport
  | "viewport-exit"        // Element exits viewport
  | "continuous";          // Always running (e.g., background particles)

export interface PropertyAnimation {
  property: string;   // e.g., "opacity", "transform.translateY", "scale"
  from: string;
  to: string;
  unit?: string;
}

export type ComponentCategory =
  | "hero"
  | "navigation"
  | "text-reveal"
  | "parallax"
  | "scroll-progress"
  | "image-gallery"
  | "card-animation"
  | "page-transition"
  | "loading"
  | "hover-effect"
  | "background-effect"
  | "cursor-effect"
  | "3d-transform"
  | "morphing"
  | "counter"
  | "timeline"
  | "accordion"
  | "marquee"
  | "sticky-section"
  | "split-text"
  | "gradient-animation"
  | "particle-effect"
  | "other";

// --- Catalog/Library Types ---

export interface CatalogEntry {
  /** UUID */
  id: string;
  /** Component data */
  component: ExtractedComponent;
  /** Structured markdown documentation */
  markdown: string;
  /** Quality/reusability ratings */
  ratings: ComponentRatings;
  /** When this was captured */
  capturedAt: string;
  /** Last updated */
  updatedAt: string;
}

export interface ComponentRatings {
  /** How easily this can be reused in other projects (1-5) */
  reusability: number;
  /** Complexity of implementation (1-5, 5 = most complex) */
  complexity: number;
  /** How premium/unique this animation feels (1-5) */
  premiumFeel: number;
  /** Performance impact estimate (1-5, 5 = heaviest) */
  performanceImpact: number;
}

// --- Search/Query Types ---

export interface LibrarySearchParams {
  query?: string;
  category?: ComponentCategory;
  library?: AnimationLibrary;
  trigger?: AnimationTrigger;
  tags?: string[];
  minReusability?: number;
  minPremiumFeel?: number;
  maxComplexity?: number;
  limit?: number;
  offset?: number;
}

export interface LibrarySearchResult {
  total: number;
  count: number;
  offset: number;
  entries: CatalogEntry[];
  hasMore: boolean;
  nextOffset?: number;
}

// --- Database Schema Constants ---

export const DB_TABLES = {
  COMPONENTS: "components",
  TAGS: "tags",
  COMPONENT_TAGS: "component_tags",
  SCREENSHOTS: "screenshots",
} as const;
