import { extractProjectRef, getSupabaseEnv, jsonResponse } from '../_shared/supabase.js';

export async function onRequestGet({ env }) {
  const { url, publishableKey } = getSupabaseEnv(env);
  if (!url || !publishableKey) {
    return jsonResponse(
      {
        configured: false,
        url: '',
        anonKey: '',
        projectRef: '',
        aligned: false,
        error: 'ยังไม่ได้ตั้งค่า SUPABASE_URL หรือ SUPABASE_PUBLISHABLE_KEY ใน Cloudflare Pages',
      },
      503
    );
  }

  return jsonResponse({
    configured: true,
    url,
    anonKey: publishableKey,
    projectRef: extractProjectRef(url),
    aligned: true,
  });
}
