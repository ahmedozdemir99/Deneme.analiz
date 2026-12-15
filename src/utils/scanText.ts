import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import turkishData from '@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz?url';

function withDeadline<T>(work: Promise<T>, ms: number, message: string, onTimeout?: () => void) {
  let timer = 0;
  return Promise.race([work, new Promise<T>((_, reject) => {
    timer = window.setTimeout(() => { onTimeout?.(); reject(new Error(message)); }, ms);
  })]).finally(() => window.clearTimeout(timer));
}

export async function withScanTextReader<T>(task: (worker: Worker) => Promise<T>) {
  let expired = false;
  const ready = createWorker('tur', OEM.LSTM_ONLY, {
    corePath, workerPath, langPath: turkishData.slice(0, turkishData.lastIndexOf('/')),
    workerBlobURL: false, errorHandler: () => {},
  }).then(worker => {
    if (expired) void worker.terminate();
    return worker;
  });
  const worker = await withDeadline(ready, 35_000, 'Türkçe metin okuyucu başlatılamadı. İlk kullanımda bağlantıyı kontrol edip tekrar dene.', () => { expired = true; });
  try {
    await withDeadline(worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: '230' }),
      10_000, 'Türkçe metin okuyucu yanıt vermedi. Yeniden deneyin.');
    return await task(worker);
  } finally {
    await worker.terminate();
  }
}

export async function recognizeScan(worker: Worker, image: HTMLCanvasElement | Blob, searchable = false) {
  const { data } = await withDeadline(worker.recognize(image, { pdfTextOnly: true }, { text: true, pdf: searchable }),
    85_000, 'Bu sayfanın metni zamanında okunamadı. Daha net bir fotoğrafla yeniden dene.');
  return { text: (data.text ?? '').trim(), pdf: data.pdf ? new Uint8Array(data.pdf) : undefined };
}
