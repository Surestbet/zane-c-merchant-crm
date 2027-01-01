import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Server authentication is not configured." }, 500);

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in as an administrator." }, 401);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Your session is invalid. Please sign in again." }, 401);

    const { data: caller, error: callerError } = await admin.from("profiles")
      .select("role,active,deleted_at").eq("id", authData.user.id).maybeSingle();
    if (callerError) throw callerError;
    if (!caller || caller.role !== "admin" || caller.active !== true || caller.deleted_at) {
      return json({ error: "Only an active administrator can delete users." }, 403);
    }

    const body = await req.json();
    const targetId = String(body.user_id ?? "").trim();
    if (!targetId) return json({ error: "Select a user to delete." }, 400);
    if (targetId === authData.user.id) return json({ error: "You cannot delete your own administrator account." }, 400);

    const { data: target, error: targetError } = await admin.from("profiles")
      .select("id,full_name,email,role,active,deleted_at").eq("id", targetId).maybeSingle();
    if (targetError) throw targetError;
    if (!target || target.deleted_at) return json({ error: "This user is no longer available." }, 404);

    if (target.role === "admin" && target.active !== false) {
      const { count, error: countError } = await admin.from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin").eq("active", true).is("deleted_at", null);
      if (countError) throw countError;
      if ((count ?? 0) <= 1) return json({ error: "You cannot delete the last active administrator. Add another administrator first." }, 400);
    }

    // Retain the profile row as a historical attribution record for existing CRM records.
    const deletedAt = new Date().toISOString();
    const { data: assignments, error: assignmentReadError } = await admin.from("store_assignments")
      .select("id,active").eq("representative_id", targetId);
    if (assignmentReadError) throw assignmentReadError;

    const { error: profileUpdateError } = await admin.from("profiles")
      .update({ active: false, deleted_at: deletedAt }).eq("id", targetId);
    if (profileUpdateError) throw profileUpdateError;

    const { error: assignmentUpdateError } = await admin.from("store_assignments")
      .update({ active: false }).eq("representative_id", targetId);
    if (assignmentUpdateError) {
      await admin.from("profiles").update({ active: target.active, deleted_at: null }).eq("id", targetId);
      throw assignmentUpdateError;
    }

    // Keep the Auth user row because historical CRM tables reference it.
    // A long ban prevents future sign-in while preserving all foreign-key history.
    const { error: banError } = await admin.auth.admin.updateUserById(targetId, {
      ban_duration: "876000h",
    });
    if (banError) {
      await admin.from("profiles").update({ active: target.active, deleted_at: null }).eq("id", targetId);
      for (const assignment of assignments ?? []) {
        await admin.from("store_assignments").update({ active: assignment.active }).eq("id", assignment.id);
      }
      throw banError;
    }

    return json({
      success: true,
      message: `${target.full_name || target.email || "User"} has been removed from CRM access. Their sign-in is blocked, and existing business records and historical attribution have been preserved.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("admin-delete-user:", message);
    return json({ error: message || "The user could not be deleted. Please try again." }, 500);
  }
});