# Missing-minute policy

Reservoir does not emit bars for minutes without trades. The current implementation uses strict clock time: a one-minute return is calculated only from exact neighboring minute timestamps. Gaps longer than one minute are retained as `unknown_gap`, never converted to flat prices or zero returns. This conservative rule avoids future information and prevents unknown intervals from entering return features.

The source alone cannot confirm that a missing minute means inactivity. Market boundaries and source outage classification require more evidence than this implementation currently has. Previous-tick sampling and observed-event returns are not yet implemented. Every current return and volatility response identifies the strict policy and source revision.
