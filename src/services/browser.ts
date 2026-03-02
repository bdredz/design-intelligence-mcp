// =============================================================================
// design-intelligence-mcp-server/src/services/browser.ts
// Playwright-based browser service for scroll capture and animation detection
// =============================================================================

import { chromium, Browser, Page, BrowserContext } from "playwright";
import type {
  ScrollCaptureResult,
  AnimationEvent,
  AnimationLibrary,
  ScrollScreenshot,
} from "../types.js";
import {
  DEFAULT_VIEWPORT,
  SCROLL_STEP_PX,
  SCROLL_STEP_DELAY_MS,
  SCREENSHOT_QUALITY,
  MAX_SCREENSHOTS_PER_PAGE,
  EVENT_PROXIMITY_PX,
} from "../constants.js";

let browser: Browser | null = null;

// =============================================================================
// Browser Lifecycle
// =============================================================================

export async function launchBrowser(): Promise<Browser> {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-blink-features=AutomationControlled",
      ],
    });
  }
  return browser;
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close();
    browser = null;
  }
}

// =============================================================================
// Core Scroll Capture
// =============================================================================

export async function performScrollCapture(
  url: string,
  options: {
    viewportWidth?: number;
    viewportHeight?: number;
    scrollStepPx?: number;
    scrollDelayMs?: number;
    captureScreenshots?: boolean;
    maxScrollDepth?: number;
    waitForLoadMs?: number;
  } = {}
): Promise<ScrollCaptureResult> {
  const {
    viewportWidth = DEFAULT_VIEWPORT.width,
    viewportHeight = DEFAULT_VIEWPORT.height,
    scrollStepPx = SCROLL_STEP_PX,
    scrollDelayMs = SCROLL_STEP_DELAY_MS,
    captureScreenshots = true,
    maxScrollDepth,
    waitForLoadMs = 5000,
  } = options;

  const b = await launchBrowser();
  const context: BrowserContext = await b.newContext({
    viewport: { width: viewportWidth, height: viewportHeight },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });

  const page: Page = await context.newPage();

  try {
    // Phase 1: Navigate and wait
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(waitForLoadMs);

    // Phase 2: Inject observers
    await injectAnimationObservers(page);

    // Phase 3: Detect libraries before scrolling
    const detectedLibraries = await detectAnimationLibraries(page);

    // Phase 4: Scroll and capture
    const totalHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    const maxScroll = maxScrollDepth
      ? Math.min(maxScrollDepth, totalHeight - viewportHeight)
      : totalHeight - viewportHeight;

    const events: AnimationEvent[] = [];
    const screenshots: ScrollScreenshot[] = [];
    let currentY = 0;
    let screenshotCount = 0;

    // Collect any events that fired during initial load
    const initialEvents = await page.evaluate(() => {
      // @ts-expect-error — injected global
      const captured = window.__designIntelEvents || [];
      // @ts-expect-error — injected global
      window.__designIntelEvents = [];
      return captured;
    }) as AnimationEvent[];
    for (const event of initialEvents) {
      event.scrollY = 0;
      events.push(event);
    }

    while (currentY <= maxScroll) {
      // Scroll using scrollTo with instant behavior to bypass custom scroll libs
      await page.evaluate((y: number) => {
        window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
      }, currentY);

      // Wait for animations to trigger
      await page.waitForTimeout(scrollDelayMs);

      // Collect new events from the page
      const newEvents = await page.evaluate(() => {
        // @ts-expect-error — injected global
        const captured = window.__designIntelEvents || [];
        // @ts-expect-error — injected global
        window.__designIntelEvents = [];
        return captured;
      }) as AnimationEvent[];

      // Tag events with current scroll position
      for (const event of newEvents) {
        event.scrollY = currentY;
        events.push(event);
      }

      // Capture screenshot if new animations detected
      if (
        captureScreenshots &&
        newEvents.length > 0 &&
        screenshotCount < MAX_SCREENSHOTS_PER_PAGE
      ) {
        try {
          const buffer = await page.screenshot({
            type: "jpeg",
            quality: SCREENSHOT_QUALITY,
          });
          screenshots.push({
            scrollY: currentY,
            scrollPercentage: Math.round((currentY / Math.max(maxScroll, 1)) * 100),
            base64: buffer.toString("base64"),
            nearbyEvents: events.filter(
              (e) => Math.abs(e.scrollY - currentY) <= EVENT_PROXIMITY_PX
            ).length,
          });
          screenshotCount++;
        } catch {
          // Screenshot failed, continue
        }
      }

      currentY += scrollStepPx;
    }

    return {
      url,
      capturedAt: new Date().toISOString(),
      viewportWidth,
      viewportHeight,
      totalScrollHeight: totalHeight,
      scrollSteps: Math.ceil(Math.max(maxScroll, 0) / scrollStepPx),
      events,
      detectedLibraries,
      screenshots,
    };
  } finally {
    await context.close();
  }
}

