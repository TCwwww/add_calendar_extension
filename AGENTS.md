# Repository Guidelines

## Project Structure & Module Organization
- `src/`: TypeScript source.
  - `lib/`: extraction, validation, calendar, time, and LLM helpers (e.g., `extract-heuristics.ts`, `calendar.ts`).
  - `content.ts`: content script; `sw.ts`: service worker; `client.ts`: messaging utils.
  - `ui/`: React UI for `popup.html/tsx` and `options.html/tsx`.
- `extension/public/`: static assets copied unchanged.
- `extension/dist/`: build output loaded in Chrome.
- `test-page.html`: local page to exercise extraction.

## Build, Test, and Development Commands
- `npm run dev`: Vite dev mode for rapid iteration.
- `npm run build`: Production bundle to `extension/dist/` with manifest/assets.
- `npm run preview`: Serve the built extension bundle locally.

Example: `npm install && npm run build` then load `extension/dist` via `chrome://extensions → Load unpacked`.

## Coding Style & Naming Conventions
- **Language**: TypeScript (strict). React functional components.
- **Formatting**: 2‑space indent, semicolons, single quotes. Keep imports sorted and narrow.
- **Files**: lowercase with dashes where needed (e.g., `llm-client.ts`, `extract-heuristics.ts`).
- **Types**: define in `src/types.ts`; prefer explicit types over `any`.
- **Modules**: colocate helpers in `src/lib/`; avoid circular deps.

## Testing Guidelines
- **Framework**: None configured; manual QA required.
- **Manual flow**:
  1) `npm run build`
  2) Load `extension/dist` in Chrome (Developer Mode).
  3) Open a page or `test-page.html` and use the popup.
- **Scenarios**: heuristics‑only vs AI mode, duplicate detection, all‑day vs timed events, timezone handling.
- **Future**: If adding tests, use Vitest + JSDOM; place under `src/**/__tests__` and mirror file paths.

## Commit & Pull Request Guidelines
- **Commits**: Use Conventional Commits (e.g., `feat(ui): add bulk create` / `fix(lib): handle ISO dates`). Keep changes scoped and readable.
- **PRs**: Include summary, linked issues, screenshots/GIFs for UI, and testing notes (pages used, modes toggled). Touch only related files; update README when behavior changes.

## Security & Configuration Tips
- Do not hardcode secrets. Enter the OpenAI key in the Options page.
- Set the Google OAuth Client ID in `extension/manifest.json` after build if required by your setup.
- Validate user inputs and URLs; prefer least scopes in the manifest and Calendar API.
