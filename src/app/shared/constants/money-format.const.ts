// Money is a whole number of hryvnias, so it shows no decimals.
export const MONEY_FORMAT = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