// =============================================================================
// Component Extraction from URL
// =============================================================================

/**
 * Navigates to a URL and extracts HTML/CSS/JS for the given selectors.
 * This is used by handleExtractAnimations to get real component code.
 */
export async function extractComponentsFromUrl(
  url: string,
  selectors: string[],
  options: {
    viewportWidth?: number;
    viewportHeight?: number;
    waitForLoadMs?: number;
  } = {}
): Promise<Map<string, { html: string; css: string; js: string }>> {
  const {
    viewportWidth = DEFAULT_VIEWPORT.width,
    viewportHeight = DEFAULT_VIEWPORT.height,
    waitForLoadMs = 3000,
  } = options;

  const b = await launchBrowser();
  const context: BrowserContext = await b.newContext({
    viewport: { width: viewportWidth, height: viewportHeight },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });

  const page: Page = await context.newPage();
  const results = new Map<string, { html: string; css: string; js: string }>();

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(waitForLoadMs);

    for (const selector of selectors) {
      try {
        const details = await extractElementDetails(page, selector);
        if (details) {
          results.set(selector, details);
        }
      } catch {
        // Extraction failed for this selector, skip
      }
    }
  } finally {
    await context.close();
  }

  return results;
}

// =============================================================================
// JavaScript Injection: Animation Observers
// =============================================================================

