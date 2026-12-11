# Frontend

The full project documentation — overview, architecture, API, setup, safeguards, testing, and limitations — lives in the root [`README.md`](../README.md). Start there.

## Frontend-only quick reference

```bash
npm.cmd --prefix frontend install
npm.cmd --prefix frontend run dev    # Vite dev server
npm.cmd --prefix frontend test       # csvExport utility tests (node --test)
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```

The dashboard (`src/App.jsx`) talks to the backend at `http://localhost:5000/api` — start the backend first in its own terminal with:

```bash
cd backend
node index.js
```

See the root README for `.env` setup and the recommended Node.js version.
