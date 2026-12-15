import { describe, expect, it } from 'vitest'
import { TECH_SERVICES } from '../../../shared/types'
import { CLOUD_PARTS, shownStack } from './clouds'

describe('cloud service icons', () => {
  it("drops a cloud's own logo when one of its services is there", () => {
    expect(shownStack(['Cloud Run', 'Google Cloud'])).toEqual(['Cloud Run'])
    expect(shownStack(['Azure Functions', 'Azure', 'Next.js'])).toEqual(['Azure Functions', 'Next.js'])
    expect(shownStack(['AWS Lambda', 'AWS'])).toEqual(['AWS Lambda'])
    expect(shownStack(['Azure', 'Cloud Run'])).toEqual(['Azure', 'Cloud Run'])
    expect(shownStack(['Google Cloud'])).toEqual(['Google Cloud'])
  })

  it("lists each cloud's services in the catalog", () => {
    const groups = Object.fromEntries(TECH_SERVICES.map((g) => [g.group, g.items]))
    for (const [name, cloud] of Object.entries(CLOUD_PARTS)) expect(groups[cloud], name).toContain(name)
  })
})
