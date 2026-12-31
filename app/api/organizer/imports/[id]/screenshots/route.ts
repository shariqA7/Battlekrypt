// POST /api/organizer/imports/:id/screenshots   multipart form, one file in the field "image".
//      Reads ONE screenshot (one scan). The browser sends each screenshot on its own request, already shrunk to
//      about 1,600 px, so a request stays well under the host's body limit.
//      Success: { rowsRead, ...review table }. Errors carry a code; "no_scans" means the allowance is used up
//      (the screen then offers an upgrade or a pack), "model_failed" means nothing was counted.
import { NextResponse } from "next/server";
import { requireOrganizer } from "@/lib/auth-helpers";
import { importErrorResponse } from "@/lib/import-errors";
import { rateLimit, tooManyChecks } from "@/lib/rate-limit";
import { MAX_IMAGE_BYTES } from "@/lib/result-import-model";
import { readScreenshot } from "@/lib/services/result-import";

type Ctx = { params: Promise<{ id: string }> };

// A little room for the multipart envelope around the file.
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 100_000;

export const maxDuration = 60;

export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireOrganizer();
  if ("response" in auth) return auth.response;

  // 40 screenshots a minute per organizer: far more than a person uploads, far less than a script would.
  const limit = await rateLimit(`import-read:${auth.organizerProfile.id}`, 40, 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: { code: "rate_limit", message: tooManyChecks(limit.retryAfterSec)[0].message } }, { status: 429 });
  }

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return importErrorResponse({ error: "too_large" });

  const form = await request.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File)) return importErrorResponse({ error: "invalid", message: "Send one screenshot in the field \"image\"." });
  if (file.size > MAX_IMAGE_BYTES) return importErrorResponse({ error: "too_large" });

  const result = await readScreenshot((await params).id, auth.organizerProfile.id, new Uint8Array(await file.arrayBuffer()));
  if (result.error) return importErrorResponse(result);
  return NextResponse.json({ rowsRead: result.rowsRead, ...result.view });
}
