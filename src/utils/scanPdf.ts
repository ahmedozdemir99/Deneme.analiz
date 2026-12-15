import { PageSizes, PDFDocument } from 'pdf-lib';

export async function createScanPdf(
  count: number,
  title: string,
  render: (index: number) => Promise<Blob>,
  onProgress: (finished: number) => void,
  recognize?: (image: Blob, index: number) => Promise<Uint8Array | undefined>,
) {
  if (!count) throw new Error('PDF için en az bir sayfa ekleyin.');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setLanguage('tr');
  const margin = 9;
  for (let index = 0; index < count; index++) {
    let image;
    let source: Blob;
    try {
      source = await render(index);
      image = await pdf.embedJpg(await source.arrayBuffer());
    } catch (error) {
      throw new Error(`PDF sayfası ${index + 1} hazırlanamadı. Önizlemesini kontrol edip yeniden dene.`, { cause: error });
    }
    const [shortSide, longSide] = PageSizes.A4;
    const [width, height] = image.width > image.height ? [longSide, shortSide] : [shortSide, longSide];
    // A single scale keeps the whole page visible without stretching the photo.
    const scale = Math.min((width - 2 * margin) / image.width, (height - 2 * margin) / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    const layout = { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
    const page = pdf.addPage([width, height]);
    page.drawImage(image, layout);
    if (recognize) {
      const bytes = await recognize(source, index);
      if (bytes) {
        const [layer] = await pdf.embedPdf(bytes, [0]);
        page.drawPage(layer, layout);
      }
    }
    onProgress(index + 1);
  }
  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
}
