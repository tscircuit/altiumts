import { expect, test } from "bun:test"
import {
  AltiumPadRecord,
  getAltiumPcbPadGeometry,
  parseAltiumPcbDoc,
  serializeAltiumPcbLayerToSvg,
} from "../lib"

test("resolves Bottom Layer and Plane aliases to their pad-stack ordinals", () => {
  const document = parseAltiumPcbDoc(
    [
      "|RECORD=Board|VX0=0mil|VY0=0mil|VX1=200mil|VY1=0mil|VX2=200mil|VY2=200mil|VX3=0mil|VY3=200mil",
      "|RECORD=Pad|NAME=1|LAYER=Bottom Layer|X=100mil|Y=100mil|XSIZE=80mil|YSIZE=40mil|SHAPE=RECTANGLE|LAYER31ALTSHAPE=ROUNDRECT|LAYER31CORNERRADIUS=50|PADXOFFSET31=12mil",
      "|RECORD=Pad|NAME=2|LAYER=Multi-Layer|PADMODE=1|X=50mil|Y=50mil|XSIZE=20mil|YSIZE=20mil|SHAPE=ROUND|MIDXSIZE=30mil|MIDYSIZE=30mil|MIDSHAPE=OCTAGONAL|BOTTOMXSIZE=60mil|BOTTOMYSIZE=40mil|BOTTOMSHAPE=RECTANGLE",
    ].join("\n"),
  )

  const [bottomSmdPad, multiLayerPad] = document.getRecordsByKind("Pad")
  if (
    !(bottomSmdPad instanceof AltiumPadRecord) ||
    !(multiLayerPad instanceof AltiumPadRecord)
  ) {
    throw new Error("Expected two parsed pad records")
  }

  expect(getAltiumPcbPadGeometry({ record: bottomSmdPad })).toMatchObject({
    cornerRadiusMils: 10,
    holeOffsetXMils: 12,
    layerOrdinal: 31,
    shape: "ROUNDRECT",
  })

  expect(
    getAltiumPcbPadGeometry({
      record: multiLayerPad,
      requestedLayers: ["Bottom Layer"],
    }),
  ).toMatchObject({
    heightMils: 40,
    layerOrdinal: 31,
    shape: "RECTANGLE",
    widthMils: 60,
  })

  expect(
    getAltiumPcbPadGeometry({
      record: multiLayerPad,
      requestedLayers: ["Bottom Paste"],
    }).layerOrdinal,
  ).toBe(31)

  expect(
    getAltiumPcbPadGeometry({
      record: multiLayerPad,
      requestedLayers: ["Plane 1"],
    }),
  ).toMatchObject({
    heightMils: 30,
    layerOrdinal: 1,
    shape: "OCTAGONAL",
    widthMils: 30,
  })

  const bottomSvg = serializeAltiumPcbLayerToSvg(document, "Bottom Layer")
  expect(bottomSvg).toContain('data-pad-name="1" data-pad-shape="ROUNDRECT"')
  expect(bottomSvg).toContain('data-pad-name="2" data-pad-shape="RECTANGLE"')
  expect(bottomSvg).toContain('data-pad-stack-layer="31"')
})
