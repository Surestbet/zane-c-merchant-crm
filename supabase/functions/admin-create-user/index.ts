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

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Your session is invalid. Please sign in again." }, 401);

    const { data: caller, error: callerError } = await admin
      .from("profiles").select("role,active").eq("id", authData.user.id).maybeSingle();
    if (callerError) throw callerError;
    if (!caller || caller.role !== "admin" || caller.active !== true) {
      return json({ error: "Only an active administrator can create users." }, 403);
    }

    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const phone = String(body.phone ?? "").trim();
    const address = String(body.address ?? "").trim();
    const position = String(body.position ?? "").trim();
    const role = body.role === "admin" ? "admin" : body.role === "limited_admin" ? "limited_admin" : "representative";

    if (!fullName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Enter the user's full name and a valid email address." }, 400);
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: "https://surestbet.github.io/zane-c-merchant-crm/",
      data: { full_name: fullName, phone },
    });
    if (inviteError) {
      const duplicate = /already|registered|exists/i.test(inviteError.message);
      return json({ error: duplicate ? "This email already has a login account. Refresh the user list and edit the existing profile." : inviteError.message }, duplicate ? 409 : 400);
    }
    if (!invited.user) return json({ error: "The invitation could not be created." }, 500);

    const { error: profileError } = await admin.from("profiles").update({
      full_name: fullName, email, phone: phone || null, address: address || null,
      position: position || null, role, active: true,
    }).eq("id", invited.user.id);
    if (profileError) {
      await admin.auth.admin.deleteUser(invited.user.id);
      throw profileError;
    }

    return json({
      success: true,
      user: { id: invited.user.id, email, full_name: fullName, role },
      message: "Invitation sent. The user must open the email and set their password before signing in.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("admin-create-user:", message);
    return json({ error: "The new user could not be created. Please try again or check the function logs." }, 500);
  }
});