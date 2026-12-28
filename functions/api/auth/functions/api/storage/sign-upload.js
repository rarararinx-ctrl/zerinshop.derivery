import {
  extractBearerToken,
  getSupabaseEnv,
  getSupabaseUser,
  jsonResponse,
  requireAdmin,
} from '../_shared/supabase.js';

const PRESETS = {
  product: { bucket: 'store-public', folder: 'products', maxBytes: 122880, adminOnly: true },
  product_thumb: { bucket: 'store-public', folder: 'products/thumbs', maxBytes: 25600, adminOnly: true },
  slip: { bucket: 'payment-slips', folder: 'slips', maxBytes: 102400, adminOnly: false },
  banner: { bucket: 'store-public', folder: 'banners', maxBytes: 3145728, adminOnly: true },
  brand_icon: { bucket: 'store-public', folder: 'branding', maxBytes: 460800, adminOnly: true },
  profile_logo: { bucket: 'store-public', folder: 'profile', maxBytes: 2097152, adminOnly: true },
  profile_banner: { bucket: 'store-public', folder: 'profile/banners', maxBytes: 3145728, adminOnly: true },
  category: { bucket: 'store-public', folder: 'categories', maxBytes: 122880, adminOnly: true },
  about: { bucket: 'store-public', folder: 'about', maxBytes: 204800, adminOnly: true },
  review: { bucket: 'store-public', folder: 'reviews', maxBytes: 122880, adminOnly: false },
};

const MIME_TO_EXT = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
};

function sanitizeHint(value) {
  return String(value || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
}

export async function onRequestPost({ request, env }) {
  const { url, publishableKey, secretKey } = getSupabaseEnv(env);
  if (!url || !publishableKey) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        error: 'ยังไม่ได้ตั้งค่า SUPABASE_URL และ SUPABASE_PUBLISHABLE_KEY ใน Cloudflare Pages',
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' }, 400);
  }

  const kind = String(body?.kind || '').trim();
  const preset = PRESETS[kind];
  if (!preset) {
    return jsonResponse({ ok: false, error: 'ประเภทไฟล์ที่อัปโหลดไม่ถูกต้อง' }, 400);
  }

  const mimeType = String(body?.mimeType || '').trim().toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) {
    return jsonResponse({ ok: false, error: 'รองรับเฉพาะไฟล์ภาพ WebP, PNG, JPEG หรือ GIF' }, 400);
  }

  const sizeBytes = Number(body?.sizeBytes || 0);
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > preset.maxBytes) {
    return jsonResponse(
      { ok: false, error: `ขนาดไฟล์ต้องไม่เกิน ${Math.round(preset.maxBytes / 1024)} KB` },
      400
    );
  }

  let authToken = extractBearerToken(request);
  if (preset.adminOnly) {
    const adminCheck = await requireAdmin(request, env);
    if (!adminCheck.ok) {
      return jsonResponse({ ok: false, error: adminCheck.error }, adminCheck.status);
    }
    authToken = adminCheck.accessToken;
  } else {
    const userCheck = await getSupabaseUser(env, authToken);
    if (!userCheck.ok) {
      return jsonResponse({ ok: false, error: userCheck.error }, userCheck.status);
    }
    authToken = userCheck.accessToken;
  }

  const hint = sanitizeHint(body?.entityHint);
  const rand = crypto.randomUUID().slice(0, 8);
  const path = `${preset.folder}/${hint ? `${hint}-` : ''}${Date.now()}-${rand}.${ext}`;

  // ใช้ Secret Key ฝั่ง Backend เฉพาะการสร้าง Signed Upload URL ของ Supabase Storage
  // หากยังไม่ตั้ง Secret Key จะใช้ JWT ของผู้ใช้แทนเพื่อให้ RLS ตรวจสอบ
  const signingKey = secretKey || publishableKey;
  const signingBearer = secretKey || authToken;

  const signRes = await fetch(
    `${url}/storage/v1/object/upload/sign/${preset.bucket}/${path}`,
    {
      method: 'POST',
      headers: {
        apikey: signingKey,
        Authorization: `Bearer ${signingBearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }
  );

  const signData = await signRes.json().catch(() => ({}));
  if (!signRes.ok || !signData?.url) {
    return jsonResponse(
      {
        ok: false,
        error: signData?.message || signData?.error || 'ไม่สามารถสร้างลิงก์อัปโหลดไฟล์ไปยัง Supabase Storage ได้',
      },
      signRes.status >= 400 ? signRes.status : 500
    );
  }

  const signedUrl = signData.url.startsWith('http')
    ? signData.url
    : `${url}/storage/v1${signData.url.startsWith('/') ? '' : '/'}${signData.url}`;

  const publicUrl =
    preset.bucket === 'store-public'
      ? `${url}/storage/v1/object/public/${preset.bucket}/${path}`
      : '';

  return jsonResponse({
    ok: true,
    bucket: preset.bucket,
    path,
    signedUrl,
    publicUrl,
  });
}
