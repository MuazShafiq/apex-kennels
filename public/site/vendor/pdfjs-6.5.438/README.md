# PDF.js 6.5.438

The two minified modules are the unchanged legacy browser build from the
published Mozilla `pdfjs-dist@6.5.438` package. The Apache 2.0 license ships
alongside the modules. No network-hosted viewer, fonts or scripts are loaded.

To refresh the vendor files, use `npm pack pdfjs-dist@<version>` and copy
`LICENSE`, `legacy/build/pdf.min.mjs` and `legacy/build/pdf.worker.min.mjs`.
Keep the module URL and scoped Worker CSP together.
