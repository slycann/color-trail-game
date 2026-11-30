// Wrangler bundles .html files as text (see [[rules]] in wrangler.toml).
declare module '*.html' {
  const text: string;
  export default text;
}
