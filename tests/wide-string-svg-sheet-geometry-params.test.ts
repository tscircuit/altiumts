import { describe, expect, test } from "bun:test"
import { decodeAltiumWideString } from "../lib/decode-altium-wide-string"
import { getCcwSweepDegrees } from "../lib/geometry/altium-geometry"
import { addNamedParameterSection } from "../lib/project-parameters"
import { getSchematicSheetSize } from "../lib/svg-serialization/get-schematic-sheet-size"
import {
  boundsFromPoints,
  createSvgViewport,
  getSvgHairlineWidth,
  pointsToClosedPath,
} from "../lib/svg-serialization/svg-utils"

describe("decodeAltiumWideString", () => {
  test("decodes long wide strings without overflowing the call stack", () => {
    const length = 150_000
    const encoded = Array.from({ length }, () => "65").join(",")
    const decoded = decodeAltiumWideString(encoded)
    expect(decoded.length).toBe(length)
    expect(decoded.startsWith("AAAA")).toBe(true)
    expect(decoded.endsWith("AAAA")).toBe(true)
  })
})

describe("svg-utils", () => {
  test("boundsFromPoints handles large point arrays and skips non-finite points", () => {
    const largePoints = Array.from({ length: 150_000 }, (_, i) => ({
      x: i,
      y: i === 0 ? 0 : -i,
    }))
    expect(boundsFromPoints(largePoints)).toEqual({
      minX: 0,
      maxX: 149_999,
      minY: -149_999,
      maxY: 0,
    })

    expect(
      boundsFromPoints([
        { x: Number.NaN, y: 10 },
        { x: 2, y: 3 },
        { x: Number.POSITIVE_INFINITY, y: 4 },
        { x: 5, y: 7 },
      ]),
    ).toEqual({
      minX: 2,
      minY: 3,
      maxX: 5,
      maxY: 7,
    })

    expect(boundsFromPoints([{ x: Number.NaN, y: Number.NaN }])).toBeUndefined()
  })

  test("pointsToClosedPath returns empty string for empty points", () => {
    const viewport = createSvgViewport({ minX: 0, minY: 0, maxX: 10, maxY: 10 })
    expect(pointsToClosedPath([], viewport)).toBe("")
  })

  test("getSvgHairlineWidth returns 0 when output dimensions are non-positive or non-finite", () => {
    const viewport = createSvgViewport(
      { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      { width: 0, height: 0 },
    )
    expect(getSvgHairlineWidth(viewport)).toBe(0)
  })
})

describe("getSchematicSheetSize", () => {
  test("handles non-numeric custom dimensions, empty SHEETSTYLE, and non-numeric WORKSPACEORIENTATION", () => {
    const makeRecord = (fields: Record<string, string>) =>
      ({
        getCaseInsensitive: (key: string) => fields[key.toUpperCase()],
      }) as unknown as Parameters<typeof getSchematicSheetSize>[0]

    expect(
      getSchematicSheetSize(
        makeRecord({
          USECUSTOMSHEET: "T",
          CUSTOMX: "invalid",
          CUSTOMY: "",
        }),
      ),
    ).toEqual([1000, 800])

    expect(() => getSchematicSheetSize(makeRecord({ SHEETSTYLE: "" }))).toThrow(
      RangeError,
    )

    expect(
      getSchematicSheetSize(
        makeRecord({
          SHEETSTYLE: "0",
          WORKSPACEORIENTATION: "invalid",
        }),
      ),
    ).toEqual([1150, 760])
  })
})

describe("getCcwSweepDegrees", () => {
  test("returns NaN instead of 360 for non-finite angles", () => {
    expect(Number.isNaN(getCcwSweepDegrees(Number.NaN, 90))).toBe(true)
    expect(Number.isNaN(getCcwSweepDegrees(0, Number.POSITIVE_INFINITY))).toBe(
      true,
    )
    expect(getCcwSweepDegrees(90, 90)).toBe(360)
  })
})

describe("addNamedParameterSection", () => {
  test("trims whitespace around parameter names consistently with [Parameters]", () => {
    const parameters = new Map<string, string>()
    addNamedParameterSection(parameters, {
      entries: [
        { key: "Name", value: "  BoardRev  " },
        { key: "Value", value: "B" },
      ],
    } as unknown as Parameters<typeof addNamedParameterSection>[1])
    expect(parameters.get("boardrev")).toBe("B")
  })
})
