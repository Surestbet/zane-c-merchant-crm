import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-business-alert-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("Supabase server credentials are missing.");
    const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    const cronSecret = req.headers.get("x-business-alert-cron-secret");
    if (cronSecret) {
      const { data: valid, error } = await admin.rpc("is_valid_business_alert_cron_secret", { candidate_secret: cronSecret });
      if (error) throw error;
      if (valid !== true) return json({ error: "Invalid scheduler credential" }, 401);
    } else {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "");
      if (!token) return json({ error: "Authentication required" }, 401);
      const { data: authData, error: authError } = await admin.auth.getUser(token);
      if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
      const { data: caller, error: callerError } = await admin.from("profiles").select("role, active").eq("id", authData.user.id).maybeSingle();
      if (callerError) throw callerError;
      if (!caller || caller.role !== "admin" || caller.active !== true) return json({ error: "Administrator access required" }, 403);
    }

    const smtpUser = Deno.env.get("SMTP_USER");
    const smtpPass = Deno.env.get("SMTP_PASS");
    const smtpHost = Deno.env.get("SMTP_HOST") ?? "smtp.gmail.com";
    const smtpPort = Number(Deno.env.get("SMTP_PORT") ?? "465");
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidPublicKey = "BNN-hcbHYkWys0efmvhHvLHHSviuxIn8RWl7XjFO9BbmQxF6eHl1eprZz5rhvMjGkSRQMa1kLDeK7w2irt-tzHs";
    if (!smtpUser || !smtpPass || !vapidPrivateKey) throw new Error("Notification delivery secrets are incomplete.");

    const mailer = nodemailer.createTransport({ host: smtpHost, port: smtpPort, secure: smtpPort === 465, auth: { user: smtpUser, pass: smtpPass } });
    webpush.setVapidDetails("mailto:" + smtpUser, vapidPublicKey, vapidPrivateKey);
    const { data: events, error: eventsError } = await admin.from("notification_events")
      .select("id, event_key, recipient_user_id, title, body, payload, email_sent_at, push_sent_at")
      .or("email_sent_at.is.null,push_sent_at.is.null")
      .gt("created_at", "2027-01-01T00:00:00Z")
      .order("created_at", { ascending: true }).limit(50);
    if (eventsError) throw eventsError;

    let emailSent = 0, pushSent = 0, failed = 0;
    for (const event of events ?? []) {
      const { data: recipient, error: recipientError } = await admin.from("profiles").select("email")
        .eq("id", event.recipient_user_id).maybeSingle();
      if (recipientError) { failed++; continue; }

      if (!event.email_sent_at) {
        try {
          if (!recipient?.email) throw new Error("Recipient email is not available.");
          const title = String(event.title || "Business alert"), body = String(event.body || "");
          await mailer.sendMail({
            from: `Zane C Merchant Enterprise <${smtpUser}>`, to: recipient.email, subject: title, text: body,
            html: `<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(body)}</p><p style="color:#777;font-size:12px">Zane C Merchant Enterprise</p></div>`,
          });
          await admin.from("notification_events").update({ email_sent_at: new Date().toISOString(), email_error: null }).eq("id", event.id);
          emailSent++;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await admin.from("notification_events").update({ email_error: message }).eq("id", event.id); failed++;
        }
      }

      if (!event.push_sent_at) {
        try {
          const { data: subscriptions, error: subError } = await admin.from("push_subscriptions")
            .select("id, endpoint, p256dh, auth").eq("user_id", event.recipient_user_id);
          if (subError) throw subError;
          if (!subscriptions?.length) throw new Error("No phone/browser alert subscription is registered.");
          const payload = JSON.stringify({ title: event.title || "Business alert", body: event.body || "",
            url: "/zane-c-merchant-crm/", data: event.payload || {} });
          for (const sub of subscriptions) {
            try {
              await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
            } catch (error) {
              const statusCode = (error as { statusCode?: number }).statusCode;
              if (statusCode === 404 || statusCode === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
              throw error;
            }
          }
          await admin.from("notification_events").update({ push_sent_at: new Date().toISOString(), push_error: null }).eq("id", event.id);
          pushSent++;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await admin.from("notification_events").update({ push_error: message }).eq("id", event.id); failed++;
        }
      }
    }
    return json({ processed: events?.length ?? 0, emailSent, pushSent, failed });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("deliver-business-alerts:", message);
    return json({ error: "Notification delivery failed. Check Edge Function logs." }, 500);
  }
});
