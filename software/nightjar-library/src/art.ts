/** Steam's pictures, made from the one cover a PC sends. After art.ts of Nightjar's plugin. */

import { getCover } from "./backend";
import type { Artwork } from "./steam";

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The cover could not be read."));
    image.src = url;
  });
}

/** `image` over the whole canvas and `more` times that, or all of it in the middle. */
function draw(context: CanvasRenderingContext2D, image: HTMLImageElement, whole: boolean, more = 1): void {
  const { width, height } = context.canvas;
  const across = width / image.naturalWidth;
  const down = height / image.naturalHeight;
  const scale = more * (whole ? Math.min(across, down) : Math.max(across, down));
  const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function picture(image: HTMLImageElement, width: number, height: number, wide: boolean): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No canvas.");
  }
  if (wide) {
    // The cover is upright: it stands in front of itself, out of focus. The blur fades at the
    // picture's edges, so those lie outside.
    context.filter = "blur(24px) brightness(0.55)";
    draw(context, image, false, 1.2);
    context.filter = "none";
  }
  draw(context, image, wide);
  // JPEG: a hundred games in PNG would be some 300 MB.
  return canvas.toDataURL("image/jpeg", 0.9);
}

export async function artwork(path: string): Promise<Artwork | null> {
  const answer = await getCover(path);
  if (!answer.ok || !answer.url) {
    return null;
  }
  const image = await load(answer.url);
  return {
    portrait: picture(image, 600, 900, false),
    wide: picture(image, 920, 430, true),
    hero: picture(image, 1920, 620, true),
  };
}
