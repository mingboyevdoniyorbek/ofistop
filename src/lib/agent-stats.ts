import { queryClient } from "@/db/client";
import { visitStats } from "./site-visits";
import { adminDashboard } from "./admin-dashboard";
import { mediaUrl } from "./storage";
import { publicSiteUrl } from "./site-url";

/** Pulni odam o'qiydigan songa: minor (so'm / sent) → asosiy birlik. */
const major = (minor: unknown, currency: string) => (minor == null ? null : currency === "USD" ? Number(minor) / 100 : Number(minor));
const ACTIVE = "l.moderation_status='approved' AND l.availability_status='available' AND NOT l.is_suspended AND l.expires_at > now() AND NOT l.is_demo";

/**
 * Agentlar uchun sayt holati. Shaxsiy ma'lumot YO'Q: telefon, Telegram, egasi, aniq manzil, tashrifchi hashlari chiqmaydi.
 * Faqat yig'ma sonlar va ommaviy e'lon ma'lumoti (saytda hamma ko'radigan narsa).
 */
export async function agentStats() {
  const q = queryClient();
  const [dash, v] = await Promise.all([adminDashboard("uz"), visitStats()]);
  const { rows: contacts } = await q.query(`SELECT d::date AS day,
      (SELECT count(*) FROM contact_events c WHERE c.day = d::date AND c.kind IN ('phone_reveal','call_click'))::int AS calls,
      (SELECT count(*) FROM contact_events c WHERE c.day = d::date AND c.kind = 'telegram_click')::int AS telegram
    FROM generate_series(current_date - 29, current_date, interval '1 day') d ORDER BY d`);
  const { rows: districts } = await q.query(`SELECT coalesce(di.name_uz, r.name_uz) AS name,
      count(*) FILTER (WHERE ${ACTIVE})::int AS active,
      coalesce(sum(vd.n), 0)::int AS views_30
    FROM listings l JOIN regions r ON r.id = l.region_id LEFT JOIN districts di ON di.id = l.district_id
    LEFT JOIN (SELECT entity_id, sum(n)::int AS n FROM view_days WHERE kind='listing' AND day > current_date - 30 GROUP BY entity_id) vd ON vd.entity_id = l.id
    WHERE NOT l.is_demo AND l.moderation_status = 'approved'
    GROUP BY 1 ORDER BY views_30 DESC, active DESC LIMIT 20`);
  const { rows: categories } = await q.query(`SELECT l.category AS key, l.deal_type AS deal, count(*)::int AS n FROM listings l WHERE ${ACTIVE} GROUP BY 1, 2 ORDER BY n DESC`);
  const { rows: latest } = await q.query(`SELECT l.slug, l.title, l.category, l.deal_type, l.area_m2, l.price_amount_minor, l.currency, l.price_period, l.price_basis,
      l.price_negotiable, l.furnished, l.view_count, l.published_at, coalesce(di.name_uz, r.name_uz) AS place,
      (SELECT coalesce(i.medium_key, i.storage_key) FROM listing_images i WHERE i.listing_id = l.id AND NOT i.is_placeholder ORDER BY i.is_primary DESC, i.position LIMIT 1) AS img,
      (SELECT count(*) FROM listing_images i WHERE i.listing_id = l.id AND NOT i.is_placeholder)::int AS images
    FROM listings l JOIN regions r ON r.id = l.region_id LEFT JOIN districts di ON di.id = l.district_id
    WHERE ${ACTIVE} ORDER BY l.published_at DESC NULLS LAST LIMIT 15`);
  const { rows: top } = await q.query(`SELECT l.slug, l.title, coalesce(di.name_uz, r.name_uz) AS place, sum(vd.n)::int AS views_7
    FROM view_days vd JOIN listings l ON l.id = vd.entity_id JOIN regions r ON r.id = l.region_id LEFT JOIN districts di ON di.id = l.district_id
    WHERE vd.kind='listing' AND vd.day > current_date - 7 AND ${ACTIVE} GROUP BY 1, 2, 3 ORDER BY views_7 DESC LIMIT 5`);
  const site = publicSiteUrl();
  const k = dash.k;
  return {
    generatedAt: new Date().toISOString(),
    site,
    goals: { visitors: 1000, listings: 50, users: 100, calls: 150 },
    totals: {
      activeListings: k.active, pending: k.pending, newToday: k.new_today, users: k.users, users30: k.users_30, centers: k.centers,
      calls30: k.calls_30, telegram30: k.tg_30, favorites30: k.favs_30, saleActive: k.sale_active, furnitureFirms: k.furniture,
      savedSearches: k.saved_searches, serviceRequestsNew: k.service_new, topActive: k.top_active, openReports: k.reports,
      centerApplications: k.apps, furniturePending: k.furniture_pending,
    },
    visits: { ...v.totals, sources: v.sources, sourceDays: v.sourceDays, devices: v.devices, sections: v.sections },
    days: v.days.map((d, i) => ({ ...d, listingViews: dash.days[i]?.views ?? 0, created: dash.days[i]?.created ?? 0,
      calls: (contacts[i] as { calls?: number } | undefined)?.calls ?? 0, telegram: (contacts[i] as { telegram?: number } | undefined)?.telegram ?? 0 })),
    districts, categories,
    topListings7: (top as { slug: string; title: string; place: string; views_7: number }[]).map((t) => ({ ...t, url: `${site}/joylar/${t.slug}` })),
    latestListings: (latest as Record<string, unknown>[]).map((l) => ({
      title: l.title, url: `${site}/joylar/${l.slug}`, place: l.place, category: l.category, deal: l.deal_type,
      areaM2: l.area_m2 == null ? null : Number(l.area_m2), price: major(l.price_amount_minor, String(l.currency)), currency: l.currency,
      period: l.price_period, basis: l.price_basis, negotiable: l.price_negotiable, furnished: l.furnished, views: l.view_count,
      publishedAt: l.published_at, image: l.img ? mediaUrl(String(l.img)) : null, images: l.images,
    })),
  };
}

