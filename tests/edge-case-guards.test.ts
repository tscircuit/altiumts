import { describe, expect, test } from "bun:test"
import {
  AltiumBinaryReader,
  AltiumBinaryWriter,
  AltiumMeasurement,
  AltiumSerializationError,
  encodeAltiumText,
  parseAltiumAscii,
  parseAltiumAsciiStream,
  parseAltiumPcbDoc,
} from "../lib"
import {
  parseAltiumFiniteNumber,
  parseAltiumIndex,
  toAltiumUtf16LeBytes,
} from "../lib/serialization/altium-binary-record-encoding"

describe("binary record encoding edge cases", () => {
  test("toAltiumUtf16LeBytes handles odd byteLength without out-of-bounds DataView write", () => {
    const bytes = toAltiumUtf16LeBytes("ABC", 5)
    expect(bytes).toEqual(Uint8Array.from([0x41, 0x00, 0x42, 0x00, 0x00]))
  })

  test("parseAltiumIndex and parseAltiumFiniteNumber reject empty or whitespace strings", () => {
    expect(() => parseAltiumIndex("")).toThrow(AltiumSerializationError)
    expect(() => parseAltiumIndex("   ")).toThrow(AltiumSerializationError)
    expect(() => parseAltiumFiniteNumber("")).toThrow(AltiumSerializationError)
    expect(() => parseAltiumFiniteNumber("   ")).toThrow(
      AltiumSerializationError,
    )
  })
})

describe("Windows-1252 binary and text encoding", () => {
  test("AltiumBinaryWriter.pascalString round-trips Windows-1252 0x80..0x9F glyphs", () => {
    const text = "5€ – Altium™"
    const bytes = new AltiumBinaryWriter()
      .pascalString(text, "windows-1252")
      .toUint8Array()
    expect(new AltiumBinaryReader(bytes).pascalString("windows-1252")).toBe(
      text,
    )
  })

  test("encodeAltiumText rejects C1 control characters whose Windows-1252 slots hold glyphs", () => {
    expect(() => encodeAltiumText("\u0080", "windows-1252")).toThrow(RangeError)
    expect(() => encodeAltiumText("\u0099", "windows-1252")).toThrow(RangeError)
  })
})

describe("parseAltiumAsciiStream maxLineLength with chunk-ending CR", () => {
  test("accepts a line at exact maxLineLength when CRLF is split across chunks", async () => {
    const lineContent = "|RECORD=Board"
    const expected = parseAltiumAscii(`${lineContent}\r\n`, {
      maxLineLength: lineContent.length,
    })

    const chunks = async function* () {
      yield `${lineContent}\r`
      yield "\n"
    }
    const streamed = []
    for await (const line of parseAltiumAsciiStream(chunks(), {
      maxLineLength: lineContent.length,
    })) {
      streamed.push(line)
    }

    expect(streamed.map((line) => line.getString())).toEqual(
      expected.map((line) => line.getString()),
    )
    expect(streamed.map((line) => line.terminator)).toEqual(["\r\n"])
  })
})

describe("PCB contour parsing guards", () => {
  test("single-vertex contour is not reported as explicitly closed", () => {
    const doc = parseAltiumPcbDoc("|RECORD=Board|VX0=10mil|VY0=20mil")
    expect(doc.boardGeometry.outline.points).toHaveLength(1)
    expect(doc.boardGeometry.outline.isExplicitlyClosed).toBeFalse()
  })

  test("empty numeric contour fields are not coerced to 0", () => {
    const doc = parseAltiumPcbDoc(
      "|RECORD=Board|VX0=0mil|VY0=0mil|KIND0=1|CX0=0mil|CY0=0mil|R0=10mil|SA0=|EA0=|VX1=10mil|VY1=0mil|KIND1=",
    )
    const [arcVertex, lineVertex] = doc.boardGeometry.outline.vertices
    expect(arcVertex?.kind).toBe("unknown")
    expect(arcVertex?.arc).toBeUndefined()
    expect(lineVertex?.kind).toBe("line")
    expect(lineVertex?.rawKind).toBeUndefined()
  })
})

describe("AltiumMeasurement prototype-safe unit lookup", () => {
  test("does not resolve Object.prototype properties as unit multipliers", () => {
    const measurement = AltiumMeasurement.parse("10constructor")
    expect(measurement).toBeDefined()
    expect(measurement?.toMils()).toBe(10)
  })
})