async function injectAnimationObservers(page: Page): Promise<void> {
  await page.evaluate(() => {
    // Initialize event collection array
    ((window as unknown) as Record<string, unknown>).__designIntelEvents = [];

    const events = ((window as unknown) as Record<string, unknown>).__designIntelEvents as Array<Record<string, unknown>>;

    // --- Helper: Generate unique CSS selector for an element ---
    function getSelector(el: Element): string {
      if (el.id) return `#${CSS.escape(el.id)}`;

      const parts: string[] = [];
      let current: Element | null = el;
      let depth = 0;

      while (current && current !== document.body && depth < 4) {
        let selector = current.tagName.toLowerCase();

        if (current.id) {
          selector = `#${CSS.escape(current.id)}`;
          parts.unshift(selector);
          break;
        }

        const classes = Array.from(current.classList)
          .filter((c) => !c.match(/^(animate|aos|is-|active|open|visible|hidden)/))
          .slice(0, 2)
          .join(".");

        if (classes) selector += `.${classes}`;

        // Add nth-child for uniqueness
        const parent = current.parentElement;
        if (parent) {
          const siblings = Array.from(parent.children).filter(
            (c) => c.tagName === current!.tagName
          );
          if (siblings.length > 1) {
            const index = siblings.indexOf(current) + 1;
            selector += `:nth-child(${index})`;
          }
        }

        parts.unshift(selector);
        current = current.parentElement;
        depth++;
      }

      return parts.join(" > ") || el.tagName.toLowerCase();
    }

    // --- Helper: Snapshot computed style properties ---
    function snapshotAnimationProps(el: Element): Record<string, string> {
      const style = window.getComputedStyle(el);
      return {
        opacity: style.opacity,
        transform: style.transform,
        visibility: style.visibility,
        clipPath: style.clipPath,
        filter: style.filter,
        backgroundColor: style.backgroundColor,
        color: style.color,
      };
    }

    // --- 1. MutationObserver ---
    const styleSnapshots = new WeakMap<Element, Record<string, string>>();

    // Pre-snapshot all potentially animated elements
    try {
      document.querySelectorAll("*").forEach((el) => {
        try {
          const style = window.getComputedStyle(el);
          if (
            style.transition !== "all 0s ease 0s" &&
            style.transition !== "none" &&
            style.transition !== ""
          ) {
            styleSnapshots.set(el, snapshotAnimationProps(el));
          }
        } catch { /* skip */ }
      });
    } catch { /* skip */ }

    const mutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          const el = mutation.target;
          let selector: string;
          try { selector = getSelector(el); } catch { selector = el.tagName.toLowerCase(); }

          if (mutation.attributeName === "class") {
            const oldClasses = (mutation.oldValue || "").split(/\s+/).filter(Boolean);
            const newClasses = Array.from(el.classList);
            const added = newClasses.filter((c) => !oldClasses.includes(c));
            const removed = oldClasses.filter((c) => !newClasses.includes(c));

            if (added.length || removed.length) {
              events.push({
                selector,
                eventType: "class-change",
                details: { classesAdded: added, classesRemoved: removed },
                timestamp: performance.now(),
              });
            }
          }

          if (mutation.attributeName === "style") {
            const before = styleSnapshots.get(el) || {};
            let after: Record<string, string>;
            try { after = snapshotAnimationProps(el); } catch { after = {}; }
            const changes: Record<string, { from: string; to: string }> = {};

            for (const [prop, val] of Object.entries(after)) {
              if (before[prop] !== val) {
                changes[prop] = { from: before[prop] || "unknown", to: val };
              }
            }

            if (Object.keys(changes).length > 0) {
              events.push({
                selector,
                eventType: "style-mutation",
                details: { styleChanges: changes },
                timestamp: performance.now(),
              });
              styleSnapshots.set(el, after);
            }
          }
        }
      }
    });

    mutationObserver.observe(document.body, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ["class", "style", "data-state"],
      subtree: true,
    });

    // --- 2. IntersectionObserver ---
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          try {
            events.push({
              selector: getSelector(entry.target),
              eventType: "intersection",
              details: {
                intersectionRatio: entry.intersectionRatio,
                isIntersecting: entry.isIntersecting,
              },
              timestamp: performance.now(),
            });
          } catch { /* skip */ }
        }
      },
      { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1.0] }
    );

    // Observe elements likely to be animated
    const animatedSelectors = [
      "[data-aos]", "[data-scroll]", "[data-gsap]", "[data-animate]",
      "[data-sal]", "[data-sr]", "[data-reveal]",
      "[class*='animate']", "[class*='reveal']", "[class*='fade']",
      "[class*='slide']", "[class*='parallax']", "[class*='scroll']",
      "[class*='motion']", "[class*='transition']",
    ].join(", ");

    try {
      document.querySelectorAll(animatedSelectors).forEach((el) => {
        try { intersectionObserver.observe(el); } catch { /* skip */ }
      });
    } catch { /* skip */ }

    // Also observe elements with non-trivial transitions/animations
    try {
      document.querySelectorAll("*").forEach((el) => {
        try {
          const style = window.getComputedStyle(el);
          if (
            (style.animationName && style.animationName !== "none") ||
            (style.transition && style.transition !== "all 0s ease 0s" && style.transition !== "none" && style.transition !== "")
          ) {
            intersectionObserver.observe(el);
          }
        } catch { /* skip */ }
      });
    } catch { /* skip */ }

    // --- 3. CSS Animation/Transition Events ---
    // Use generic Event type to avoid conflict with our custom AnimationEvent import
    document.addEventListener("animationstart", (e) => {
      try {
        const target = e.target as Element;
        const style = window.getComputedStyle(target);
        events.push({
          selector: getSelector(target),
          eventType: "css-animation-start",
          details: {
            animationName: style.animationName,
            animationDuration: style.animationDuration,
            animationTimingFunction: style.animationTimingFunction,
            animationDelay: style.animationDelay,
          },
          timestamp: performance.now(),
        });
      } catch { /* skip */ }
    });

    document.addEventListener("transitionstart", (e) => {
      try {
        const target = e.target as Element;
        const te = e as TransitionEvent;
        events.push({
          selector: getSelector(target),
          eventType: "css-transition",
          details: {
            transitionProperty: te.propertyName,
            transitionDuration: window.getComputedStyle(target).transitionDuration,
            transitionTimingFunction: window.getComputedStyle(target).transitionTimingFunction,
          },
          timestamp: performance.now(),
        });
      } catch { /* skip */ }
    });

    // --- 4. GSAP Hook (if present) ---
    try {
      const gsap = ((window as unknown) as Record<string, unknown>).gsap as Record<string, unknown> | undefined;
      if (gsap && typeof gsap.globalTimeline === "object") {
        const timeline = gsap.globalTimeline as {
          getChildren?: (nested: boolean) => Array<Record<string, unknown>>;
        };
        if (timeline.getChildren) {
          const tweens = timeline.getChildren(true);
          for (const tween of tweens) {
            try {
              const targets = tween.targets as unknown;
              if (Array.isArray(targets) && targets.length > 0 && targets[0] instanceof Element) {
                const vars = tween.vars as Record<string, unknown> | undefined;
                events.push({
                  selector: getSelector(targets[0] as Element),
                  eventType: "gsap-tween",
                  details: {
                    gsapConfig: {
                      duration: tween.duration as number | undefined,
                      ease: String(vars?.ease || ""),
                      stagger: vars?.stagger as number | undefined,
                      scrollTrigger: vars?.scrollTrigger
                        ? {
                            start: String((vars.scrollTrigger as Record<string, unknown>).start || ""),
                            end: String((vars.scrollTrigger as Record<string, unknown>).end || ""),
                            scrub: Boolean((vars.scrollTrigger as Record<string, unknown>).scrub),
                          }
                        : undefined,
                    },
                  },
                  timestamp: performance.now(),
                });
              }
            } catch { /* skip individual tween */ }
          }
        }
      }
    } catch { /* GSAP hook failed silently */ }
  });
}

