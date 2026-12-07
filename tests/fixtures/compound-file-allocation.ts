import { parseAltiumCompoundFile } from "../../lib"

export const FREESECT = 0xffffffff

export function readCompoundFileAllocation(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sectorSize = 2 ** view.getUint16(0x1e, true)
  const entriesPerSector = sectorSize / 4
  const sectorCount = bytes.length / sectorSize - 1
  const readSector = (id: number) => {
    if (!Number.isInteger(id) || id < 0 || id >= sectorCount) {
      throw new Error(`Allocation table references missing sector ${id}`)
    }
    return Array.from({ length: entriesPerSector }, (_, index) =>
      view.getUint32((id + 1) * sectorSize + index * 4, true),
    )
  }
  const fatSectorCount = view.getUint32(0x2c, true)
  const fatSectors = Array.from({ length: 109 }, (_, index) =>
    view.getUint32(0x4c + index * 4, true),
  ).filter((id) => id < sectorCount)
  let difat = view.getUint32(0x44, true)
  for (let index = 0; index < view.getUint32(0x48, true); index++) {
    const entries = readSector(difat)
    difat = entries.pop() ?? FREESECT
    fatSectors.push(...entries.filter((id) => id < sectorCount))
  }
  if (fatSectors.length !== fatSectorCount) {
    throw new Error("Missing FAT sectors")
  }
  const fat = fatSectors.flatMap(readSector)
  const miniFat: number[] = []
  const miniFatSectors: number[] = []
  let miniFatSector = view.getUint32(0x3c, true)
  for (let index = 0; index < view.getUint32(0x40, true); index++) {
    miniFatSectors.push(miniFatSector)
    miniFat.push(...readSector(miniFatSector))
    miniFatSector = fat[miniFatSector] ?? FREESECT
  }
  const root = parseAltiumCompoundFile(bytes).root
  const miniSectorCount = Math.ceil(
    root.metadata.size / 2 ** view.getUint16(0x20, true),
  )
  return {
    sectorCount,
    miniSectorCount,
    fat,
    miniFat,
    fatSectors,
    miniFatSectors,
  }
}
