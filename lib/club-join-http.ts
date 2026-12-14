// Shared HTTP error mapping for the club join routes.
import { NextResponse } from "next/server";

export function joinFail(r: { error: string; message: string; status: number }) {
  return NextResponse.json({ error: { code: r.error, message: r.message } }, { status: r.status });
}
