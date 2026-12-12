// electron-vite copies files imported with ?asset next to the built main process and gives back their path.
declare module '*?asset' {
  const path: string
  export default path
}

// Vite inlines files imported with ?raw as their text (the mapping skill, for the MCP server).
declare module '*?raw' {
  const text: string
  export default text
}
