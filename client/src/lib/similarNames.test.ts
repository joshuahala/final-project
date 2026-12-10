import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { areSimilar, categoriesOf, findMergeCandidates, nameCounts, normalizeName, pairKey, withoutIgnored } from './similarNames.ts'

const ev = (description: string, category_id = 1) => ({ description, category_id })

describe('normalizeName', () => {
  it('ignores case, punctuation, spacing and a plural s', () => {
    assert.equal(normalizeName('  Gym!! '), 'gym')
    assert.equal(normalizeName('Study   Sessions'), 'study session')
    assert.equal(normalizeName('Class'), 'class')
  })
})

describe('areSimilar', () => {
  it('matches punctuation, plural and small typos', () => {
    assert.equal(areSimilar('Gym', 'gym.'), true)
    assert.equal(areSimilar('Workout', 'Workouts'), true)
    assert.equal(areSimilar('Homework', 'Homwork'), true)
  })
  it('does not match different activities', () => {
    assert.equal(areSimilar('Reading', 'Reading emails'), false)
    assert.equal(areSimilar('Run', 'Sun'), false)
    assert.equal(areSimilar('Dinner', 'Lunch'), false)
  })
})

describe('findMergeCandidates', () => {
  const descriptions = ['Gym', 'Gym', 'gym', 'GYM.', 'Gyms', 'Dinner', 'Lunch'].map(ev)
  it('splits own spellings from similar names', () => {
    const { own, similar } = findMergeCandidates(descriptions, 'Gym')
    assert.deepEqual(own.map((o) => [o.name, o.count]), [
      ['Gym', 2],
      ['gym', 1],
    ])
    assert.deepEqual(similar.map((s) => s.name).sort(), ['GYM.', 'Gyms'])
  })
  it('finds nothing for a unique name', () => {
    const { own, similar } = findMergeCandidates(descriptions, 'Dinner')
    assert.equal(own.length, 1)
    assert.deepEqual(similar, [])
  })
})

describe('nameCounts', () => {
  it('counts trimmed spellings, most used first', () => {
    assert.deepEqual(
      nameCounts([' a', 'b', 'a ', ''].map((d) => ev(d))).map((n) => [n.name, n.count]),
      [
        ['a', 2],
        ['b', 1],
      ],
    )
  })
  it('lists categories, most used first, and spots a mix', () => {
    const names = nameCounts([ev('Gym', 2), ev('Gym', 2), ev('Gym', 1), ev('Gyms', 3)])
    assert.deepEqual(names.find((n) => n.name === 'Gym')?.categoryIds, [2, 1])
    assert.deepEqual(categoriesOf(names).sort(), [1, 2, 3])
    assert.deepEqual(categoriesOf(nameCounts([ev('Run', 1), ev('Runs', 1)])), [1])
  })
})

describe('ignored pairs', () => {
  it('treats a pair the same either way round and ignores case', () => {
    assert.equal(pairKey('Gym', 'gyms'), pairKey(' GYMS', 'gym'))
  })
  it('hides names the person said are different', () => {
    const c = findMergeCandidates(['Gym', 'Gyms', 'GYM.'].map(ev), 'Gym')
    const left = withoutIgnored(c, 'Gym', new Set([pairKey('gym', 'gyms')]))
    assert.deepEqual(left.similar.map((s) => s.name), ['GYM.'])
  })
})
