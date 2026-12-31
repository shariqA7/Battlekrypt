// Turns a scan-pack service failure ({ error, message? }) into a JSON response with the right status.
import { NextResponse } from "next/server";
import { SCAN_PACK_ERRORS, type ScanPackErrorCode } from "@/lib/services/scan-packs";

export function scanPackError(result: { error: ScanPackErrorCode; message?: string }) {
  const def = SCAN_PACK_ERRORS[result.error];
  return NextResponse.json({ error: { code: result.error, message: result.message ?? def.message } }, { status: def.status });
}
