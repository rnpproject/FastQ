export async function checkRegistration(client) {
  // Keep registration available on installations still running the previous schema.
  const { rows } = await client.query(
    "SELECT to_regclass('public.platform_settings') IS NOT NULL AS installed",
  );
  if (!rows[0].installed) return;
  const settings = await client.query(
    'SELECT registration_open FROM platform_settings WHERE singleton FOR SHARE',
  );
  if (!settings.rows[0]?.registration_open)
    throw Object.assign(new Error('Pendaftaran toko baru sedang ditutup.'), { status: 403 });
}

// Include primary assignments even when legacy accounts lack an access row.
const members = `SELECT outlet_id,user_id FROM user_outlet_access WHERE outlet_id IN (SELECT id FROM stores)
 UNION SELECT outlet_id,id FROM users WHERE active AND role<>'Pemilik' AND outlet_id IN (SELECT id FROM stores)`;

const ownerQuery = `WITH owners AS MATERIALIZED (
 SELECT u.id,u.name,u.created_at,o.name AS outlet,o.code
 FROM users u LEFT JOIN outlets o ON o.id=u.outlet_id
 WHERE u.active AND u.role='Pemilik' AND ($1='' OR strpos(lower(u.name),lower($1))>0
 OR EXISTS(SELECT 1 FROM outlets b WHERE b.owner_user_id=u.id AND (strpos(lower(b.name),lower($1))>0 OR b.code=$1)))
 ORDER BY u.created_at DESC,u.id DESC LIMIT 11 OFFSET $2)
 SELECT u.*,stats.*,
 (SELECT count(*)::int FROM auth_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions
 FROM owners u CROSS JOIN LATERAL (
   WITH stores AS (SELECT id FROM outlets WHERE owner_user_id=u.id), members AS (${members})
   SELECT (SELECT count(*)::int FROM stores) AS stores,
   count(DISTINCT e.id)::int AS employees FROM members m JOIN users e ON e.id=m.user_id
   WHERE e.active AND e.role<>'Pemilik'
 ) stats ORDER BY u.created_at DESC,u.id DESC`;
const summaryQuery = `SELECT registration_open AS "registrationOpen",now() AS updated,
 (SELECT count(*)::int FROM outlets) AS stores,
 counts.accounts,counts.owners,
 (SELECT count(*)::int FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE u.active AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions
 FROM platform_settings CROSS JOIN (
 SELECT count(*)::int AS accounts,(count(*) FILTER(WHERE role='Pemilik'))::int AS owners FROM users WHERE active
 ) counts WHERE singleton`;
const historyQuery = `SELECT * FROM (
SELECT 'action-'||a.id AS id,a.action,a.occurred_at AS at,a.affected,coalesce(p.username,u.name) AS actor,t.name AS target
FROM (SELECT * FROM platform_actions ORDER BY id DESC LIMIT 8) a LEFT JOIN platform_admins p ON p.id=a.actor_id LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN users t ON t.id=a.target_id
UNION ALL
SELECT 'auth-'||e.id,e.event,e.occurred_at,0,p.username,NULL
FROM (SELECT * FROM platform_admin_events ORDER BY id DESC LIMIT 8) e LEFT JOIN platform_admins p ON p.id=e.admin_id
) events ORDER BY at DESC LIMIT 8`;

export const adminSessionQuery = `UPDATE platform_admin_sessions s SET last_seen=now()
FROM platform_admins a WHERE s.digest=$1 AND s.admin_id=a.id AND a.active
AND s.last_seen>now()-$2::int*interval '1 second' AND s.created_at>now()-interval '8 hours'
RETURNING a.id,a.username AS name`;

// A missing/expired session returns no row, including no account or audit data.
const overviewQuery = `WITH actor AS (${adminSessionQuery})
SELECT actor.name,
 (SELECT row_to_json(summary) FROM (${summaryQuery}) summary) AS summary,
 (SELECT json_agg(event) FROM (${historyQuery}) event) AS history,
 (SELECT json_agg(owner) FROM (${ownerQuery.replaceAll('$1', '$3').replaceAll('$2', '$4')}) owner) AS owners
FROM actor`;

