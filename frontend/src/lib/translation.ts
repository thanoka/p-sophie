export type Translate = (copy: string, ...values: (string | number)[]) => string;
export type TranslationMessage = [copy: string, ...values: (string | number)[]];

export const interpolate: Translate = (copy, ...values) =>
  values.length ? copy.replace(/\{(\d+)\}/g, (token, digit) => String(values[Number(digit) - 1] ?? token)) : copy;
