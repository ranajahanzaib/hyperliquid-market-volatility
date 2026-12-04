# Methodology

## Returns

For eligible adjacent-minute observations, `rₜ = ln(closeₜ / closeₜ₋₁)`. Returns are undefined across longer gaps. Current volatility is the sample standard deviation of eligible minute returns. The descriptive continuous-crypto annualization is `s × √525,600`; no such annualization is applied to outcomes or session-bound instruments.

## Realized variance

The processed table sums `rₜ²` over eligible adjacent-minute returns. It is an incomplete observed-minute sum whenever some minutes are absent, and is not labeled a complete daily realized-volatility estimate. Reports include row and return counts, timestamps, and unknown gap counts to make this limitation visible.

## Quality

Rows require finite positive OHLC prices, nonnegative volume, and consistent OHLC bounds. Invalid rows are written to a quarantine Parquet file with a reason. Duplicate market-minute keys are reduced deterministically by keeping the first sorted source row; a future quality report should separately quantify conflicting duplicates.
