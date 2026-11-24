# Contributing to City Dashboard

Thanks for contributing!

## Local Setup

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-improvement
   ```
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Run tests before and after making changes:
   ```bash
   npm test
   ```

## Guidelines

- Never commit real API keys or `.env` files — document new environment variables in `.env.example`.
- Keep upstream HTTP calls injectable via `createApp({ fetchImpl })` so all routes remain deterministically testable.
- Use safe DOM APIs (`createElement`, `textContent`) rather than `innerHTML` on untrusted API strings.
