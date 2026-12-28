import { getSupabaseEnv, jsonResponse, requireAdmin, restHeaders } from './_shared/supabase.js';

export async function onRequestPut({ request, env }) {
  const adminCheck = await requireAdmin(request, env);
  if (!adminCheck.ok) {
    return jsonResponse({ ok: false, error: adminCheck.error }, adminCheck.status);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' }, 400);
  }

  const { url, publishableKey } = getSupabaseEnv(env);
  const existingCopy = body?.copy && typeof body.copy === 'object' ? { ...body.copy } : {};

  // brandLogoImage ถูกเก็บอยู่ในคอลัมน์ copy (JSONB) ตามโครงสร้างเดิมของ site_config (ไม่แก้ Schema)
  if (typeof body?.brandLogoImage === 'string') {
    existingCopy.brandLogoImage = body.brandLogoImage.trim();
  }

  const row = {
    id: 'default',
    store_name: typeof body?.storeName === 'string' ? body.storeName.trim() : undefined,
    tagline: typeof body?.tagline === 'string' ? body.tagline : undefined,
    logo_style: typeof body?.logoStyle === 'string' ? body.logoStyle : undefined,
    profile_logo_image:
      typeof body?.profileLogoImage === 'string' ? body.profileLogoImage.trim() : undefined,
    profile_banner_image:
      typeof body?.profileBannerImage === 'string' ? body.profileBannerImage.trim() : undefined,
    profile_bio: typeof body?.profileBio === 'string' ? body.profileBio.trim() : undefined,
    about_title: typeof body?.aboutTitle === 'string' ? body.aboutTitle : undefined,
    about_body: typeof body?.aboutBody === 'string' ? body.aboutBody : undefined,
    about_quote: typeof body?.aboutQuote === 'string' ? body.aboutQuote : undefined,
    about_image: typeof body?.aboutImage === 'string' ? body.aboutImage.trim() : undefined,
    footer_description:
      typeof body?.footerDescription === 'string' ? body.footerDescription : undefined,
    footer_links: Array.isArray(body?.footerLinks) ? body.footerLinks : undefined,
    contact_email: typeof body?.contactEmail === 'string' ? body.contactEmail : undefined,
    contact_phone: typeof body?.contactPhone === 'string' ? body.contactPhone : undefined,
    contact_address: typeof body?.contactAddress === 'string' ? body.contactAddress : undefined,
    social_line: typeof body?.socialLine === 'string' ? body.socialLine : undefined,
    social_instagram: typeof body?.socialInstagram === 'string' ? body.socialInstagram : undefined,
    social_facebook: typeof body?.socialFacebook === 'string' ? body.socialFacebook : undefined,
    banners: Array.isArray(body?.banners) ? body.banners : undefined,
    copy: existingCopy,
  };

  Object.keys(row).forEach((key) => {
    if (row[key] === undefined) delete row[key];
  });

  // บันทึกด้วย JWT ของแอดมินเองเพื่อรักษา RLS Policy เดิม (ไม่ปิด RLS และไม่ใช้ Service Role Key โดยไม่จำเป็น)
  const res = await fetch(`${url}/rest/v1/site_config?on_conflict=id`, {
    method: 'POST',
    headers: restHeaders(publishableKey, adminCheck.accessToken, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    }),
    body: JSON.stringify(row),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return jsonResponse(
      {
        ok: false,
        error:
          data?.message || data?.error || 'ไม่สามารถบันทึกการปรับแต่งหน้าเว็บไซต์ได้',
      },
      res.status >= 400 ? res.status : 500
    );
  }

  return jsonResponse({
    ok: true,
    siteConfig: Array.isArray(data) ? data[0] || null : data,
    brandingVersion: String(Date.now()),
  });
}
