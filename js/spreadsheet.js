// Reads a .csv / .xlsx / .xls file into rows (first row = header).
import { parseCsv } from './parser.js';

const SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let loading = null;
function loadSheetJs() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SHEETJS;
    s.crossOrigin = 'anonymous';
    s.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('Excel reader failed to start.')));
    s.onerror = () => { loading = null; reject(new Error('Could not load the Excel reader. Check your internet, or save the file as CSV and upload that.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export async function readSpreadsheet(file) {
  if (/\.(xlsx|xls)$/i.test(file.name)) {
    const XLSX = await loadSheetJs();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const name = wb.SheetNames[0];
    if (!name) throw new Error('This Excel file has no sheet.');
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false, blankrows: false });
    return { rows, sheet: name, sheets: wb.SheetNames.length };
  }
  const text = await file.text();
  return { rows: parseCsv(text), garbled: text.includes('�') };
}
