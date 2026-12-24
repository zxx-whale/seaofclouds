import { describe, expect, it } from 'vitest'
import { parseCapabilities, parseVersionLine } from '../../src/main/services/agentAdapters/types'
import { normalizeModelsUrl, extractModels } from '../../src/main/services/providerService'
import { maskKey } from '../../src/main/services/secretUtils'

describe('M2 pure logic', () => {
  it('masks provider keys without exposing short values', () => {
    expect(maskKey('')).toBe('')
    expect(maskKey('short')).toBe('****')
    expect(maskKey('abcdefghi')).toBe('abc****fghi')
  })

  it('parses versions and only confirmed help capabilities', () => {
    expect(parseVersionLine('claude 2.1.353', 'claude')).toBe('2.1.353')
    expect(parseVersionLine('codex v0.179.0', 'codex')).toBe('0.179.0')
    expect(parseCapabilities('--output-format stream-json\n--json-schema\n--read-only')).toMatchObject({
      streamingJson: true,
      structuredOutput: true,
      readonlyPlan: true,
      permissionHook: false,
    })
  })

  it('normalizes models endpoint and reads OpenAI-compatible model lists', () => {
    expect(normalizeModelsUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1/models')
    expect(normalizeModelsUrl('https://api.example.com/v1/models')).toBe('https://api.example.com/v1/models')
    expect(extractModels({ data: [{ id: 'a' }, { id: 'b' }] })).toEqual(['a', 'b'])
    expect(extractModels(['x', { id: 'y' }, null])).toEqual(['x', 'y'])
  })
})
