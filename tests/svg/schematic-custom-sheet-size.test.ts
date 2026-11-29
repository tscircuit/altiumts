import { expect, test } from "bun:test"
import {
  AltiumSchSheetRecord,
  parseAltiumAscii,
  serializeAltiumSheetToSvg,
} from "../../lib"
import { getSchematicSheetSize } from "../../lib/svg-serialization/get-schematic-sheet-size"

test("resolves fractional CUSTOMX_FRAC/CUSTOMY_FRAC and boolean USECUSTOMSHEET variants", () => {
  const lines = parseAltiumAscii(
    [
      "|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0",
      "|RECORD=31|SHEETSTYLE=0|USECUSTOMSHEET=TRUE|CUSTOMX=1169|CUSTOMX_FRAC=29134|CUSTOMY=826|CUSTOMY_FRAC=77165",
    ].join("\n"),
  )
  const sheet = lines.find(
    (line): line is AltiumSchSheetRecord =>
      line instanceof AltiumSchSheetRecord,
  )

  expect(getSchematicSheetSize(sheet)).toEqual([1169.29134, 826.77165])

  const svg = serializeAltiumSheetToSvg(lines, { margin: 0 })
  expect(svg).toContain('viewBox="0 0 1169.2913 826.7717"')
})

test("falls back to default custom sheet dimensions when CUSTOMX or CUSTOMY is non-numeric", () => {
  const lines = parseAltiumAscii(
    [
      "|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0",
      "|RECORD=31|USECUSTOMSHEET=t|CUSTOMX=invalid|CUSTOMY=invalid",
    ].join("\n"),
  )
  const sheet = lines.find(
    (line): line is AltiumSchSheetRecord =>
      line instanceof AltiumSchSheetRecord,
  )

  expect(getSchematicSheetSize(sheet)).toEqual([1000, 800])
})