/** Data analitika mashqlari uchun anonim jadval: har qator bitta e'lon, shaxsiy/aloqa ustunlarisiz. */
export async function agentDataset() {
  const { rows } = await queryClient().query(`SELECT substr(md5(l.id::text), 1, 10) AS id, l.category, l.deal_type, l.poster_type,
      r.name_uz AS region, di.name_uz AS district, l.area_m2::float AS area_m2, l.floor, l.rooms_count, l.seats, l.furnished,
      CASE WHEN l.currency='USD' THEN l.price_amount_minor::float / 100 ELSE l.price_amount_minor::float END AS price,
      l.currency, l.price_period, l.price_basis, l.price_negotiable, l.utilities, l.commission_type,
      l.moderation_status, l.availability_status, l.view_count,
      (SELECT count(*) FROM contact_events c WHERE c.listing_id = l.id)::int AS contacts,
      (SELECT count(*) FROM favorites f WHERE f.listing_id = l.id)::int AS favorites,
      cardinality(l.amenities) AS amenities, l.created_at::date AS created, l.published_at::date AS published
    FROM listings l JOIN regions r ON r.id = l.region_id LEFT JOIN districts di ON di.id = l.district_id
    WHERE NOT l.is_demo AND l.moderation_status <> 'draft' ORDER BY l.created_at`);
  return rows as Record<string, unknown>[];
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => { const s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
}

/** Tekshiruvni kutayotgan e'lonlar (moderatsiya uchun): aloqa ma'lumotlarisiz, rasmlar bilan. */
export async function agentPending() {
  const { rows } = await queryClient().query(`SELECT l.id, l.slug, l.title, left(l.description, 700) AS description, l.category, l.deal_type, l.poster_type,
      coalesce(di.name_uz, r.name_uz) AS place, l.area_m2, l.floor, l.rooms_count, l.furnished, l.price_amount_minor, l.currency, l.price_period, l.price_basis, l.price_negotiable,
      l.updated_at, l.created_at, l.published_at IS NOT NULL AS was_published,
      (SELECT array_agg(coalesce(i.medium_key, i.storage_key) ORDER BY i.is_primary DESC, i.position) FROM listing_images i WHERE i.listing_id = l.id AND NOT i.is_placeholder) AS imgs
    FROM listings l JOIN regions r ON r.id = l.region_id LEFT JOIN districts di ON di.id = l.district_id
    WHERE l.moderation_status = 'pending' AND NOT l.is_suspended ORDER BY l.updated_at ASC LIMIT 30`);
  return (rows as Record<string, unknown>[]).map((l) => ({
    id: l.id, title: l.title, description: l.description, place: l.place, category: l.category, deal: l.deal_type, poster: l.poster_type,
    areaM2: l.area_m2 == null ? null : Number(l.area_m2), floor: l.floor, rooms: l.rooms_count, furnished: l.furnished,
    price: major(l.price_amount_minor, String(l.currency)), currency: l.currency, period: l.price_period, basis: l.price_basis, negotiable: l.price_negotiable,
    updatedAt: new Date(l.updated_at as string).toISOString(), createdAt: l.created_at, resubmitted: l.was_published,
    images: ((l.imgs as string[] | null) ?? []).slice(0, 4).map((k) => mediaUrl(k)), imageCount: ((l.imgs as string[] | null) ?? []).length,
  }));
}
