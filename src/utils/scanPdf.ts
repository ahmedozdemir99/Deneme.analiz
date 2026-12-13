import { PageSizes, PDFDocument } from 'pdf-lib';

export async function createScanPdf(
  count: number,
  title: string,
  render: (index: number) => Promise<Blob>,
  onProgress: (finished: number) => void,
) {
  if (!count) throw new Error('PDF için en az bir sayfa ekleyin.');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setLanguage('tr');
  const margin = 9;
  for (let index = 0; index < count; index++) {
    let image;
    try {
      image = await pdf.embedJpg(await (await render(index)).arrayBuffer());
    } catch (error) {
      throw new Error(`PDF sayfası ${index + 1} hazırlanamadı. Önizlemesini kontrol edip yeniden dene.`, { cause: error });
    }
    const [shortSide, longSide] = PageSizes.A4;
    const [width, height] = image.width > image.height ? [longSide, shortSide] : [shortSide, longSide];
    // A single scale keeps the whole page visible without stretching the photo.
    const scale = Math.min((width - 2 * margin) / image.width, (height - 2 * margin) / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    pdf.addPage([width, height]).drawImage(image, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h });
    onProgress(index + 1);
  }
  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
}
