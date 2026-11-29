import type { AltiumPadRecord } from "../records/altium-pad-record"
import { normalizeLayerName } from "./normalizeLayerName"

export function getRequestedPadLayerOrdinal({
  record,
  requestedLayers,
}: {
  record: AltiumPadRecord
  requestedLayers: readonly string[] | undefined
}): number {
  const requestedLayer =
    requestedLayers?.length === 1
      ? normalizeLayerName(requestedLayers[0])
      : normalizeLayerName(record.layer)
  if (
    requestedLayer === "BOTTOM" ||
    requestedLayer === "BOTTOMLAYER" ||
    requestedLayer === "BOTTOMSOLDER" ||
    requestedLayer === "BOTTOMPASTE" ||
    requestedLayer === "BOTTOMPADMASTER"
  ) {
    return 31
  }
  if (
    requestedLayer === "TOP" ||
    requestedLayer === "TOPLAYER" ||
    requestedLayer === "TOPSOLDER" ||
    requestedLayer === "TOPPASTE" ||
    requestedLayer === "TOPPADMASTER"
  ) {
    return 0
  }

  const innerLayerMatch = /^(?:MIDLAYER|MID|INTERNALPLANE|PLANE)(\d+)$/u.exec(
    requestedLayer,
  )
  if (!innerLayerMatch?.[1]) return 0
  return Math.min(Math.max(Number(innerLayerMatch[1]), 1), 30)
}
