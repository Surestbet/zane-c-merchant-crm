import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from './supabaseClient.js';
import { Upload, FileSpreadsheet, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';

const moneyValue = value => {
  if (typeof value === 'number') return value;
  const cleaned = String(value ?? '').replace(/[₦,\\s%]/g, '').replace(/[()]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};
const keyOf = value => String(value ?? '').trim().toLowerCase().replace(/\\s+/g, ' ');
const pick = (row, names) => {
  const keys = Object.keys(row);
  const found = keys.find(k => names.includes(keyOf(k)));
  return found ? row[found] : '';
};
const asDate = value => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0,10);
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value);
    if (d) return new Date(Date.UTC(d.y,d.m-1,d.d)).toISOString().slice(0,10);
  }
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0,10);
};
const token = () => Math.random().toString(36).slice(2,8).toUpperCase();

export default function ExcelImportManager({ userId, setNotice }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [matches, setMatches] = useState({});
  const [existingStores, setExistingStores] = useState([]);
  useEffect(() => { supabase.from('stores').select('id,store_name').order('store_name').then(({data}) => setExistingStores(data || [])); }, []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [reportPeriod, setReportPeriod] = useState(new Date().toISOString().slice(0,7));

  async function readFile(file) {
    if (!file) return;
    setBusy(true); setNotice(''); setResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (!rawRows.length) throw new Error('The first worksheet has no data rows.');
      const parsed = rawRows.map((r, i) => {
        const storeName = String(pick(r,['store name','store','customer name'])).trim();
        const suppliedDate = asDate(pick(r,['supplied date','supply date','date']));
        const target = moneyValue(pick(r,['target']));
        const amountCell = pick(r,['achievement','sales','invoice amount','amount']);
        const amount = moneyValue(amountCell);
        const collectionCell = pick(r,['collection','collections','payment received','amount collected']);
        const collection = moneyValue(collectionCell);
        const outstandingCell = pick(r,['outstanding','outstanding balance','balance']);
        const outstanding = moneyValue(outstandingCell);
        const paymentDate = asDate(pick(r,['collection date','payment date','date collected','date of collection']));
        const isOpeningBalance = amount <= 0 && (outstanding > 0 || collection > 0);
        const recordAmount = isOpeningBalance ? outstanding + collection : amount;
        const credit = Math.max(0, Math.round(moneyValue(pick(r,['cd','credit days','credit period'])) || 21));
        const dueDate = asDate(pick(r,['due date']));
        const invoiceNumber = String(pick(r,['invoice number','invoice no','invoice'])).trim();
        const errors = [];
        if (!storeName) errors.push('Store name missing');
        if (isOpeningBalance) {
          // A collection with zero outstanding is a fully settled opening balance.
          // It does not need a due date; keep its original amount and imported payment.
          if (outstanding > 0 && !dueDate && collection <= 0) errors.push('Due date required for unpaid brought-forward balance');
          if (outstanding < 0) errors.push('Outstanding balance cannot be negative');
        } else {
          if (!suppliedDate) errors.push('Supply date missing or invalid');
          if (amount <= 0) errors.push('Achievement/invoice amount must be greater than zero');
        }
        return { rowNumber:i+2, storeName, suppliedDate, target, amount, collection, outstanding, recordAmount, isOpeningBalance, paymentDate, credit, dueDate, invoiceNumber, errors, source:r };
      });
      const { data: stores, error } = await supabase.from('stores').select('id,store_name').order('store_name');
      if (error) throw error;
      const byName = new Map((stores || []).map(s => [keyOf(s.store_name),s]));
      const initialMatches = {};
      parsed.forEach(row => { const found=byName.get(keyOf(row.storeName)); if(found) initialMatches[keyOf(row.storeName)]=found.id; });
      // Ignore unnamed summary/footer rows (for example, the report grand total).
      const importable = parsed.filter(row => row.storeName && (row.amount > 0 || row.outstanding > 0 || row.collection > 0));
      if (!importable.length) throw new Error('No rows with Achievement, Collection or Outstanding figures were found.');
      setMatches(Object.fromEntries(importable.map(row => [keyOf(row.storeName), initialMatches[keyOf(row.storeName)]]).filter(([,id]) => id)));
      setRows(importable); setFileName(file.name);
    } catch (e) { setNotice('Could not read this Excel file: ' + e.message); setRows([]); }
    finally { setBusy(false); }
  }

  const storeGroups = useMemo(() => {
    const map = new Map();
    rows.forEach(r => { if(r.storeName && !map.has(keyOf(r.storeName))) map.set(keyOf(r.storeName),r.storeName); });
    return [...map.entries()].map(([key,name]) => ({key,name}));
  }, [rows]);
  const validCount = rows.filter(r => !r.errors.length).length;
  const matchedCount = storeGroups.filter(g => matches[g.key]).length;

  async function importRows() {
    if (!rows.length) return;
    const invalid = rows.filter(r => r.errors.length);
    if (invalid.length) { const details = invalid.slice(0,8).map(r => 'Row ' + r.rowNumber + ' (' + (r.storeName || 'unnamed store') + '): ' + r.errors.join(', ')).join(' | '); setNotice(invalid.length + ' spreadsheet row(s) need correction. ' + details + (invalid.length > 8 ? ' | Plus ' + (invalid.length - 8) + ' more row(s).' : '')); return; }
    const unmatched = storeGroups.filter(g => !matches[g.key]);
    if (unmatched.length) { setNotice('Please match these store names first: ' + unmatched.slice(0,12).map(g => g.name).join(', ') + (unmatched.length > 12 ? ' and ' + (unmatched.length - 12) + ' more.' : '')); return; }
    setBusy(true); setNotice('');
    const batch = token();
    try {
      const newGroups = storeGroups.filter(g => matches[g.key] === '__new__');
      const created = {};
      for (const group of newGroups) {
        const { data, error } = await supabase.from('stores').insert({ store_name:group.name, state:'Edo', active:true }).select('id').single();
        if (error) throw error;
        created[group.key] = data.id;
      }
      const storeIds = { ...matches, ...Object.fromEntries(Object.entries(created)) };
      const periodDate = reportPeriod ? reportPeriod + '-01' : null;
      const payload = rows.map((r,i) => ({
        store_id: storeIds[keyOf(r.storeName)],
        invoice_number: r.invoiceNumber || ((r.isOpeningBalance ? 'OPEN-' : 'IMP-') + batch + '-' + String(i+1).padStart(4,'0')),
        supplied_date: r.isOpeningBalance ? null : r.suppliedDate,
        target: r.isOpeningBalance ? 0 : r.target,
        achievement: r.recordAmount,
        credit_days: r.credit,
        due_date: r.dueDate || null,
        is_opening_balance: r.isOpeningBalance,
        report_period: periodDate,
        notes: (r.isOpeningBalance ? 'Brought-forward opening balance. ' : '') + 'Imported from ' + fileName + ' (row ' + r.rowNumber + ', batch ' + batch + ')'
      }));
      const { data: insertedInvoices, error: invoiceError } = await supabase.from('sales_invoices').insert(payload).select('id');
      if (invoiceError) throw invoiceError;
      const paymentRows = rows.map((r,i) => ({ r, invoiceId: insertedInvoices?.[i]?.id })).filter(x => x.r.collection > 0 && x.invoiceId).map(x => ({ invoice_id:x.invoiceId, amount:x.r.collection, payment_date:x.r.paymentDate || null, method:'Imported', reference:'Excel import ' + batch, notes:'Collection imported from ' + fileName + ' (row ' + x.r.rowNumber + ')' }));
      if (paymentRows.length) {
        const { error: paymentError } = await supabase.from('collections').insert(paymentRows);
        if (paymentError) throw new Error('Invoices were imported, but some collections could not be saved: ' + paymentError.message);
      }
      const { error: historyError } = await supabase.from('import_batches').insert({
        file_name:fileName, uploaded_by:userId, status:'completed', total_rows:rows.length, imported_rows:rows.length
      });
      if (historyError) throw new Error('Invoices were imported, but import history could not be saved: ' + historyError.message);
      setResult({ imported:rows.length, openingBalances:rows.filter(r=>r.isOpeningBalance).length, stores:storeGroups.length, collections:paymentRows.length, batch });
      setRows([]); setMatches({});
    } catch (e) { setNotice('Import stopped: ' + e.message); }
    finally { setBusy(false); }
  }

  return <div className="excel-import">
    <div className="section-title"><div><h2>Excel sales import</h2><p>Preview your spreadsheet and match store names before importing invoices.</p></div><span className="table-count">Administrator only</span></div>
    <div className="panel excel-upload-panel">
      <div className="excel-upload-icon"><FileSpreadsheet size={26}/></div>
      <h2>Upload NIVEA sales workbook</h2>
      <p>Choose an .xlsx, .xls or .csv file. The first worksheet will be used.</p>
      <label className="excel-period-label">Report month<input type="month" value={reportPeriod} onChange={e=>setReportPeriod(e.target.value)}/></label>
      <label className="primary-small excel-file-label"><Upload size={16}/> Choose Excel file<input type="file" accept=".xlsx,.xls,.csv" onChange={e => readFile(e.target.files?.[0])}/></label>
      {fileName && <span className="excel-file-name">{fileName}</span>}
    </div>
    {result && <div className="info-note"><CheckCircle2 size={18}/><span>Imported {result.imported} financial rows ({result.openingBalances} brought-forward balances) for {result.stores} stores and {result.collections || 0} collections successfully. Batch reference: {result.batch}.</span></div>}
    {!!rows.length && <>
      <div className="excel-summary"><div><span>Spreadsheet rows</span><strong>{rows.length}</strong></div><div><span>Valid rows</span><strong>{validCount}</strong></div><div><span>Store names matched</span><strong>{matchedCount}/{storeGroups.length}</strong></div></div>
      <div className="panel excel-match-panel"><div className="panel-heading"><div><h2>Match store names</h2><p>Existing stores are matched automatically when names are identical. Choose Add new only when the store is genuinely new.</p></div></div>
        {storeGroups.map(g => <div className="excel-match-row" key={g.key}><strong>{g.name}</strong><select value={matches[g.key] || ''} onChange={e => setMatches(old => ({...old,[g.key]:e.target.value}))}><option value="">Choose existing store…</option><option value="__new__">＋ Add as a new store</option>{existingStores.map(store => <option key={store.id} value={store.id}>{store.store_name}</option>)}</select></div>)}
        <p className="excel-hint">Only exact name matches are preselected. For other names, choose an existing store in the dropdown or add a new store.</p>
      </div>
      <div className="panel"><div className="panel-heading"><div><h2>Import preview</h2><p>Review the first 30 rows before saving.</p></div><button className="secondary-btn" onClick={()=>{setRows([]);setMatches({});}}>Clear preview</button></div>
        <div className="table-scroll"><table><thead><tr><th>Row</th><th>Store</th><th>Supply date</th><th>Target</th><th>Record type</th><th>Achievement</th><th>Collection</th><th>Outstanding</th><th>Due date</th><th>Payment date</th><th>CD</th><th>Validation</th></tr></thead><tbody>{rows.slice(0,30).map(r=><tr key={r.rowNumber}><td>{r.rowNumber}</td><td>{r.storeName || '—'}</td><td>{r.suppliedDate || '—'}</td><td>{r.target.toLocaleString('en-NG')}</td><td>{r.isOpeningBalance ? 'Brought-forward debt' : 'New sale'}</td><td>{r.amount > 0 ? r.amount.toLocaleString('en-NG') : '—'}</td><td>{r.collection > 0 ? r.collection.toLocaleString('en-NG') : '—'}</td><td>{r.isOpeningBalance ? r.outstanding.toLocaleString('en-NG') : Math.max(r.amount-r.collection,0).toLocaleString('en-NG')}</td><td>{r.dueDate || '—'}</td><td>{r.paymentDate || (r.collection > 0 ? 'Enter later' : '—')}</td><td>{r.credit}</td><td>{r.errors.length ? <span className="excel-error">{r.errors.join(', ')}</span> : <span className="excel-valid">Valid</span>}</td></tr>)}</tbody></table></div>
        <div className="form-footer"><span className="excel-hint">Opening debt is recorded separately from sales. Due dates are preserved. If the spreadsheet has no collection date, the payment is imported without a date for the admin to complete later.</span><button className="primary-small" disabled={busy} onClick={importRows}>{busy ? 'Importing…' : 'Confirm and import invoices'}</button></div>
      </div>
    </>}
    <div className="info-note"><AlertCircle size={18}/><span>Excel imports create one invoice per spreadsheet row. Rows with Achievement figures become new sales. Rows with blank Achievement but Outstanding or Collection figures become brought-forward balances, with the original Due Date preserved and no invented Supply Date. Collection Date / Payment Date is optional during import. Payments without a date are flagged for admin completion later. Opening balances are kept separate from new sales. Blank CD defaults to 21 days.</span></div>
  </div>;
}