// =============================================================================
// Animation Library Detection
// =============================================================================

async function detectAnimationLibraries(page: Page): Promise<AnimationLibrary[]> {
  return page.evaluate(() => {
    const libs: string[] = [];
    const w = (window as unknown) as Record<string, unknown>;

    // Check globals
    if (w.gsap) {
      libs.push("gsap");
      if ((w.gsap as Record<string, unknown>).ScrollTrigger || w.ScrollTrigger) {
        libs.push("gsap-scrolltrigger");
      }
    }
    if (w.Lenis || w.lenis) libs.push("lenis");
    if (w.LocomotiveScroll) libs.push("locomotive-scroll");
    if (w.AOS) libs.push("aos");

    // Check for Framer Motion (React-based)
    if (
      document.querySelector("[data-framer-component]") ||
      document.querySelector("[data-framer-name]") ||
      w.__framer_importFromPackage
    ) {
      libs.push("framer-motion");
    }

    // Check script sources
    const scripts = Array.from(document.querySelectorAll("script[src]"));
    for (const script of scripts) {
      const src = (script as HTMLScriptElement).src.toLowerCase();
      if (src.includes("gsap") && !libs.includes("gsap")) libs.push("gsap");
      if (src.includes("scrolltrigger") && !libs.includes("gsap-scrolltrigger")) libs.push("gsap-scrolltrigger");
      if (src.includes("lenis") && !libs.includes("lenis")) libs.push("lenis");
      if (src.includes("locomotive") && !libs.includes("locomotive-scroll")) libs.push("locomotive-scroll");
      if (src.includes("/aos") && !libs.includes("aos")) libs.push("aos");
      if (src.includes("framer-motion") && !libs.includes("framer-motion")) libs.push("framer-motion");
      if (src.includes("animate.css") || src.includes("animate.min.css")) libs.push("animate.css");
      if (src.includes("motion") && !libs.includes("motion-one")) libs.push("motion-one");
    }

    // Check data attributes
    if (document.querySelector("[data-aos]") && !libs.includes("aos")) libs.push("aos");
    if (document.querySelector("[data-scroll]") && !libs.includes("locomotive-scroll")) libs.push("locomotive-scroll");

    // Check for native CSS scroll-driven animations
    const hasScrollTimeline = Array.from(document.styleSheets).some((sheet) => {
      try {
        return Array.from(sheet.cssRules).some(
          (rule) => rule.cssText.includes("scroll-timeline") || rule.cssText.includes("animation-timeline")
        );
      } catch {
        return false;
      }
    });
    if (hasScrollTimeline) libs.push("scroll-driven-api");

    // If nothing detected but animations exist, mark as css-native
    if (libs.length === 0) {
      const hasAnimations = document.querySelector("[class*='animate'], [style*='animation']");
      if (hasAnimations) libs.push("css-native");
    }

    return libs as AnimationLibrary[];
  });
}

