// A picture of what is on screen, for an App feedback note (same approach as Field Guide's feedback
// button). The page is redrawn from each element's computed style (modern-screenshot) rather than by
// reloading stylesheets, so a tab left open across a publish still captures with its styling.
// Stored as a JPEG data URL under 1 MB: quality, then size, is lowered until it fits.
import { domToCanvas } from "modern-screenshot";

const MAX_LENGTH = 990_000;
const QUALITIES = [0.84, 0.76, 0.68, 0.6];
const RESIZE = [1, 0.85, 0.7, 0.55, 0.4];
/** Elements with this class (the feedback dialog itself) are left out of the picture. */
export const CAPTURE_EXCLUDE = "feedback-capture-exclude";
const SHIFT = "data-capture-shift";

function encode(canvas: HTMLCanvasElement): string | null {
  for (const factor of RESIZE) {
    const image = factor === 1 ? canvas : document.createElement("canvas");
    if (factor !== 1) {
      image.width = Math.max(1, Math.round(canvas.width * factor));
      image.height = Math.max(1, Math.round(canvas.height * factor));
      const ctx = image.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(canvas, 0, 0, image.width, image.height);
    }
    for (const q of QUALITIES) {
      const url = image.toDataURL("image/jpeg", q);
      if (url.length <= MAX_LENGTH) return url;
    }
  }
  return null;
}

// The copy is one still sheet, so pinned things (a fixed header or side menu) would scroll away with the
// rest. Mark each with how far it sits from where it would be unpinned and move its copy by that much.
function markPinned(): () => void {
  const marked: Element[] = [];
  const fixed: Element[] = [];
  for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
    const position = getComputedStyle(el).position;
    if (position !== "fixed" && position !== "sticky") continue;
    let dx = 0, dy = 0;
    if (position === "fixed") {
      if (fixed.some((outer) => outer.contains(el))) continue;
      fixed.push(el);
      dx = window.scrollX; dy = window.scrollY;
    } else {
      const pinned = el.getBoundingClientRect();
      const before = el.style.position;
      el.style.position = "static";
      const loose = el.getBoundingClientRect();
      el.style.position = before;
      dx = pinned.left - loose.left; dy = pinned.top - loose.top;
    }
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    el.setAttribute(SHIFT, `${dx},${dy}`);
    marked.push(el);
  }
  return () => marked.forEach((el) => el.removeAttribute(SHIFT));
}

/** The part of the page in view, as a JPEG data URL, or null if it could not be captured. */
export async function captureVisiblePage(backgroundColor = "#ffffff"): Promise<string | null> {
  const unmark = markPinned();
  try {
    const width = window.innerWidth, height = window.innerHeight;
    const scale = Math.max(1, Math.min(2, Math.sqrt(9_000_000 / (width * height))));
    const canvas = await domToCanvas(document.documentElement, {
      backgroundColor, width, height, scale,
      style: { transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`, transformOrigin: "top left", width: `${document.documentElement.scrollWidth}px`, height: `${document.documentElement.scrollHeight}px` },
      filter: (node) => {
        if (!(node instanceof Element)) return true;
        if (node.classList.contains(CAPTURE_EXCLUDE)) return false;
        const box = node.getBoundingClientRect();
        return !(box.height > 0 && box.top > height + 200);
      },
      onCloneEachNode: (cloned) => {
        if (!(cloned instanceof HTMLElement)) return;
        const shift = cloned.getAttribute(SHIFT);
        if (!shift) return;
        const [dx, dy] = shift.split(",").map(Number);
        cloned.removeAttribute(SHIFT);
        const own = cloned.style.transform && cloned.style.transform !== "none" ? ` ${cloned.style.transform}` : "";
        cloned.style.transform = `translate(${dx}px, ${dy}px)${own}`;
      },
      timeout: 15_000,
      font: false,
    });
    return encode(canvas);
  } catch {
    return null;
  } finally {
    unmark();
  }
}

/** What the app records about the page, to help whoever reviews the note. */
export function pageContext(): Record<string, unknown> {
  return {
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    devicePixelRatio: window.devicePixelRatio,
    scroll: `${Math.round(window.scrollX)},${Math.round(window.scrollY)}`,
    userAgent: navigator.userAgent.slice(0, 400),
    referrer: document.referrer.slice(0, 500) || null,
    language: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    sentAt: new Date().toISOString(),
  };
}
