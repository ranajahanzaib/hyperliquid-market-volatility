# Contributing

Contributions to Volatility Observatory are welcome. Before making a change,
review the [README](README.md), [methodology](docs/methodology.md), and
[implementation status](docs/implementation-status.md) so proposed behavior and
data limitations stay clear.

## Development setup

Install the required Rust, Node.js, pnpm, Python, uv, and Make versions, then
follow the [quick start](README.md#quick-start). Use a feature branch for each
change.

## Changes and pull requests

- Keep analyses reproducible and label unavailable or incomplete results as
  such. Do not fill missing observations with synthetic values unless the
  behavior is explicitly documented and selected by the user.
- Add or update tests when changing behavior. Run `make test`, `make lint`, and
  `make build` when the change affects the corresponding components.
- Update public documentation when commands, data handling, methods, or API
  behavior change.
- Open a pull request with a concise summary, rationale, and relevant test or
  validation results. Note any known limitations and compatibility changes.

For defects or proposed features, use the repository's GitHub issue templates.
Security concerns should follow the private reporting process in
[SECURITY.md](.github/SECURITY.md).
