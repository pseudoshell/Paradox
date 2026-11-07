/**
 * Warming a preview before it opens.
 *
 * The first open of a picture is slow for a reason the second one is not:
 * the bytes still have to come down the network and the bitmap still has to be
 * decoded. Both happen while the dialog is animating, which is what makes the
 * first open stutter. Pointing at the file is the reader saying they are about
 * to open it, so the fetch and the decode start then.
 */

const warmed = new Set<string>();

export function warmPreview(url: string | undefined, category: string): void {
  if (!url || category !== 'image' || warmed.has(url)) return;
  warmed.add(url);

  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  void image.decode?.().catch(() => {
    // A failed warm is not an error; the open will report it properly.
  });
}
