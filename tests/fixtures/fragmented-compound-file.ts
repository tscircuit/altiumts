import CFB from "cfb"
import {
  FREESECT,
  readCompoundFileAllocation,
} from "./compound-file-allocation"

export function createFragmentedCompoundFile({
  table,
  extendedDifat = false,
}: {
  table: "FAT" | "MiniFAT"
  extendedDifat?: boolean
}) {
  const compound = CFB.utils.cfb_new()
  const payload = CFB.utils.cfb_add(
    compound,
    "payload",
    new Uint8Array(
      table === "MiniFAT" ? 8192 : extendedDifat ? 8 * 1024 * 1024 : 96 * 1024,
    ).fill(0x5a),
  )
  if (table === "MiniFAT") {
    for (let index = 0; index < 150; index++) {
      CFB.utils.cfb_add(
        compound,
        `small-${index}`,
        new Uint8Array(65).fill(index),
      )
    }
  }
  const original = new Uint8Array(CFB.write(compound, { type: "buffer" }))
  const allocation = readCompoundFileAllocation(original)
  const originalView = new DataView(original.buffer)
  const sectorSize = 2 ** originalView.getUint16(0x1e, true)
  const entriesPerSector = sectorSize / 4
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize
  const tableSectors =
    table === "FAT" ? allocation.fatSectors : allocation.miniFatSectors
  const tableSector = tableSectors.at(-1)
  if (tableSectors.length < 2 || tableSector === undefined) {
    throw new Error(
      "Fragmentation fixture needs a multi-sector allocation table",
    )
  }
  const payloadSector = payload.start + Math.ceil(payload.size / sectorSize) - 1
  const appendedSector = allocation.sectorCount
  if (appendedSector >= allocation.fat.length) {
    throw new Error("Fragmentation fixture needs a spare FAT entry")
  }

  // Move the final table sector to the end, and move a live payload sector
  // into its former position. A contiguous padding fill would damage payload.
  const bytes = new Uint8Array(original.length + sectorSize)
  bytes.set(original)
  bytes.set(
    original.subarray(sectorOffset(tableSector), sectorOffset(tableSector + 1)),
    sectorOffset(appendedSector),
  )
  bytes.set(
    original.subarray(
      sectorOffset(payloadSector),
      sectorOffset(payloadSector + 1),
    ),
    sectorOffset(tableSector),
  )
  const fat = allocation.fat.map((next) =>
    next === tableSector
      ? appendedSector
      : next === payloadSector
        ? tableSector
        : next,
  )
  fat[appendedSector] = allocation.fat[tableSector] ?? FREESECT
  fat[tableSector] = allocation.fat[payloadSector] ?? FREESECT
  fat[payloadSector] = FREESECT
  const view = new DataView(bytes.buffer)
  if (table === "FAT") {
    let index = allocation.fatSectors.length - 1
    if (index < 109) {
      view.setUint32(0x4c + index * 4, appendedSector, true)
    } else {
      index -= 109
      let difatSector = view.getUint32(0x44, true)
      while (index >= entriesPerSector - 1) {
        index -= entriesPerSector - 1
        difatSector = view.getUint32(
          sectorOffset(difatSector) + sectorSize - 4,
          true,
        )
      }
      view.setUint32(
        sectorOffset(difatSector) + index * 4,
        appendedSector,
        true,
      )
    }
    allocation.fatSectors[allocation.fatSectors.length - 1] = appendedSector
  }
  for (const [index, entry] of fat.entries()) {
    const sector = allocation.fatSectors[Math.floor(index / entriesPerSector)]
    if (sector === undefined) throw new Error("Fixture FAT sector is missing")
    view.setUint32(
      sectorOffset(sector) + (index % entriesPerSector) * 4,
      entry,
      true,
    )
  }
  return { compound, original, bytes, tableSector, sectorSize }
}
