/* Services write an amount in the smallest unit of its currency: 1250 is 12.50 dollars,
   but 1250 yen. HQ used to divide everything by a hundred. */

const STRIPE_WHOLE = new Set(
  "BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF".split(" "),
);
const THOUSANDTHS = new Set("BHD JOD KWD OMR TND".split(" "));
const META_WHOLE = new Set(
  "CLP COP CRC HUF IDR ISK JPY KRW PYG TWD VND".split(" "),
);

const stripeUnit = (currency) =>
  STRIPE_WHOLE.has(currency) ? 1 : THOUSANDTHS.has(currency) ? 1000 : 100;

export const fromStripe = (amount, currency) =>
  Number(amount ?? 0) / stripeUnit(currency);
export const toStripe = (amount, currency) =>
  Math.round(amount * stripeUnit(currency));

const metaUnit = (currency) => (META_WHOLE.has(currency) ? 1 : 100);
export const fromMeta = (amount, currency) =>
  Number(amount ?? 0) / metaUnit(currency);
export const toMeta = (amount, currency) =>
  Math.round(amount * metaUnit(currency));
