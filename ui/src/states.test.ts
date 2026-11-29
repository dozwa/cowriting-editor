import { expect, test } from 'vitest'
import { differences } from './states'

test('a state that is the present text differs in nothing, whatever the empty lines between its paragraphs', () => {
  expect(differences('One.\n\nTwo.', 'One.\n\nTwo.')).toEqual([])
  expect(differences('One.\n\n\nTwo.\n', 'One.\n \nTwo.')).toEqual([])
  expect(differences('', '')).toEqual([])
})

test('a paragraph only the state has would come back, and one only the present text has would go, in the order of the text', () => {
  const present = '# Title\n\nKept.\n\nWritten this afternoon.\n\nThe end.'
  const state = '# Title\n\nDeleted since.\n\nKept.\n\nThe end.'
  expect(differences(present, state)).toEqual([
    { kind: 'back', text: 'Deleted since.' },
    { kind: 'gone', text: 'Written this afternoon.' },
  ])
})

test('a changed paragraph is one that goes and one that comes back, side by side', () => {
  expect(differences('A.\n\nWe asked 48 people.\n\nC.', 'A.\n\nWe recruited 48 subjects.\n\nC.')).toEqual([
    { kind: 'gone', text: 'We asked 48 people.' },
    { kind: 'back', text: 'We recruited 48 subjects.' },
  ])
})

test('everything is new against an empty state, and everything comes back from an emptied document', () => {
  expect(differences('One.\n\nTwo.', '')).toEqual([{ kind: 'gone', text: 'One.' }, { kind: 'gone', text: 'Two.' }])
  expect(differences('', 'One.\n\nTwo.')).toEqual([{ kind: 'back', text: 'One.' }, { kind: 'back', text: 'Two.' }])
})

test('a paragraph that stands twice is compared by its place, not found once and for all', () => {
  expect(differences('Same.\n\nSame.\n\nNew.', 'Same.\n\nOld.\n\nSame.')).toEqual([
    { kind: 'back', text: 'Old.' },
    { kind: 'gone', text: 'New.' },
  ])
})
