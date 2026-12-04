import CFB from "cfb"
import { AltiumBinaryWriter } from "../binary/altium-binary-io"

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
  return new AltiumBinaryWriter(4, 4).uint32(integer).toUint8Array()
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
  const sectorSize = 2 ** view.getUint16(0x1e, true)
  const miniSectorSize = 2 ** view.getUint16(0x20, true)

  // cfb writes each allocation table as a contiguous range of sectors.
  const sectorCount = output.length / sectorSize - 1
  const fatStart = (uint32(0x4c) + 1) * sectorSize
  output.fill(
    0xff,
    fatStart + sectorCount * 4,
    fatStart + uint32(0x2c) * sectorSize,
  )

  const miniFatSectors = uint32(0x40)
  if (miniFatSectors > 0) {
    const miniFatStart = (uint32(0x3c) + 1) * sectorSize
    const directoryStart = (uint32(0x30) + 1) * sectorSize
    const miniSectorCount = Math.ceil(
      uint32(directoryStart + 0x78) / miniSectorSize,
    )
    output.fill(
      0xff,
      miniFatStart + miniSectorCount * 4,
      miniFatStart + miniFatSectors * sectorSize,
    )
  }
  return output
}
