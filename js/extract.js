// Reads uploaded teaching material IN THE TEACHER'S BROWSER (free, private, no server).
// PDF → pdf.js (bundled) · DOCX/PPTX → JSZip (bundled) · images & scanned PDFs → Tesseract.js OCR (loaded on demand)
const here = new URL('.', import.meta.url);

export const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.jpg,.jpeg,.png,.webp,.doc,.ppt';

function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src === src)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => rej(new Error('Could not load ' + src + ' — check the internet connection.'));
    document.head.appendChild(s);
  });
}
export async function jszip() { if (!window.JSZip) await loadScript(new URL('vendor/jszip.min.js', here).href); return window.JSZip; }
async function pdfjs() {
  const lib = await import(new URL('vendor/pdf.min.mjs', here).href);
  lib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', here).href;
  return lib;
}
async function tesseract() {
  if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
  return window.Tesseract;
}

export async function extractText(file, onProgress = () => {}) {
  const name = file.name || 'file';
  const ext = (name.split('.').pop() || '').toLowerCase();
  const warnings = [];
  let text = '';
  if (ext === 'doc' || ext === 'ppt') {
    throw new Error(`Old .${ext} files cannot be read in the browser. In Word/PowerPoint choose “Save As” → .${ext}x (or PDF) and upload that file.`);
  }
  if (['txt', 'md'].includes(ext) || file.type === 'text/plain') {
    text = await file.text();
  } else if (ext === 'docx') {
    onProgress('Reading Word document…');
    text = await readDocx(await file.arrayBuffer());
  } else if (ext === 'pptx') {
    onProgress('Reading PowerPoint slides…');
    text = await readPptx(await file.arrayBuffer());
  } else if (ext === 'pdf' || file.type === 'application/pdf') {
    const r = await readPdf(await file.arrayBuffer(), onProgress);
    text = r.text; warnings.push(...r.warnings);
  } else if (/^(jpe?g|png|webp)$/.test(ext) || file.type.startsWith('image/')) {
    onProgress('Reading the picture with OCR (this can take a minute)…');
    text = await ocr(file, onProgress);
    warnings.push('Text was read from a picture. Please check the extracted text for OCR mistakes before generating questions.');
  } else {
    throw new Error('This file type is not supported. Use PDF, Word (.docx), PowerPoint (.pptx), a picture (JPG/PNG) or a text file.');
  }
  text = tidy(text);
  if (text.replace(/\s/g, '').length < 15) throw new Error('No readable text was found in this file.');
  return { text, warnings };
}

export function tidy(t) {
  return String(t).replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function xmlText(xml, paraTag, textTag, extra = {}) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = [];
  const paras = doc.getElementsByTagName(paraTag);
  for (const p of paras) {
    let line = '';
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType !== 1) continue;
        if (c.nodeName === textTag) line += c.textContent;
        else if (extra[c.nodeName]) line += extra[c.nodeName];
        else walk(c);
      }
    };
    walk(p);
    out.push(line);
  }
  return out;
}

export async function readDocx(buf) {
  const zip = await (await jszip()).loadAsync(buf);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('This does not look like a valid .docx file.');
  return xmlText(await f.async('string'), 'w:p', 'w:t', { 'w:tab': ' ', 'w:br': '\n' }).join('\n');
}

export async function readPptx(buf) {
  const zip = await (await jszip()).loadAsync(buf);
  const slides = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  if (!slides.length) throw new Error('No slides were found in this PowerPoint file.');
  const parts = [];
  for (const s of slides) parts.push(xmlText(await zip.file(s).async('string'), 'a:p', 'a:t', { 'a:br': '\n' }).join('\n'));
  return parts.join('\n\n');
}

export async function readPdf(buf, onProgress = () => {}) {
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages = []; const warnings = []; let ocrPages = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress(`Reading PDF page ${i} of ${pdf.numPages}…`);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    let t = '';
    let lastY = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = it.transform ? Math.round(it.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && !t.endsWith('\n')) t += '\n';
      t += it.str + (it.hasEOL ? '\n' : '');
      lastY = y;
    }
    if (t.replace(/\s/g, '').length < 20) {
      // probably a scanned page → OCR it
      onProgress(`Page ${i} looks scanned – reading it with OCR…`);
      const vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      try { t = await ocr(canvas, onProgress); ocrPages++; }
      catch (e) { warnings.push(`Page ${i} looks scanned but OCR could not run: ${e.message}`); }
    }
    pages.push(t);
  }
  if (ocrPages) warnings.push(`${ocrPages} scanned page(s) were read with OCR. Please check the text for mistakes.`);
  return { text: pages.join('\n\n'), warnings };
}

async function ocr(image, onProgress) {
  const T = await tesseract();
  const r = await T.recognize(image, 'eng', {
    logger: m => { if (m.status === 'recognizing text') onProgress(`OCR ${Math.round(m.progress * 100)}%…`); },
  });
  return r.data.text;
}
