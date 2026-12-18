export interface PointerInputHandlers {
  readonly onDrag: (dx: number, dy: number, viewportHeight: number) => void;
  readonly onZoom: (wheelDeltaY: number) => void;
  readonly onPick: (ndcX: number, ndcY: number, isTouch: boolean) => void;
  readonly onDoubleTap?: (ndcX: number, ndcY: number, isTouch: boolean) => void;
}

interface TrackedPointer {
  x: number;
  y: number;
}

const MOUSE_PICK_THRESHOLD_PX = 6;
const TOUCH_PICK_THRESHOLD_PX = 14;
const TOUCH_DRAG_SENSITIVITY = 1.48;
const PINCH_ZOOM_SENSITIVITY = 3.6;
const DOUBLE_TAP_MAX_DELAY_MS = 310;
const DOUBLE_TAP_MAX_DIST_PX = 28;

export class PointerInputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly handlers: PointerInputHandlers;
  private readonly activePointers = new Map<number, TrackedPointer>();
  private downX = 0;
  private downY = 0;
  private totalMovePx = 0;
  private maxPointerCount = 0;
  private lastPinchDistance = 0;
  private lastTapAtMs = 0;
  private lastTapX = 0;
  private lastTapY = 0;

  public constructor(canvas: HTMLCanvasElement, handlers: PointerInputHandlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    this.canvas.addEventListener("wheel", this.handleWheel, { passive: false });
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
  }

  public dispose(): void {
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    this.canvas.removeEventListener("wheel", this.handleWheel);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerUp);
    this.activePointers.clear();
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.maxPointerCount = Math.max(this.maxPointerCount, this.activePointers.size);

    if (this.activePointers.size === 1) {
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.totalMovePx = 0;
    } else if (this.activePointers.size === 2) {
      this.lastPinchDistance = this.computePinchDistance();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const tracked = this.activePointers.get(e.pointerId);
    if (!tracked) return;

    const prevX = tracked.x;
    const prevY = tracked.y;
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    if (this.activePointers.size === 2) {
      const nextDist = this.computePinchDistance();
      if (this.lastPinchDistance > 0 && nextDist > 0) {
        const delta = (this.lastPinchDistance - nextDist) * PINCH_ZOOM_SENSITIVITY;
        this.handlers.onZoom(delta);
      }
      this.lastPinchDistance = nextDist;
      return;
    }

    if (this.activePointers.size === 1) {
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      this.totalMovePx += Math.hypot(dx, dy);
      const gain = e.pointerType === "touch" ? TOUCH_DRAG_SENSITIVITY : 1;
      this.handlers.onDrag(dx * gain, dy * gain, this.canvas.clientHeight);
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.delete(e.pointerId);

    if (this.activePointers.size < 2) {
      this.lastPinchDistance = 0;
    }

    if (this.activePointers.size === 0) {
      const isTouch = e.pointerType === "touch";
      const threshold = isTouch ? TOUCH_PICK_THRESHOLD_PX : MOUSE_PICK_THRESHOLD_PX;
      const shouldPick = this.maxPointerCount === 1 && this.totalMovePx <= threshold;
      this.maxPointerCount = 0;
      if (!shouldPick) return;

      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const pickX = isTouch ? (this.downX + e.clientX) * 0.5 : e.clientX;
      const pickY = isTouch ? (this.downY + e.clientY) * 0.5 : e.clientY;
      const ndcX = ((pickX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((pickY - rect.top) / rect.height) * 2 + 1;
      const nowMs = performance.now();
      const onDoubleTap = this.handlers.onDoubleTap;
      const isDoubleTap =
        onDoubleTap !== undefined &&
        nowMs - this.lastTapAtMs <= DOUBLE_TAP_MAX_DELAY_MS &&
        Math.hypot(pickX - this.lastTapX, pickY - this.lastTapY) <= DOUBLE_TAP_MAX_DIST_PX;

      if (isDoubleTap) {
        this.lastTapAtMs = 0;
        onDoubleTap(ndcX, ndcY, isTouch);
        return;
      }

      this.lastTapAtMs = nowMs;
      this.lastTapX = pickX;
      this.lastTapY = pickY;
      this.handlers.onPick(ndcX, ndcY, isTouch);
    }
  };

  private computePinchDistance(): number {
    const iter = this.activePointers.values();
    const a = iter.next().value;
    const b = iter.next().value;
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.handlers.onZoom(e.deltaY);
  };
}
