import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import CFB from "cfb"
import {
  serializeAltiumPcbDocToBinary,
  serializeAltiumSchDocToBinary,
  writeAltiumCompoundFile,
} from "../lib"
import { normalizeCompoundFileAllocation } from "../lib/serialization/normalize-compound-file-allocation"
import { binaryDocumentPcbSource } from "./fixtures/binary-document-creation"
import {
  FREESECT,
  readCompoundFileAllocation,
} from "./fixtures/compound-file-allocation"

const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex")

test("preserves every stream and live chain across extended DIFAT and MiniFAT tables", () => {
  const compound = CFB.utils.cfb_new()
  CFB.utils.cfb_add(
    compound,
    "large",
    new Uint8Array(8 * 1024 * 1024).fill(0x5a),
  )
  for (let index = 0; index < 150; index++) {
    CFB.utils.cfb_add(
      compound,
      `small-${index}`,
      new Uint8Array(65).fill(index),
    )
  }
  const original = new Uint8Array(CFB.write(compound, { type: "buffer" }))
  const originalHash = hash(original)
  const view = new DataView(original.buffer)
  expect(view.getUint32(0x2c, true)).toBeGreaterThan(109)
  expect(view.getUint32(0x48, true)).toBeGreaterThan(0)
  expect(view.getUint32(0x40, true)).toBeGreaterThan(1)
  const before = readCompoundFileAllocation(original)
  expect(before.fat.at(-1)).toBe(0xfffffffe)
  expect(before.miniFat.at(-1)).toBe(0xfffffffe)

  const normalized = writeAltiumCompoundFile(compound)
  const after = readCompoundFileAllocation(normalized)
  expect(after.fat.slice(0, after.sectorCount)).toEqual(
    before.fat.slice(0, before.sectorCount),
  )
  expect(after.miniFat.slice(0, after.miniSectorCount)).toEqual(
    before.miniFat.slice(0, before.miniSectorCount),
  )
  expect([...new Set(after.fat.slice(after.sectorCount))]).toEqual([FREESECT])
  expect([...new Set(after.miniFat.slice(after.miniSectorCount))]).toEqual([
    FREESECT,
  ])
  expect(hash(original)).toBe(originalHash)
  expect(hash(normalized)).not.toBe(originalHash)
  expect(hash(normalizeCompoundFileAllocation(normalized))).toBe(
    hash(normalized),
  )

  const streams = (bytes: Uint8Array) => {
    const parsed = CFB.read(bytes, { type: "buffer" })
    return parsed.FileIndex.flatMap((entry, index) =>
      entry.type === 2
        ? [
            {
              path: parsed.FullPaths[index],
              size: entry.size,
              hash: hash(Uint8Array.from(entry.content)),
            },
          ]
        : [],
    )
  }
  expect(streams(normalized)).toEqual(streams(original))
})

test("preserves streams at mini-sector and regular-sector size boundaries", () => {
  for (const size of [0, 63, 64, 65, 4095, 4096, 4097]) {
    const compound = CFB.utils.cfb_new()
    const content = new Uint8Array(size).fill(0x5a)
    CFB.utils.cfb_add(compound, "data", content)
    const normalized = writeAltiumCompoundFile(compound)
    const parsed = CFB.read(normalized, { type: "buffer" })
    expect(Uint8Array.from(CFB.find(parsed, "/data")!.content)).toEqual(content)
    const allocation = readCompoundFileAllocation(normalized)
    expect([...new Set(allocation.fat.slice(allocation.sectorCount))]).toEqual([
      FREESECT,
    ])
    expect([
      ...new Set(allocation.miniFat.slice(allocation.miniSectorCount)),
    ]).toEqual([FREESECT])
  }
})

test("normalizes a file with no MiniFAT", () => {
  const compound = CFB.utils.cfb_new()
  // Empty the library's marker stream so every nonempty stream uses the FAT.
  for (const entry of compound.FileIndex) {
    if (entry.type !== 2) continue
    entry.content = new Uint8Array(0)
    entry.size = 0
  }
  const content = new Uint8Array(4096).fill(0x5a)
  CFB.utils.cfb_add(compound, "large", content)
  const original = new Uint8Array(CFB.write(compound, { type: "buffer" }))
  expect(new DataView(original.buffer).getUint32(0x40, true)).toBe(0)
  const normalized = writeAltiumCompoundFile(compound)
  const allocation = readCompoundFileAllocation(normalized)
  expect(allocation.miniFat).toEqual([])
  expect([...new Set(allocation.fat.slice(allocation.sectorCount))]).toEqual([
    FREESECT,
  ])
  expect(
    Uint8Array.from(
      CFB.find(CFB.read(normalized, { type: "buffer" }), "/large")!.content,
    ),
  ).toEqual(content)
})

test("rejects an imported file with a relocated MiniFAT", () => {
  const compound = CFB.utils.cfb_new()
  const content = new Uint8Array(65).fill(0x5a)
  CFB.utils.cfb_add(compound, "data", content)
  const original = new Uint8Array(CFB.write(compound, { type: "buffer" }))
  const relocated = new Uint8Array(original.length + 512)
  relocated.set(original)
  const view = new DataView(relocated.buffer)
  const previousSector = view.getUint32(0x3c, true)
  const nextSector = original.length / 512 - 1
  const fatStart = (view.getUint32(0x4c, true) + 1) * 512
  relocated.set(
    original.subarray((previousSector + 1) * 512, (previousSector + 2) * 512),
    original.length,
  )
  view.setUint32(0x3c, nextSector, true)
  view.setUint32(fatStart + previousSector * 4, FREESECT, true)
  view.setUint32(fatStart + nextSector * 4, 0xfffffffe, true)
  expect(
    Uint8Array.from(
      CFB.find(CFB.read(relocated, { type: "buffer" }), "/data")!.content,
    ),
  ).toEqual(content)
  expect(() => normalizeCompoundFileAllocation(relocated)).toThrow(
    "Unexpected cfb writer table layout",
  )
})

test("native PCB and schematic serializers write free allocation-table padding", () => {
  const documents = [
    serializeAltiumPcbDocToBinary(binaryDocumentPcbSource),
    serializeAltiumSchDocToBinary(
      "|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0|WEIGHT=1\r\n|RECORD=31|CUSTOMX=1000|CUSTOMY=800|USECUSTOMSHEET=T",
    ),
  ]
  for (const bytes of documents) {
    const allocation = readCompoundFileAllocation(bytes)
    expect([...new Set(allocation.fat.slice(allocation.sectorCount))]).toEqual([
      FREESECT,
    ])
    expect([
      ...new Set(allocation.miniFat.slice(allocation.miniSectorCount)),
    ]).toEqual([FREESECT])
  }
})
