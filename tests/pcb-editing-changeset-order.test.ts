import { expect, test } from "bun:test"
import {
  AltiumEditConflictError,
  AltiumRecord,
  applyAltiumPcbChangeSet,
  cloneAltiumNode,
  invertAltiumPcbChangeSet,
  parseAltiumAscii,
  parseAltiumPcbDoc,
  runPcbEditTransaction,
} from "../lib"

test("preserves exact record order across mixed insert/remove change sets and rolls back atomically on conflict", () => {
  const source = [
    "|RECORD=Board|VERSION=5.0",
    "|RECORD=Track|LAYER=TOP|X1=0mil|Y1=0mil|X2=10mil|Y2=0mil|WIDTH=5mil",
    "|RECORD=Track|LAYER=TOP|X1=20mil|Y1=0mil|X2=30mil|Y2=0mil|WIDTH=5mil\n",
  ].join("\n")

  const original = parseAltiumPcbDoc(source)
  const transaction = runPcbEditTransaction(original, (draft) => {
    const inserted = parseAltiumAscii(
      "|RECORD=Track|LAYER=TOP|X1=40mil|Y1=0mil|X2=50mil|Y2=0mil|WIDTH=5mil\n",
    )[0]
    if (!(inserted instanceof AltiumRecord)) {
      throw new Error("Expected parsed track record")
    }
    draft.insertRecord(inserted, 1)
    draft.removeRecord(draft.records[3]!)
  })

  const applied = cloneAltiumNode(original, { preserveNodeIds: true })
  applyAltiumPcbChangeSet(applied, transaction.changeSet)
  expect(applied.getString()).toBe(transaction.document.getString())

  applyAltiumPcbChangeSet(
    applied,
    invertAltiumPcbChangeSet(transaction.changeSet),
  )
  expect(applied.getString()).toBe(original.getString())

  const conflicting = cloneAltiumNode(original, { preserveNodeIds: true })
  conflicting.records[2]!.set("WIDTH", "9mil")
  const snapshotBeforeConflict = conflicting.getString()
  expect(() =>
    applyAltiumPcbChangeSet(conflicting, transaction.changeSet),
  ).toThrow(AltiumEditConflictError)
  expect(conflicting.getString()).toBe(snapshotBeforeConflict)
})
