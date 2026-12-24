# Frontend — NHL Shot Quality Lab

React 19 + TypeScript + Vite interface for the four modes (**Single Shot**, **Compare Shots**, **Historical Shots**, and **Model Evaluation**).

For complete setup, Node version requirements (`24.24.0`, pinned in [`../.nvmrc`](../.nvmrc)), data preparation, backend startup, and architecture details, see the root **[README.md](../README.md)**.

## Quick Commands (run from repository root)

```bash
nvm use
(cd frontend && npm ci)
(cd frontend && npm run dev)
(cd frontend && npm run test && npm run lint && npm run typecheck && npm run build)
```

By default, Vite proxies `/health`, `/predict`, `/historical`, and `/evaluation` to `http://127.0.0.1:8000` (override with `VITE_API_TARGET`).
