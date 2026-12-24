import type { CursorBitmap, CursorPosition, Size, Tile } from '../shared/session-types';
import { containRectangle, type Point, type Rectangle, toRemotePoint } from './contain-fit';
import { requireElement } from './elements';
import { OrderedDrawQueue } from './ordered-draw-queue';

const EMPTY_SCREEN: Size = { width: 0, height: 0 };

function requireContext(
  canvas: HTMLCanvasElement,
  settings?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', settings);
  if (!context) throw new Error('This computer cannot create a 2D canvas');
  return context;
}

/** Shows the remote screen, scaled to fit its container. */
export class ScreenView {
  readonly canvas = requireElement('#screen-canvas', HTMLCanvasElement);
  readonly #container = requireElement('#session', HTMLElement);
  readonly #picture = requireElement('#picture', HTMLElement);
  readonly #cursor = requireElement('#remote-cursor', HTMLCanvasElement);
  readonly #context = requireContext(this.canvas, { alpha: false, desynchronized: true });
  readonly #cursorContext = requireContext(this.#cursor);
  readonly #queue: OrderedDrawQueue<Tile, ImageBitmap>;
  #screen = EMPTY_SCREEN;
  #rectangle: Rectangle = { left: 0, top: 0, width: 0, height: 0 };
  #cursorBitmap: CursorBitmap | undefined;
  #cursorPosition: CursorPosition | undefined;

  constructor(options: { onTileDone: () => void; onFirstPicture: () => void }) {
    this.#queue = new OrderedDrawQueue({
      // Electron copies tile data into a plain ArrayBuffer, never into a shared one.
      decode: (tile) => createImageBitmap(new Blob([tile.jpeg as Uint8Array<ArrayBuffer>])),
      draw: (tile, bitmap) => {
        const isFirstPicture = !this.hasPicture;
        this.#draw(tile, bitmap);
        if (isFirstPicture) options.onFirstPicture();
      },
      dispose: (bitmap) => bitmap.close(),
      acknowledge: options.onTileDone,
      reportError: (error) => console.warn('A tile could not be drawn', error),
    });
    // Physical pixels also change when the window moves to a display with another scale factor.
    new ResizeObserver(() => this.#updateLayout()).observe(this.#container, {
      box: 'device-pixel-content-box',
    });
  }

  get hasPicture(): boolean {
    return this.#screen.width > 0;
  }

  get remotePixelsPerCssPixel(): number {
    return this.#rectangle.width > 0 ? this.#screen.width / this.#rectangle.width : 1;
  }

  showTile(tile: Tile): void {
    this.#queue.push(tile);
  }

  toRemotePoint(point: Point): Point {
    return toRemotePoint(point, this.#rectangle, this.#screen);
  }

  setCursorPosition(position: CursorPosition): void {
    this.#cursorPosition = position;
    this.#updateCursor();
  }

  setCursorBitmap(bitmap: CursorBitmap): void {
    const { width, height, rgba } = bitmap;
    const isValid = width > 0 && height > 0 && rgba.length === width * height * 4;
    this.#cursorBitmap = isValid ? bitmap : undefined;
    if (isValid) {
      this.#cursor.width = width;
      this.#cursor.height = height;
      const pixels = new ImageData(new Uint8ClampedArray(rgba), width, height);
      this.#cursorContext.putImageData(pixels, 0, 0);
    }
    this.#updateCursor();
  }

  clearCursor(): void {
    this.#cursorBitmap = undefined;
    this.#cursorPosition = undefined;
    this.#updateCursor();
  }

  clear(): void {
    this.#queue.discardPending();
    this.#resizeScreen(EMPTY_SCREEN);
    this.clearCursor();
  }

  #draw(tile: Tile, bitmap: ImageBitmap): void {
    const { screen, left, top, width, height } = tile;
    if (screen.width !== this.#screen.width || screen.height !== this.#screen.height) {
      this.#resizeScreen(screen);
    }
    this.#context.drawImage(bitmap, 0, 0, width, height, left, top, width, height);
  }

  #resizeScreen({ width, height }: Size): void {
    this.#screen = { width, height };
    this.canvas.width = width;
    this.canvas.height = height;
    this.#updateLayout();
  }

  #updateLayout(): void {
    const container = {
      width: this.#container.clientWidth,
      height: this.#container.clientHeight,
    };
    this.#rectangle = containRectangle(container, this.#screen, window.devicePixelRatio);
    const { style } = this.#picture;
    style.left = `${this.#rectangle.left}px`;
    style.top = `${this.#rectangle.top}px`;
    style.width = `${this.#rectangle.width}px`;
    style.height = `${this.#rectangle.height}px`;
    this.#updateCursor();
  }

  #updateCursor(): void {
    const bitmap = this.#cursorBitmap;
    const position = this.#cursorPosition;
    this.#cursor.hidden = !(bitmap && position?.visible);
    if (!bitmap || !position) return;
    const scale = 1 / this.remotePixelsPerCssPixel;
    const left = (position.x - bitmap.hotspotX) * scale;
    const top = (position.y - bitmap.hotspotY) * scale;
    this.#cursor.style.width = `${bitmap.width * scale}px`;
    this.#cursor.style.height = `${bitmap.height * scale}px`;
    this.#cursor.style.transform = `translate(${left}px, ${top}px)`;
  }
}
