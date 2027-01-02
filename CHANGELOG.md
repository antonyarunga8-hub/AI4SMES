# Changelog

Changes since 2026-11-16 are in the [merged pull requests](https://github.com/antonyarunga8-hub/AI4SMES/pulls?q=is%3Amerged).

## [2027-01-02] Reading a download back in
- An owner can read the file from “Download everything” into a new, empty business, after seeing what is in it.
- The download now also keeps which records came from the demo, so that they are not brought over twice.

## [2027-01-01] Logo, README and screenshots
- Redrew the owner's logo as vector files, with versions for light and dark backgrounds, one colour, app icons and the browser tab.
- Put it into the demo, the app and the pictures shown with shared links.
- Added brand guidelines and 43 screenshots of the running software.
- Rewrote the README. The long lists of features and addresses moved to `documentation-assets/guides`.

## [2026-11-16] Milestone 2 - Production Hardening, PWA, CSV Export & Performance Optimization
- Added React ErrorBoundary component (`ErrorBoundary.jsx`) for resilient crash prevention.
- Added GitHub Pages SPA routing fallback (`public/404.html`) and URL query decoding in `index.html`.
- Added PWA Web App Manifest (`public/manifest.json`) and offline service worker (`public/sw.js`).
- Added Pan-African SVG vector favicon (`public/favicon.svg`).
- Added CSV Export functionality to Bookkeeping Assistant (Invoices ledger) and Sales CRM (Leads pipeline).
- Optimized Vite bundle with Rollup modular chunking for `recharts`, `lucide-react`, and `firebase`.
- Added Open Graph and Twitter card meta tags for WhatsApp & social media link sharing.

## [2026-11-16] Milestone 1 - Full-Stack Build Completion
- Implemented Light/Dark theme engine.
- Integrated core modules: Bookkeeping, Sales Lead, Marketing, Customer Service, Business Advisor.
- Added M-Pesa STK push simulator.
- Implemented AI command dispatcher (Jambo AI).
- Hidden founders and growth roadmap sections per product launch requirements.
- Verified development server runs (`npm run dev`).
- Confirmed repository is clean and up‑to‑date.
