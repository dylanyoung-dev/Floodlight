// Images imported by the renderer resolve to their URL (Vite).
declare module '*.svg' {
  const url: string
  export default url
}
