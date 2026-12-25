import type { Size } from '../shared/session-types';

export interface Point {
  x: number;
  y: number;
}

export interface Rectangle extends Size {
  left: number;
  top: number;
}

/**
 * Fits the content into the container without distortion, in CSS pixels.
 * The result lies on physical pixels, because a picture between two pixels looks soft.
 */
export function containRectangle(
  container: Size,
  content: Size,
  devicePixelRatio: number,
): Rectangle {
  if (Math.min(container.width, container.height, content.width, content.height) <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const availableWidth = Math.round(container.width * devicePixelRatio);
  const availableHeight = Math.round(container.height * devicePixelRatio);
  const scale = Math.min(availableWidth / content.width, availableHeight / content.height);
  const width = Math.round(content.width * scale);
  const height = Math.round(content.height * scale);
  return {
    left: Math.floor((availableWidth - width) / 2) / devicePixelRatio,
    top: Math.floor((availableHeight - height) / 2) / devicePixelRatio,
    width: width / devicePixelRatio,
    height: height / devicePixelRatio,
  };
}

function toRemoteCoordinate(offset: number, displayedLength: number, remoteLength: number): number {
  const coordinate = Math.floor((offset / displayedLength) * remoteLength);
  return Math.min(remoteLength - 1, Math.max(0, coordinate));
}

/** Converts a point in the window to a pixel on the remote screen, clamped to its edges. */
export function toRemotePoint(point: Point, picture: Rectangle, screen: Size): Point {
  if (picture.width <= 0 || picture.height <= 0) return { x: 0, y: 0 };
  return {
    x: toRemoteCoordinate(point.x - picture.left, picture.width, screen.width),
    y: toRemoteCoordinate(point.y - picture.top, picture.height, screen.height),
  };
}