function filters(url) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const page = Math.min(1000000, Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1));
  return [q, (page - 1) * 10];
}
function ownerPage(rows) {
  return { accounts: rows.slice(0, 10), more: rows.length > 10 };
}
export async function loadAdminOverview(pool, url, digest, idle) {
  const {
    rows: [result],
  } = await pool.query(overviewQuery, [digest, idle, ...filters(url)]);
  if (!result) return null;
  return {
    ...result.summary,
    name: result.name,
    history: result.history || [],
    list: ownerPage(result.owners || []),
  };
}

// Only daily totals are shared. Session checks, audit entries and account data stay live.
function createUsageReader(pool) {
  const cache = new Map();
  const pending = new Map();
  const dayMs = 86400000;
  return async function usage(days, fresh = false) {
    const now = Date.now();
    const dates = Array.from({ length: days }, (_, i) =>
      new Date(now + 7 * 3600000 - (days - i - 1) * dayMs).toISOString().slice(0, 10),
    );
    const today = dates.at(-1);
    for (const [date, entry] of cache) if (entry.until <= now) cache.delete(date);
    const missing = dates.filter(
      (day) => !pending.has(day) && (!cache.has(day) || (fresh && day === today)),
    );
    if (missing.length) {
      const task = pool
        .query(
          `SELECT to_char(d.day,'YYYY-MM-DD') AS day, e.events,e.stores,
 (SELECT count(distinct user_id)::int FROM auth_sessions WHERE created_at>=d.start_at AND created_at<d.end_at) AS logins,
 (SELECT count(*)::int FROM users WHERE role='Pemilik' AND created_at>=d.start_at AND created_at<d.end_at) AS registrations
 FROM (
 SELECT day,day::timestamp AT TIME ZONE 'Asia/Jakarta' AS start_at,
 (day+1)::timestamp AT TIME ZONE 'Asia/Jakarta' AS end_at
 FROM unnest($1::date[]) AS dates(day)
 ) d CROSS JOIN LATERAL (
 SELECT count(*)::int AS events,count(distinct outlet_id)::int AS stores FROM sync_events
 WHERE received_at>=d.start_at AND received_at<d.end_at
 ) e`,
          [missing],
        )
        .then(({ rows }) => {
          for (const row of rows)
            cache.set(row.day, { row, until: Date.now() + (row.day === today ? 20000 : 300000) });
          return new Map(rows.map((row) => [row.day, row]));
        })
        .finally(() => {
          for (const day of missing) pending.delete(day);
        });
      for (const day of missing) pending.set(day, task);
    }
    return Promise.all(
      dates.map((day) => {
        const task = pending.get(day);
        return task ? task.then((batch) => batch.get(day)) : cache.get(day).row;
      }),
    );
  };
}

