export const fmt = (n: number): string => n.toLocaleString('en-US')

export const plural = (n: number, one: string, many = `${one}s`): string => `${fmt(n)} ${n === 1 ? one : many}`

export const signed = (n: number): string => (n > 0 ? `+${fmt(n)}` : fmt(n))
