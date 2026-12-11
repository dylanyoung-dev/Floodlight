import { Component, type ReactNode } from 'react'

// Catches a render error anywhere in the app, so it shows what went wrong and a way back instead of a
// black window (React drops the whole tree on an uncaught error). The error also goes to main.log.
export default class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    console.error('Floodlight: the window crashed', error, info.componentStack)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="crash">
        <h1>Something broke in this window</h1>
        <p className="muted">Your project, map layout and settings are saved. Reloading the window usually fixes it.</p>
        <pre className="mono">{String(error.stack ?? error.message).split('\n').slice(0, 8).join('\n')}</pre>
        <div className="crash-actions">
          <button type="button" className="btn primary" onClick={() => location.reload()}>
            Reload window
          </button>
          <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
            Try to carry on
          </button>
        </div>
      </div>
    )
  }
}
