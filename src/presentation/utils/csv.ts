/** Client-side CSV export (admin lists and reports). Mirrors the approved build's download()/csv() helpers. */
export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const raw = String(v);
    // Members type some of these values, so stop Excel running them as formulas.
    const s = /^[=@\t\r]|^[+-](?![\d\s().-]+$)/.test(raw) ? `'${raw}` : raw;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob(
    [[headers, ...rows].map((r) => r.map(esc).join(',')).join('\n')],
    { type: 'text/csv;charset=utf-8' },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
