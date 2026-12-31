import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import webpush from "npm:web-push@3.6.7";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"Authentication required"},401);
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)throw new Error("Supabase server credentials are missing.");
  const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:auth,error:authErr}=await db.auth.getUser(token);
  if(authErr||!auth.user)return json({error:"Invalid session"},401);
  const {data:profile,error:profileErr}=await db.from("profiles").select("role,active").eq("id",auth.user.id).maybeSingle();
  if(profileErr)throw profileErr;
  if(profile?.role!=="admin"||profile.active!==true)return json({error:"Administrator access required"},403);
  const smtpUser=Deno.env.get("SMTP_USER"),smtpPass=Deno.env.get("SMTP_PASS"),host=Deno.env.get("SMTP_HOST")??"smtp.gmail.com",port=Number(Deno.env.get("SMTP_PORT")??"465");
  const privateKey=Deno.env.get("VAPID_PRIVATE_KEY"),publicKey="BNN-hcbHYkWys0efmvhHvLHHSviuxIn8RWl7XjFO9BbmQxF6eHl1eprZz5rhvMjGkSRQMa1kLDeK7w2irt-tzHs";
  if(!smtpUser||!smtpPass||!privateKey)throw new Error("Notification delivery secrets are incomplete.");
  const mailer=nodemailer.createTransport({host,port,secure:port===465,auth:{user:smtpUser,pass:smtpPass}});
  webpush.setVapidDetails("mailto:"+smtpUser,publicKey,privateKey);
  const {data:events,error}=await db.from("notification_events").select("id,event_key,recipient_user_id,title,body,payload,email_sent_at,push_sent_at").or("email_sent_at.is.null,push_sent_at.is.null").order("created_at",{ascending:true}).limit(50);
  if(error)throw error;
  let emailSent=0,pushSent=0,failed=0;
  for(const event of events??[]){
   const {data:recipient,error:recipientErr}=await db.from("profiles").select("email").eq("id",event.recipient_user_id).maybeSingle();
   if(recipientErr){failed++;continue;}
   if(!event.email_sent_at){
    try{
     if(!recipient?.email)throw new Error("Recipient email is not available.");
     const title=String(event.title||"Business alert"),body=String(event.body||"");
     await mailer.sendMail({from:"Zane C Merchant Enterprise <"+smtpUser+">",to:recipient.email,subject:title,text:body,html:'<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>'+esc(title)+'</h2><p>'+esc(body)+'</p><p style="color:#777;font-size:12px">Zane C Merchant Enterprise</p></div>'});
     await db.from("notification_events").update({email_sent_at:new Date().toISOString(),email_error:null}).eq("id",event.id);emailSent++;
    }catch(e){await db.from("notification_events").update({email_error:e instanceof Error?e.message:String(e)}).eq("id",event.id);failed++;}
   }
   if(!event.push_sent_at){
    try{
     const {data:subs,error:subErr}=await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id",event.recipient_user_id);
     if(subErr)throw subErr;
     if(!subs?.length)throw new Error("No phone/browser alert subscription is registered.");
     const payload=JSON.stringify({title:event.title||"Business alert",body:event.body||"",url:"/zane-c-merchant-crm/",data:event.payload||{}});
     for(const sub of subs){
      try{await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},payload);}
      catch(e){const code=(e as {statusCode?:number}).statusCode;if(code===404||code===410)await db.from("push_subscriptions").delete().eq("id",sub.id);throw e;}
     }
     await db.from("notification_events").update({push_sent_at:new Date().toISOString(),push_error:null}).eq("id",event.id);pushSent++;
    }catch(e){await db.from("notification_events").update({push_error:e instanceof Error?e.message:String(e)}).eq("id",event.id);failed++;}
   }
  }
  return json({processed:events?.length??0,emailSent,pushSent,failed});
 }catch(e){console.error("deliver-business-alerts",e);return json({error:"Notification delivery failed. Check Edge Function logs."},500);}
});