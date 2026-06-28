import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');

/**
 * Extracts plain text from a PDF file buffer using pdfjs-dist.
 * @param {Buffer} buffer 
 * @returns {Promise<string>}
 */
export async function parsePDF(buffer) {
  try {
    const uint8Array = new Uint8Array(buffer);
    const loadingTask = pdfjsLib.getDocument({
      data: uint8Array,
      disableWorker: true,
      useWorkerFetch: false,
      isEvalSupported: false,
      useSystemFonts: true,
    });
    const pdfDoc = await loadingTask.promise;
    
    let fullText = '';
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map(item => item.str).join(' ');
      fullText += pageText + '\n';
    }
    return fullText.trim();
  } catch (error) {
    throw new Error(`Failed to parse PDF document: ${error.message}`);
  }
}

/**
 * Extracts plain text from a Word DOCX file buffer.
 * @param {Buffer} buffer 
 * @returns {Promise<string>}
 */
export async function parseDOCX(buffer) {
  try {
    const data = await mammoth.extractRawText({ buffer });
    return data.value || '';
  } catch (error) {
    console.error('Error parsing DOCX:', error);
    throw new Error(`Failed to parse DOCX document: ${error.message}`);
  }
}

/**
 * Automatically detects document type and extracts text.
 * @param {Buffer} buffer 
 * @param {string} filename 
 * @returns {Promise<string>}
 */
export async function parseResume(buffer, filename = '') {
  const extension = (filename.split('.').pop() || '').toLowerCase();
  
  if (extension === 'docx') {
    return await parseDOCX(buffer);
  } else if (extension === 'txt' || extension === 'rtf') {
    return buffer.toString('utf-8');
  } else if (extension === 'pdf') {
    return await parsePDF(buffer);
  } else {
    // Try PDF first, then DOCX, then fallback to raw text
    try {
      return await parsePDF(buffer);
    } catch {
      try {
        return await parseDOCX(buffer);
      } catch {
        return buffer.toString('utf-8');
      }
    }
  }
}
