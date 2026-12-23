const LONGEST = 3000;

export interface Photo {
  bytes: Uint8Array;
  /** Height divided by width. */
  ratio: number;
}

/** Turns any picture the computer can read into a JPEG small enough to keep in the design. Null if it cannot be read. */
export async function readPhoto(file: File): Promise<Photo | null> {
  try {
    const image = await createImageBitmap(file);
    const k = Math.min(1, LONGEST / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * k));
    canvas.height = Math.max(1, Math.round(image.height * k));
    const ctx = canvas.getContext('2d')!;
    // see-through parts of a PNG become white rather than black
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    return blob && { bytes: new Uint8Array(await blob.arrayBuffer()), ratio: canvas.height / canvas.width };
  } catch {
    return null;
  }
}
