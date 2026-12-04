import CFB from "cfb"
import { AltiumBinaryWriter } from "../binary/altium-binary-io"
import { AltiumSerializationError } from "../errors/altium-error"

const UINT32_BYTE_LENGTH = 4
const HEADER_SECTOR_COUNT = 1
const FREE_SECTOR_PADDING_BYTE = 0xff
const SECTOR_SHIFT_OFFSET = 0x1e
const MINI_SECTOR_SHIFT_OFFSET = 0x20
const FAT_SECTOR_COUNT_OFFSET = 0x2c
const FIRST_DIRECTORY_SECTOR_OFFSET = 0x30
const FIRST_MINI_FAT_SECTOR_OFFSET = 0x3c
const MINI_FAT_SECTOR_COUNT_OFFSET = 0x40
const FIRST_DIFAT_SECTOR_OFFSET = 0x44
const DIFAT_SECTOR_COUNT_OFFSET = 0x48
const FIRST_DIFAT_ENTRY_OFFSET = 0x4c
const HEADER_DIFAT_ENTRY_COUNT = 109
const DIRECTORY_ENTRY_STREAM_SIZE_OFFSET = 0x78
const END_OF_CHAIN = 0xfffffffe

export type AltiumCompoundFile = ReturnType<typeof CFB.utils.cfb_new>

type AddAltiumCompoundStreamOptions = {
  compoundFile: AltiumCompoundFile
  content: Uint8Array
  path: string
}

type AddAltiumBinarySectionOptions = {
  compoundFile: AltiumCompoundFile
  content: Uint8Array
  name: string
  recordCount: number
}

export function createAltiumCompoundFile(): AltiumCompoundFile {
  return CFB.utils.cfb_new({ root: "Root Entry" })
}

export function addAltiumCompoundStream({
  compoundFile,
  content,
  path,
}: AddAltiumCompoundStreamOptions): void {
  CFB.utils.cfb_add(compoundFile, path, content)
}

export function concatAltiumBinaryBytes(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(
    parts.reduce((totalByteLength, part) => {
      return totalByteLength + part.byteLength
    }, 0),
  )
  let byteOffset = 0
  for (const part of parts) {
    output.set(part, byteOffset)
    byteOffset += part.byteLength
  }
  return output
}

export function uint32AltiumBytes(integer: number): Uint8Array {
  return new AltiumBinaryWriter(UINT32_BYTE_LENGTH, UINT32_BYTE_LENGTH)
    .uint32(integer)
    .toUint8Array()
}

export function addAltiumBinarySection({
  compoundFile,
  content,
  name,
  recordCount,
}: AddAltiumBinarySectionOptions): void {
  addAltiumCompoundStream({
    compoundFile,
    content: uint32AltiumBytes(recordCount),
    path: `/${name}/Header`,
  })
  addAltiumCompoundStream({
    compoundFile,
    content,
    path: `/${name}/Data`,
  })
}

export function writeAltiumCompoundFile(
  compoundFile: AltiumCompoundFile,
): Uint8Array {
  const output = new Uint8Array(
    CFB.write(compoundFile, { type: "buffer", fileType: "cfb" }),
  )
  const view = new DataView(output.buffer)
  const uint32 = (offset: number) => view.getUint32(offset, true)
  const sectorSize = 2 ** view.getUint16(SECTOR_SHIFT_OFFSET, true)
  const miniSectorSize = 2 ** view.getUint16(MINI_SECTOR_SHIFT_OFFSET, true)

  const sectorCount = output.length / sectorSize - HEADER_SECTOR_COUNT
  const sectorOffset = (sector: number) => {
    if (sector >= sectorCount) {
      throw new AltiumSerializationError(
        "CFB output references a missing sector",
      )
    }
    return (sector + HEADER_SECTOR_COUNT) * sectorSize
  }
  const fatSectorCount = uint32(FAT_SECTOR_COUNT_OFFSET)
  const firstFatSector = uint32(FIRST_DIFAT_ENTRY_OFFSET)
  const fatStart = sectorOffset(firstFatSector)
  let fatSectorIndex = 0
  const checkFatSectors = (offset: number, count: number) => {
    for (
      let index = 0;
      index < count && fatSectorIndex < fatSectorCount;
      index++
    ) {
      const sector = uint32(offset + index * UINT32_BYTE_LENGTH)
      if (sector !== firstFatSector + fatSectorIndex) {
        throw new AltiumSerializationError(
          "Cannot pad non-contiguous FAT sectors",
        )
      }
      sectorOffset(sector)
      fatSectorIndex++
    }
  }
  // Verify cfb's contiguous table layout before either padding write. FAT
  // references beyond the header's DIFAT entries live in linked DIFAT sectors.
  checkFatSectors(FIRST_DIFAT_ENTRY_OFFSET, HEADER_DIFAT_ENTRY_COUNT)
  let difatSector = uint32(FIRST_DIFAT_SECTOR_OFFSET)
  const difatSectorCount = uint32(DIFAT_SECTOR_COUNT_OFFSET)
  for (
    let index = 0;
    index < difatSectorCount && fatSectorIndex < fatSectorCount;
    index++
  ) {
    const offset = sectorOffset(difatSector)
    checkFatSectors(
      offset,
      (sectorSize - UINT32_BYTE_LENGTH) / UINT32_BYTE_LENGTH,
    )
    difatSector = uint32(offset + sectorSize - UINT32_BYTE_LENGTH)
  }
  if (
    fatSectorIndex !== fatSectorCount ||
    sectorCount > (fatSectorCount * sectorSize) / UINT32_BYTE_LENGTH
  ) {
    throw new AltiumSerializationError(
      "CFB output is missing FAT sector references",
    )
  }
  const miniFatSectors = uint32(MINI_FAT_SECTOR_COUNT_OFFSET)
  const firstMiniFatSector = uint32(FIRST_MINI_FAT_SECTOR_OFFSET)
  for (let index = 0; index < miniFatSectors; index++) {
    const sector = firstMiniFatSector + index
    sectorOffset(sector)
    const next = uint32(fatStart + sector * UINT32_BYTE_LENGTH)
    const expectedNext =
      index + 1 === miniFatSectors ? END_OF_CHAIN : sector + 1
    if (next !== expectedNext) {
      throw new AltiumSerializationError(
        "Cannot pad non-contiguous MiniFAT sectors",
      )
    }
  }

  output.fill(
    FREE_SECTOR_PADDING_BYTE,
    fatStart + sectorCount * UINT32_BYTE_LENGTH,
    fatStart + fatSectorCount * sectorSize,
  )

  if (miniFatSectors > 0) {
    const miniFatStart = sectorOffset(firstMiniFatSector)
    const directoryStart = sectorOffset(uint32(FIRST_DIRECTORY_SECTOR_OFFSET))
    const miniSectorCount = Math.ceil(
      uint32(directoryStart + DIRECTORY_ENTRY_STREAM_SIZE_OFFSET) /
        miniSectorSize,
    )
    output.fill(
      FREE_SECTOR_PADDING_BYTE,
      miniFatStart + miniSectorCount * UINT32_BYTE_LENGTH,
      miniFatStart + miniFatSectors * sectorSize,
    )
  }
  return output
}
