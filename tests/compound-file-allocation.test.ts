import { expect, spyOn, test } from "bun:test"
import { createHash } from "node:crypto"
import CFB from "cfb"
import {
  AltiumSerializationError,
  serializeAltiumPcbDocToBinary,
  serializeAltiumSchDocToBinary,
  writeAltiumCompoundFile,
} from "../lib"
import { binaryDocumentPcbSource } from "./fixtures/binary-document-creation"
import {
  FREESECT,
  readCompoundFileAllocation,
} from "./fixtures/compound-file-allocation"
import { createFragmentedCompoundFile } from "./fixtures/fragmented-compound-file"

const streams = (bytes: Uint8Array) => {
  const parsed = CFB.read(bytes, { type: "buffer" })
  return parsed.FileIndex.flatMap((entry, index) =>
    entry.type === 2
      ? [
          {
            path: parsed.FullPaths[index],
            hash: createHash("sha256")
              .update(Uint8Array.from(entry.content ?? []))
              .digest("hex"),
          },
        ]
      : [],
  )
}

const expectFreePadding = (bytes: Uint8Array) => {
  const { fat, miniFat, sectorCount, miniSectorCount } =
    readCompoundFileAllocation(bytes)
  const unused = [...fat.slice(sectorCount), ...miniFat.slice(miniSectorCount)]
  expect(unused.every((entry) => entry === FREESECT)).toBe(true)
}

test("writes free allocation padding", () => {
  for (const bytes of [
    serializeAltiumPcbDocToBinary(binaryDocumentPcbSource),
    serializeAltiumSchDocToBinary("|RECORD=31"),
  ]) {
    expectFreePadding(bytes)
  }
})

test("preserves streams and live allocations", () => {
  for (const sizes of [
    [4096],
    [0, 63, 64, 65, 4095, 4096, 4097, 8 * 1024 * 1024, ...Array(150).fill(65)],
  ]) {
    const compound = CFB.utils.cfb_new()
    for (const entry of compound.FileIndex) {
      if (entry.type === 2) {
        entry.content = new Uint8Array(0)
        entry.size = 0
      }
    }
    for (const [index, size] of sizes.entries()) {
      CFB.utils.cfb_add(
        compound,
        `stream-${index}`,
        new Uint8Array(size).fill(index),
      )
    }
    const original = new Uint8Array(CFB.write(compound, { type: "buffer" }))
    const output = writeAltiumCompoundFile(compound)
    const before = readCompoundFileAllocation(original)
    const after = readCompoundFileAllocation(output)

    expectFreePadding(output)
    expect(streams(output)).toEqual(streams(original))
    expect(after.fat.slice(0, after.sectorCount)).toEqual(
      before.fat.slice(0, before.sectorCount),
    )
    expect(after.miniFat.slice(0, after.miniSectorCount)).toEqual(
      before.miniFat.slice(0, before.miniSectorCount),
    )
    if (sizes.length === 1) {
      expect(after.miniFat).toEqual([])
    } else {
      expect(after.fat.length).toBeGreaterThan(109 * 128)
      expect(after.miniFat.length).toBeGreaterThan(128)
    }
  }
})

for (const scenario of [
  { table: "FAT" as const, extendedDifat: false },
  { table: "FAT" as const, extendedDifat: true },
  { table: "MiniFAT" as const, extendedDifat: false },
]) {
  test(`rejects non-contiguous ${scenario.table} sectors${scenario.extendedDifat ? " referenced through extended DIFAT" : ""}`, () => {
    const { compound, original, bytes, tableSector, sectorSize } =
      createFragmentedCompoundFile(scenario)
    // Confirm valid fragmentation with unchanged streams, then independently
    // inspect the allocation tables before testing the writer's assumptions.
    expect(streams(bytes)).toEqual(streams(original))
    const allocation = readCompoundFileAllocation(bytes)
    const sectors =
      scenario.table === "FAT"
        ? allocation.fatSectors
        : allocation.miniFatSectors
    expect(sectors.at(-1)).not.toBe((sectors.at(-2) ?? 0) + 1)
    const gap = bytes.slice(
      (tableSector + 1) * sectorSize,
      (tableSector + 2) * sectorSize,
    )
    expect(gap.every((byte) => byte === 0x5a)).toBe(true)
    // Fragmented input is still supported: cfb rebuilds it into a contiguous
    // output layout that the padding writer can handle normally.
    const repacked = writeAltiumCompoundFile(
      CFB.read(bytes, { type: "buffer" }),
    )
    expectFreePadding(repacked)
    expect(streams(repacked)).toEqual(streams(original))
    const before = bytes.slice()
    // cfb currently emits contiguous tables. Substitute another valid output
    // layout to guard against a future dependency change without mocking parsing.
    const write = spyOn(CFB, "write").mockReturnValue(bytes)
    try {
      expect(() => writeAltiumCompoundFile(compound)).toThrow(
        AltiumSerializationError,
      )
      expect(() => writeAltiumCompoundFile(compound)).toThrow(
        `non-contiguous ${scenario.table}`,
      )
      expect(bytes).toEqual(before)
    } finally {
      write.mockRestore()
    }
  })
}
