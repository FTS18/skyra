export interface PointerInputHandlers {
  readonly onDrag: (dx: number, dy: number, viewportHeight: number) => void;
  readonly onZoom: (wheelDeltaY: number) => void;
  readonly onPick: (ndcX: number, ndcY: number) => void;
}

interface TrackedPointer {
  x: number;
  y: number;
}

const PICK_DISTANCE_THRESHOLD_PX = 6;
const PINCH_ZOOM_SENSITIVITY = 2.6;

export class PointerInputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly handlers: PointerInputHandlers;
  private readonly activePointers = new Map<number, TrackedPointer>();
  private downX = 0;
  private downY = 0;
  private totalMovePx = 0;
  private maxPointerCount = 0;
  private lastPinchDistance = 0;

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
      this.handlers.onDrag(dx, dy, this.canvas.clientHeight);
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.delete(e.pointerId);

    if (this.activePointers.size < 2) {
      this.lastPinchDistance = 0;
    }

    if (this.activePointers.size === 0) {
      const shouldPick =
        this.maxPointerCount === 1 && this.totalMovePx <= PICK_DISTANCE_THRESHOLD_PX;
      this.maxPointerCount = 0;
      if (!shouldPick) return;

      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((this.downX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((this.downY - rect.top) / rect.height) * 2 + 1;
      this.handlers.onPick(ndcX, ndcY);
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
