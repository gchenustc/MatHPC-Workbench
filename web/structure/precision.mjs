export const DEFAULT_DECIMALS = 10;
export const MAX_DECIMALS = 16;

export function decimalFormatter(precision) {
    if (!Number.isInteger(precision) || precision < 0 || precision > MAX_DECIMALS) {
        throw new RangeError(`导出精度须为 0 至 ${MAX_DECIMALS} 位小数。`);
    }
    return value => {
        if (!Number.isFinite(value)) throw new RangeError('导出坐标必须为有限数值。');
        if (Math.abs(value) >= 1e21) {
            const [coefficient, exponent] = Math.abs(value).toExponential().split('e');
            const digits = coefficient.replace('.', '').padEnd(Number(exponent) + 1, '0');
            return (value < 0 ? '-' : '') + digits + (precision ? '.' + '0'.repeat(precision) : '');
        }
        const fixed = value.toFixed(precision);
        return Number(fixed) === 0 && fixed.startsWith('-') ? fixed.slice(1) : fixed;
    };
}

/** With fixed precision, right-align each numeric column to align decimal points. */
export function vectorColumns(vectors, format, align = false) {
    const rows = vectors.map(vector => vector.map(format));
    if (!align) return rows.map(row => row.join(' '));
    const widths = [0,0,0];
    for (const row of rows) row.forEach((value,i) => { widths[i] = Math.max(widths[i],value.length); });
    return rows.map(row => row.map((value,i) => value.padStart(widths[i])).join(' '));
}
