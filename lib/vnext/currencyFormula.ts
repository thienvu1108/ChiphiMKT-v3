export interface ParsedFormulaResult {
  total: number;
  items: { amount: number; label: string }[];
  displayString: string;
}

// Fast cache for formula parsing strings
const formulaCache = new Map<string, ParsedFormulaResult>();
const MAX_CACHE_SIZE = 1000;

export const parseCurrencyFormula = (input: any): ParsedFormulaResult => {
  if (input === undefined || input === null || input === '' || input === 0 || input === '0') {
    return { total: 0, items: [], displayString: '' };
  }

  if (typeof input === 'number') {
    if (isNaN(input)) return { total: 0, items: [], displayString: '' };
    return {
      total: input,
      items: [{ amount: input, label: 'Khoản chi' }],
      displayString: input.toLocaleString('vi-VN') + ' đ'
    };
  }

  const str = String(input).trim();
  if (!str || str === '0' || str === 'undefined' || str === 'null') {
    return { total: 0, items: [], displayString: '' };
  }

  if (formulaCache.has(str)) {
    return formulaCache.get(str)!;
  }

  // Fast path for simple numeric strings without formula characters
  if (/^-?[0-9.,\s]+$/.test(str)) {
    const cleanStr = str.replace(/[.,\s]/g, '');
    const num = cleanStr ? parseFloat(cleanStr) : 0;
    const res = {
      total: isNaN(num) ? 0 : num,
      items: [{ amount: isNaN(num) ? 0 : num, label: 'Khoản chi' }],
      displayString: num ? num.toLocaleString('vi-VN') + ' đ' : ''
    };
    if (formulaCache.size >= MAX_CACHE_SIZE) formulaCache.clear();
    formulaCache.set(str, res);
    return res;
  }

  const parts = str.split(/[+\n;]/);
  const items: { amount: number; label: string }[] = [];
  let total = 0;

  for (let i = 0; i < parts.length; i++) {
    const trimmed = parts[i].trim();
    if (!trimmed) continue;

    const numRegex = /(-?[0-9.,]+)\s*([kKmM]?)/;
    const match = trimmed.match(numRegex);
    if (match) {
      const numStr = match[1].replace(/[.,]/g, '');
      let val = parseFloat(numStr) || 0;
      const unit = (match[2] || '').toLowerCase();
      if (unit === 'k') {
        val *= 1000;
      } else if (unit === 'm') {
        val *= 1000000;
      }

      let label = trimmed.replace(match[0], '').trim();
      label = label.replace(/^\s*[()]\s*/, '').replace(/\s*[()]\s*$/, '').trim();

      items.push({
        amount: val,
        label: label || 'Khoản chi'
      });
      total += val;
    }
  }

  const displayString = items
    .map(itm => `${itm.amount.toLocaleString('vi-VN')} đ${itm.label !== 'Khoản chi' ? ` (${itm.label})` : ''}`)
    .join(' + ');

  const res: ParsedFormulaResult = {
    total,
    items,
    displayString
  };

  if (formulaCache.size >= MAX_CACHE_SIZE) formulaCache.clear();
  formulaCache.set(str, res);
  return res;
};