export function createPlatformHandler({ pool, json, readJson, isUuid, isPlatformReady }) {
  const usage = createUsageReader(pool);
  let checkedUntil = 0;
  return async function platform(req, res, url, actor) {
    if (!actor?.id) return json(res, 401, { error: 'Sesi admin diperlukan.' });
    if (!isPlatformReady && Date.now() >= checkedUntil) {
      const installed = await pool.query(
        "SELECT to_regclass('public.platform_settings') IS NOT NULL AS installed",
      );
      if (!installed.rows[0].installed)
        return json(res, 503, {
          error: 'Jalankan migrasi database 014 untuk mengaktifkan panel aplikasi.',
        });
      checkedUntil = Date.now() + 60000;
    }
    const days = url.searchParams.get('days') === '30' ? 30 : 7;
    if (req.method === 'GET' && url.pathname === '/api/platform/activity') {
      const start = performance.now();
      const rows = await usage(days, url.searchParams.get('fresh') === '1');
      res?.appendHeader?.(
        'Server-Timing',
        'activity;dur=' + (performance.now() - start).toFixed(1),
      );
      return json(res, 200, { usage: rows });
    }
    if (req.method === 'GET' && url.pathname === '/api/platform/accounts') {
      if (url.searchParams.has('id')) {
        const id = url.searchParams.get('id');
        if (!isUuid(id)) return json(res, 400, { error: 'ID pemilik tidak valid.' });
        const detail = await pool.query(
          `WITH stores AS (
          SELECT id,name,code,address FROM outlets WHERE owner_user_id=$1
        ), members AS (${members})
        SELECT u.created_at AS joined,u.login_identity AS identity,
          u.totp_secret_ciphertext IS NOT NULL AS totp,
          (SELECT max(created_at) FROM auth_sessions WHERE user_id=u.id) AS last_login,
          (SELECT json_object_agg(role,n) FROM (
            SELECT e.role,count(DISTINCT e.id)::int AS n FROM members m JOIN users e ON e.id=m.user_id
            WHERE e.active AND e.role<>'Pemilik' GROUP BY e.role
          ) team) AS roles,
          (SELECT coalesce(json_agg(t ORDER BY t.main DESC,t.name),'[]') FROM (
            SELECT o.name,o.code,o.address,o.id=u.outlet_id AS main,
              (SELECT max(received_at) FROM sync_events WHERE outlet_id=o.id) AS last_sync,
              (SELECT count(*)::int FROM members m JOIN users e ON e.id=m.user_id
               WHERE m.outlet_id=o.id AND e.active AND e.role<>'Pemilik') AS employees
            FROM stores o
          ) t) AS outlets
        FROM users u WHERE u.id=$1 AND u.active AND u.role='Pemilik'`,
          [id],
        );
        return detail.rows.length
          ? json(res, 200, detail.rows[0])
          : json(res, 404, { error: 'Pemilik tidak ditemukan.' });
      }
      const result = await pool.query(ownerQuery, filters(url));
      return json(res, 200, ownerPage(result.rows));
    }
    if (req.method === 'GET' && url.pathname === '/api/platform') {
      const [summary, daily, history] = await Promise.all([
        pool.query(summaryQuery),
        url.searchParams.get('view') === 'summary' ? undefined : usage(days),
        pool.query(historyQuery),
      ]);
      return json(res, 200, {
        ...summary.rows[0],
        name: actor.name,
        usage: daily,
        history: history.rows,
      });
    }
    if (req.method !== 'POST' || url.pathname !== '/api/platform')
      return json(res, 405, { error: 'Metode tidak tersedia.' });
    const input = await readJson(req, 2048);
    if (input?.action === 'registration' && typeof input.open === 'boolean') {
      const result = await pool.query(
        `WITH changed AS (UPDATE platform_settings SET registration_open=$1 WHERE singleton AND registration_open<>$1 RETURNING registration_open)
 INSERT INTO platform_actions(actor_id,action,affected) SELECT $2,CASE WHEN registration_open THEN 'open_registration' ELSE 'close_registration' END,1 FROM changed`,
        [input.open, actor.id],
      );
      return json(res, 200, { affected: result.rowCount });
    }
    if (input?.action === 'revoke' && isUuid(input.id)) {
      const result = await pool.query(
        `WITH revoked AS (UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now()
 AND EXISTS(SELECT 1 FROM users WHERE id=$1 AND active AND role='Pemilik') RETURNING id)
 INSERT INTO platform_actions(actor_id,action,target_id,affected)
 SELECT $2,'revoke_sessions',$1,count(*)::int FROM revoked HAVING count(*)>0 RETURNING affected`,
        [input.id, actor.id],
      );
      return json(res, 200, { affected: result.rows[0]?.affected || 0 });
    }
    return json(res, 400, { error: 'Tindakan tidak valid.' });
  };
}
