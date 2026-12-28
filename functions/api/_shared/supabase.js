export function getSupabaseEnv(env) {
  const url = String(env.SUPABASE_URL || 'https://klgvxqpjdagptdnixgxu.supabase.co')
    .trim()
    .replace(/\/+$/, '');
  const publishableKey = String(
    env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || ''
  ).trim();
  const secretKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || ''
  ).trim();
  return { url, publishableKey, secretKey };
}

export function extractProjectRef(url) {
  try {
    const host = new URL(url).hostname;
    return host.split('.')[0] || '';
  } catch {
    return '';
  }
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function restHeaders(apiKey, bearerToken = '', extraHeaders = {}) {
  const headers = {
    apikey: apiKey,
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  return headers;
}

export async function getSupabaseUser(env, accessToken) {
  const { url, publishableKey } = getSupabaseEnv(env);
  if (!url || !publishableKey) {
    return { ok: false, status: 500, error: 'Supabase configuration missing on server' };
  }
  if (!accessToken) {
    return { ok: false, status: 401, error: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ' };
  }

  const res = await fetch(`${url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    return { ok: false, status: 401, error: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' };
  }

  const user = await res.json().catch(() => null);
  if (!user || !user.id) {
    return { ok: false, status: 401, error: 'ไม่สามารถยืนยันตัวตนผู้ใช้งานได้' };
  }

  if (user.banned_until) {
    const bannedMs = Date.parse(user.banned_until);
    if (!Number.isNaN(bannedMs) && bannedMs > Date.now()) {
      return { ok: false, status: 403, error: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน' };
    }
  }

  return { ok: true, user, accessToken };
}

export async function requireAdmin(request, env) {
  const { url, publishableKey } = getSupabaseEnv(env);
  const accessToken = extractBearerToken(request);
  const authResult = await getSupabaseUser(env, accessToken);
  if (!authResult.ok) return authResult;

  const { user } = authResult;
  if (!user.email_confirmed_at) {
    return {
      ok: false,
      status: 403,
      error: 'บัญชีผู้ดูแลระบบนี้ยังไม่ได้ยืนยันอีเมลใน Supabase Auth',
    };
  }

  const email = String(user.email || '').trim().toLowerCase();
  const uid = String(user.id);
  const metaRole = user.app_metadata?.role;
  let role = metaRole === 'super_admin' || metaRole === 'admin' ? metaRole : null;
  let isActive = true;

  // ตรวจสอบสิทธิ์จาก RLS ด้วย JWT ของผู้ใช้เอง (ไม่ปิด RLS)
  const membersUrl = `${url}/rest/v1/members?select=id,supabase_user_id,email,role,is_active&or=${encodeURIComponent(`(supabase_user_id.eq.${uid},id.eq.${uid})`)}&limit=2`;
  const membersRes = await fetch(membersUrl, {
    method: 'GET',
    headers: restHeaders(publishableKey, accessToken),
  });
  if (membersRes.ok) {
    const rows = await membersRes.json().catch(() => []);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.is_active === false) isActive = false;
        if (row.role === 'super_admin') role = 'super_admin';
        else if (row.role === 'admin' && role !== 'super_admin') role = 'admin';
      }
    }
  }

  const filters = [`supabase_user_id.eq.${uid}`];
  if (email) filters.push(`email.ilike.${email}`);
  const adminsUrl = `${url}/rest/v1/admin_accounts?select=id,email,role,is_active,supabase_user_id&or=${encodeURIComponent(`(${filters.join(',')})`)}&limit=2`;
  const adminsRes = await fetch(adminsUrl, {
    method: 'GET',
    headers: restHeaders(publishableKey, accessToken),
  });
  if (adminsRes.ok) {
    const rows = await adminsRes.json().catch(() => []);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.is_active === false) isActive = false;
        if (row.role === 'super_admin') role = 'super_admin';
        else if (row.role === 'admin' && role !== 'super_admin') role = 'admin';
      }
    }
  }

  if (!isActive) {
    return { ok: false, status: 403, error: 'บัญชีผู้ดูแลระบบนี้ถูกระงับการใช้งานชั่วคราว' };
  }
  if (!role) {
    return { ok: false, status: 403, error: 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ' };
  }

  return { ok: true, user, accessToken, role, email };
}
