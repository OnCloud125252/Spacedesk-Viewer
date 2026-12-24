export type TilePicture = ImageBitmap | VideoFrame;
export type DecodeTile = (jpeg: Uint8Array) => Promise<TilePicture>;

// Electron copies tile data into a plain ArrayBuffer, never into a shared one.
type TileBytes = Uint8Array<ArrayBuffer>;

/** Keeps 4:2:0 pictures in YUV until the GPU draws them. */
async function decodeToVideoFrame(jpeg: Uint8Array): Promise<VideoFrame> {
  // No `transfer`: it saves no measurable time, and Chromium 156 cannot decode a transferred view
  // that starts inside its buffer, which is how tiles arrive when main sends parts of one buffer.
  const decoder = new ImageDecoder({
    data: jpeg as TileBytes,
    type: 'image/jpeg',
    preferAnimation: false,
  });
  try {
    const { image } = await decoder.decode();
    return image;
  } finally {
    decoder.close();
  }
}

function decodeToBitmap(jpeg: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([jpeg as TileBytes]));
}

/** A software canvas would keep about 600 MB for drawn video frames, but little for bitmaps. */
export function chooseTileDecoder(canDrawVideoFrames: boolean): DecodeTile {
  return canDrawVideoFrames ? decodeToVideoFrame : decodeToBitmap;
}
