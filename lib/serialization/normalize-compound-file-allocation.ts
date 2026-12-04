const SECTOR_SIZE = 512

/**
 * Normalize freshly serialized SheetJS cfb output, after all stream rewrites.
 * Its writer lays out DIFAT, FAT, MiniFAT and directory sectors consecutively.
 * Fill only the unused table tails with FREESECT (four 0xff bytes per entry).
 * This is deliberately not a normalizer for arbitrary imported compound files.
 */
export function normalizeCompoundFileAllocation(bytes: Uint8Array): Uint8Array {
  if (bytes.length < SECTOR_SIZE || bytes.length % SECTOR_SIZE !== 0) {
    throw new Error("Truncated compound-file sectors")
  }
  const output = new Uint8Array(bytes)
  const view = new DataView(output.buffer)
  const uint32 = (offset: number) => view.getUint32(offset, true)
  if (
    view.getUint16(0x1a, true) !== 3 ||
    view.getUint16(0x1e, true) !== 9 ||
    view.getUint16(0x20, true) !== 6
  ) {
    throw new Error("Unsupported cfb writer sector size")
  }
  const sectorCount = output.length / SECTOR_SIZE - 1
  const fatSectorCount = uint32(0x2c)
  const miniFatSectorCount = uint32(0x40)
  const firstFatSector = uint32(0x4c)
  const fatStart = (firstFatSector + 1) * SECTOR_SIZE
  const miniFatStart = fatStart + fatSectorCount * SECTOR_SIZE
  const directoryStart = (uint32(0x30) + 1) * SECTOR_SIZE
  if (
    firstFatSector !== uint32(0x48) ||
    directoryStart !== miniFatStart + miniFatSectorCount * SECTOR_SIZE ||
    directoryStart + 128 > output.length ||
    sectorCount > fatSectorCount * (SECTOR_SIZE / 4) ||
    (miniFatSectorCount > 0 &&
      (uint32(0x3c) + 1) * SECTOR_SIZE !== miniFatStart)
  ) {
    throw new Error("Unexpected cfb writer table layout")
  }
  // The root directory entry stores the mini stream's size in bytes.
  const miniSectorCount = Math.ceil(uint32(directoryStart + 0x78) / 64)
  if (miniSectorCount > miniFatSectorCount * (SECTOR_SIZE / 4)) {
    throw new Error("Invalid cfb writer mini-stream size")
  }

  output.fill(0xff, fatStart + sectorCount * 4, miniFatStart)
  output.fill(0xff, miniFatStart + miniSectorCount * 4, directoryStart)
  return output
}
