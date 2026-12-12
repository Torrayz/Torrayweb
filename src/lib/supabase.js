import { createClient } from "@supabase/supabase-js";
// Browser-safe public defaults preserve the existing deployment. Override both
// values for a different project; never place a service-role key in VITE_*.
const configuredUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const configuredKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const partialConfiguration = Boolean(configuredUrl) !== Boolean(configuredKey);
const url = configuredUrl || "https://ndusjwlcvdovdjmivxkj.supabase.co";
const key = configuredKey || "sb_publishable_c5vfP787ftelZv6qP2_zGQ__Jvc6_G2";
export const cloudConfigured =
  import.meta.env.VITE_DISABLE_CLOUD !== "true" &&
  !partialConfiguration &&
  Boolean(url && key && /^https:\/\//.test(url));
export const supabase = cloudConfigured
  ? createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
