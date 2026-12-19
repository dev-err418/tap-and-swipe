import { NextResponse } from "next/server";

// Old tabs and cached pages must not create contacts or start a workflow.
export async function POST() {
  return NextResponse.json({ error: "The newsletter has ended." }, { status: 410 });
}
