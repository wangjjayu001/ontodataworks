export function quoteIdentifier(name) {
  return '"' + String(name).replaceAll('"', '""') + '"';
}

export function selectTable(asset) {
  return `SELECT *\nFROM ${quoteIdentifier(asset.namespace)}.${quoteIdentifier(asset.table_name)}\nLIMIT 50;`;
}

export function csvCell(value) {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}
