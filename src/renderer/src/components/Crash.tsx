import { Component, type ReactNode } from 'react'
import { RotateCw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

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
      <div className="flex h-screen flex-col gap-4 overflow-auto bg-background p-16 text-foreground">
        <span className="flex size-10 items-center justify-center rounded-lg border border-destructive/40 bg-destructive/10 text-destructive">
          <TriangleAlert className="size-5" />
        </span>
        <h1 className="text-[22px] font-bold tracking-tight">Something broke in this window</h1>
        <p className="text-[13px] text-muted-foreground">Your project, map layout and settings are saved. Reloading the window usually fixes it.</p>
        <pre className="max-w-[900px] overflow-auto rounded-lg border border-[var(--c-3a2424)] bg-[var(--c-141010)] p-3.5 font-mono text-xs leading-[18px] whitespace-pre-wrap text-[var(--c-f0a0a0)]">
          {String(error.stack ?? error.message).split('\n').slice(0, 8).join('\n')}
        </pre>
        <div className="flex gap-2">
          <Button onClick={() => location.reload()}>
            <RotateCw /> Reload window
          </Button>
          <Button variant="outline" onClick={() => this.setState({ error: null })}>
            Try to carry on
          </Button>
        </div>
      </div>
    )
  }
}
