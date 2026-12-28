import { endpoint } from "../_shared/admission.mjs";
Deno.serve(endpoint("invitations", {
  url: Deno.env.get("SUPABASE_URL"),
  key: Deno.env.get("SUPABASE_ANON_KEY"),
  origin: Deno.env.get("SBUILD_APP_ORIGIN")
}));
