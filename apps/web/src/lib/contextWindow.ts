const formats = new Map<string, Intl.NumberFormat>();

function formatNumber(value: number, locale: string | undefined, digits = 1): string {
  const key = `${digits}:${locale ?? ""}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      // A count that moves keeps its width through a trailing zero.
      minimumFractionDigits: digits > 1 ? digits : 0,
      maximumFractionDigits: digits,
      useGrouping: false,
    });
    formats.set(key, format);
  }
  return format.format(value);
}

// Callers pass `useFormattingLocale()` so the React Compiler re-formats on a language switch.
export function formatContextWindowTokens(
  value: number | null,
  locale: string | undefined,
  precise = false,
): string {
  if (value === null || !Number.isFinite(value)) {
    return formatNumber(0, locale);
  }
  if (precise && value >= 10_000) {
    if (value < 999_950) return `${formatNumber(value / 1_000, locale)}K`;
    if (value < 999_995_000) return `${formatNumber(value / 1_000_000, locale, 2)}M`;
  }
  if (value < 1_000) {
    return formatNumber(Math.round(value), locale);
  }
  if (value < 10_000) {
    return `${formatNumber(Math.round(value / 100) / 10, locale)}K`;
  }
  if (value < 999_500) {
    return `${formatNumber(Math.round(value / 1_000), locale)}K`;
  }
  if (value < 999_950_000) {
    return `${formatNumber(Math.round(value / 100_000) / 10, locale)}M`;
  }
  return `${formatNumber(Math.round(value / 100_000_000) / 10, locale)}B`;
}
