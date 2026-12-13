export function fmtNum(v, digits = 0) {
  if (v == null || !Number.isFinite(v)) return '–';
  return v.toLocaleString('en-CA', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return '–';
  const p = v * 100;
  const digits = p === 0 ? 0 : p < 1 ? 2 : p < 10 ? 1 : 0;
  return `${p.toFixed(digits)}%`;
}

export function fmtMoney(v) {
  if (v == null || !Number.isFinite(v)) return '–';
  return '$' + Math.round(v).toLocaleString('en-CA');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
