import { describe, expect, it } from 'vitest';
import { containRectangle, toRemotePoint } from '../../../src/renderer/contain-fit';

const FULL_HD = { width: 1920, height: 1080 };

describe('containRectangle', () => {
  it('puts bars above and below a picture that is wider than the window', () => {
    expect(containRectangle({ width: 960, height: 700 }, FULL_HD, 1)).toEqual({
      left: 0,
      top: 80,
      width: 960,
      height: 540,
    });
  });

  it('puts bars beside a picture that is narrower than the window', () => {
    expect(containRectangle({ width: 1000, height: 540 }, { width: 1024, height: 768 }, 1)).toEqual(
      { left: 140, top: 0, width: 720, height: 540 },
    );
  });

  it('scales a small picture up', () => {
    const rectangle = containRectangle(FULL_HD, { width: 640, height: 360 }, 1);
    expect(rectangle).toEqual({ left: 0, top: 0, ...FULL_HD });
  });

  it('shows a picture at physical size one to one on a scaled display', () => {
    const rectangle = containRectangle({ width: 1280, height: 720 }, FULL_HD, 1.5);
    expect(rectangle).toEqual({ left: 0, top: 0, width: 1280, height: 720 });
  });

  it('starts on a whole physical pixel', () => {
    const { left, top } = containRectangle({ width: 1001, height: 701 }, FULL_HD, 2);
    expect(Number.isInteger(left * 2)).toBe(true);
    expect(Number.isInteger(top * 2)).toBe(true);
  });

  it.each([
    [{ width: 0, height: 0 }, FULL_HD],
    [FULL_HD, { width: 0, height: 0 }],
  ])('is empty when there is no room or no picture', (container, content) => {
    expect(containRectangle(container, content, 1)).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    });
  });
});

describe('toRemotePoint', () => {
  const picture = { left: 0, top: 80, width: 960, height: 540 };

  it('maps the first and the last position to the corner pixels', () => {
    expect(toRemotePoint({ x: 0, y: 80 }, picture, FULL_HD)).toEqual({ x: 0, y: 0 });
    expect(toRemotePoint({ x: 959.9, y: 619.9 }, picture, FULL_HD)).toEqual({ x: 1919, y: 1079 });
  });

  it('scales a position inside the picture', () => {
    expect(toRemotePoint({ x: 480, y: 350 }, picture, FULL_HD)).toEqual({ x: 960, y: 540 });
  });

  it('subtracts the bar on the left side', () => {
    const narrow = { left: 140, top: 0, width: 720, height: 540 };
    const screen = { width: 1440, height: 1080 };
    expect(toRemotePoint({ x: 500, y: 270 }, narrow, screen)).toEqual({ x: 720, y: 540 });
    expect(toRemotePoint({ x: 70, y: 270 }, narrow, screen)).toEqual({ x: 0, y: 540 });
  });

  it('clamps positions outside the picture', () => {
    expect(toRemotePoint({ x: -20, y: 10 }, picture, FULL_HD)).toEqual({ x: 0, y: 0 });
    expect(toRemotePoint({ x: 2000, y: 2000 }, picture, FULL_HD)).toEqual({ x: 1919, y: 1079 });
  });

  it('gives a valid pixel without a picture', () => {
    const empty = { left: 0, top: 0, width: 0, height: 0 };
    expect(toRemotePoint({ x: 5, y: 5 }, empty, FULL_HD)).toEqual({ x: 0, y: 0 });
  });
});
