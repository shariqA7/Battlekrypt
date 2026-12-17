import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { orgNameTakenMessage } from "@/lib/services/similar-names";
import { isOrgNameAvailable } from "@/lib/services/org-applications";

// GET /api/organizations/name-available?name=Falcon — used by the
// registration form to warn before submitting. Public: the person may not
// have an account yet.
export async function GET(request: Request) {
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (name.length < 2) return NextResponse.json({ available: false });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const available = await isOrgNameAvailable(name, user?.id);
  return NextResponse.json(available ? { available } : { available, message: await orgNameTakenMessage(name, user?.id) });
}
