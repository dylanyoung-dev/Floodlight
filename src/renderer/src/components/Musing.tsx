import { useEffect, useState } from 'react'

// What the app says while it thinks: a word or two, changing every couple of seconds, in place of a plain
// "Loading…". Architecture, city building and a little nonsense.
export const MUSINGS = [
  'Articulating',
  'Zesting',
  'Reticulating splines',
  'Untangling wires',
  'Herding lambdas',
  'Pouring foundations',
  'Drafting blueprints',
  'Zoning districts',
  'Laying cable',
  'Routing pipes',
  'Calibrating floodlights',
  'Surveying the sprawl',
  'Counting packets',
  'Aligning girders',
  'Tightening bolts',
  'Consulting the load-bearing walls',
  'Placing streetlights',
  'Negotiating with DNS',
  'Polishing connectors',
  'Unspooling threads',
  'Waking the queues',
  'Asking the database nicely',
  'Charting the currents',
  'Plotting nodes',
  'Smoothing the edges',
  'Pondering',
  'Percolating',
  'Mulling it over'
]

const pick = (not?: string): string => {
  const pool = MUSINGS.filter((m) => m !== not)
  return pool[Math.floor(Math.random() * pool.length)]
}

// A random musing that moves on every few seconds, never the same one twice in a row.
export function useMusing(every = 2200): string {
  const [word, setWord] = useState(() => pick())
  useEffect(() => {
    const t = setInterval(() => setWord((w) => pick(w)), every)
    return () => clearInterval(t)
  }, [every])
  return word
}

export default function Musing({ every }: { every?: number }): JSX.Element {
  const word = useMusing(every)
  return (
    <span key={word} className="animate-in fade-in-0 duration-300" aria-live="polite">
      {word}…
    </span>
  )
}
