/** Resizes pictures on this device before upload, which also strips location data. */
export async function shrinkImage(f: File, max: number): Promise<Blob> {
  const img = await createImageBitmap(f).catch(() => { throw new Error("That image couldn't be opened."); });
  const side = Math.min(img.width, img.height), out = Math.min(max, side);
  const c = document.createElement("canvas");
  c.width = c.height = out;
  c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  const make = (t: string) => new Promise<Blob | null>((r) => c.toBlob(r, t, 0.82));
  const webp = await make("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await make("image/jpeg"); // Safari can't write WebP.
  if (!blob) throw new Error("That image couldn't be processed.");
  return blob;
}
