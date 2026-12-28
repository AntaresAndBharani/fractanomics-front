// Vite `?raw` imports resolve to the file's text content (used by config regression tests).
declare module "*?raw" {
  const content: string;
  export default content;
}