// =============================================================================
// HTML/CSS/JS Extraction for Specific Elements
// =============================================================================

export async function extractElementDetails(
  page: Page,
  selector: string
): Promise<{ html: string; css: string; js: string } | null> {
  return page.evaluate((sel: string) => {
    const el = document.querySelector(sel);
    if (!el) return null;

    // --- HTML ---
    const html = el.outerHTML;

    // --- CSS ---
    const cssRules: string[] = [];
    const keyframes: string[] = [];

    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule instanceof CSSStyleRule) {
            try {
              if (el.matches(rule.selectorText) || el.querySelector(rule.selectorText)) {
                cssRules.push(rule.cssText);
              }
            } catch { /* invalid selector */ }
          }
          if (rule instanceof CSSKeyframesRule) {
            const style = window.getComputedStyle(el);
            if (style.animationName.includes(rule.name)) {
              keyframes.push(rule.cssText);
            }
          }
        }
      } catch { /* cross-origin stylesheet */ }
    }

    const css = [...keyframes, ...cssRules].join("\n\n");

    // --- JS (animation config) ---
    let js = "";

    // Extract AOS config from data attributes
    const aosAttrs = Array.from(el.attributes)
      .filter((a) => a.name.startsWith("data-aos"))
      .map((a) => `${a.name}: "${a.value}"`)
      .join("\n");
    if (aosAttrs) {
      js += `// AOS Configuration\n${aosAttrs}\n\n`;
    }

    // Extract data-scroll attributes (Locomotive)
    const scrollAttrs = Array.from(el.attributes)
      .filter((a) => a.name.startsWith("data-scroll"))
      .map((a) => `${a.name}: "${a.value}"`)
      .join("\n");
    if (scrollAttrs) {
      js += `// Locomotive Scroll Configuration\n${scrollAttrs}\n\n`;
    }

    // Note computed animation properties
    const style = window.getComputedStyle(el);
    if (style.animationName && style.animationName !== "none") {
      js += `// CSS Animation\nanimation: ${style.animation}\n`;
    }
    if (style.transition && style.transition !== "all 0s ease 0s" && style.transition !== "none") {
      js += `// CSS Transition\ntransition: ${style.transition}\n`;
    }

    return { html, css, js };
  }, selector);
}
