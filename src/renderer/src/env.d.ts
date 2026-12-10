import type { FloodlightApi } from '../../shared/types'

declare global {
  interface Window {
    floodlight: FloodlightApi
  }
}

export {}
