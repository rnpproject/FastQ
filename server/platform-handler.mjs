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

export function createPlatformHandler({ pool, json, readJson, isUuid }) {
  return async function platform(req, res, url, actor) {
    if (!actor?.id) return json(res, 401, { error: 'Sesi admin diperlukan.' });
    const installed = await pool.query(
      "SELECT to_regclass('public.platform_settings') IS NOT NULL AS installed",
    );
    if (!installed.rows[0].installed)
      return json(res, 503, {
        error: 'Jalankan migrasi database 014 untuk mengaktifkan panel aplikasi.',
      });
    if (req.method === 'GET' && url.pathname === '/api/platform/accounts') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
      const page = Math.min(1000000, Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1));
      const result = await pool.query(
        `SELECT u.id,u.name,u.role,o.name AS outlet,o.code,
 (SELECT count(*)::int FROM auth_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions
 FROM users u LEFT JOIN outlets o ON o.id=u.outlet_id
 WHERE u.active AND ($1='' OR strpos(lower(u.name),lower($1))>0 OR strpos(lower(o.name),lower($1))>0 OR o.code=$1)
 ORDER BY u.created_at DESC,u.id DESC LIMIT 11 OFFSET $2`,
        [q, (page - 1) * 10],
      );
      return json(res, 200, {
        accounts: result.rows.slice(0, 10),
        more: result.rows.length > 10,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/platform') {
      const days = url.searchParams.get('days') === '30' ? 30 : 7;
      const [summary, usage, history] = await Promise.all([
        pool.query(`SELECT registration_open AS "registrationOpen",now() AS updated,
 (SELECT count(*)::int FROM outlets) AS stores,
 (SELECT count(*)::int FROM users WHERE active) AS accounts,
 (SELECT count(*)::int FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE u.active AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions
 FROM platform_settings WHERE singleton`),
        pool.query(
          `WITH period AS (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today),
 dates AS (SELECT today-i AS day FROM period CROSS JOIN generate_series(0,$1::int-1) i),
 events AS (SELECT (received_at AT TIME ZONE 'Asia/Jakarta')::date AS day,count(*)::int AS events,
 count(distinct outlet_id)::int AS stores FROM sync_events
 WHERE received_at >= ((SELECT min(day) FROM dates)::timestamp AT TIME ZONE 'Asia/Jakarta') GROUP BY 1),
 logins AS (SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS day,count(distinct user_id)::int AS logins
 FROM auth_sessions WHERE created_at >= ((SELECT min(day) FROM dates)::timestamp AT TIME ZONE 'Asia/Jakarta') GROUP BY 1)
 SELECT to_char(d.day,'YYYY-MM-DD') AS day,coalesce(e.events,0) AS events,coalesce(e.stores,0) AS stores,coalesce(l.logins,0) AS logins
 FROM dates d LEFT JOIN events e USING(day) LEFT JOIN logins l USING(day) ORDER BY d.day`,
          [days],
        ),
        pool.query(`SELECT * FROM (
SELECT 'action-'||a.id AS id,a.action,a.occurred_at AS at,a.affected,coalesce(p.username,u.name) AS actor,t.name AS target
FROM (SELECT * FROM platform_actions ORDER BY id DESC LIMIT 8) a LEFT JOIN platform_admins p ON p.id=a.actor_id LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN users t ON t.id=a.target_id
UNION ALL
SELECT 'auth-'||e.id,e.event,e.occurred_at,0,p.username,NULL
FROM (SELECT * FROM platform_admin_events ORDER BY id DESC LIMIT 8) e LEFT JOIN platform_admins p ON p.id=e.admin_id
) events ORDER BY at DESC LIMIT 8`),
      ]);
      return json(res, 200, {
        ...summary.rows[0],
        name: actor.name,
        usage: usage.rows,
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
        `WITH revoked AS (UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING id)
 INSERT INTO platform_actions(actor_id,action,target_id,affected)
 SELECT $2,'revoke_sessions',$1,count(*)::int FROM revoked HAVING count(*)>0 RETURNING affected`,
        [input.id, actor.id],
      );
      return json(res, 200, { affected: result.rows[0]?.affected || 0 });
    }
    return json(res, 400, { error: 'Tindakan tidak valid.' });
  };
}
