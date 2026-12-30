// Baza probelor locale pentru 20270313a (Chat Web Gazpet, notificari Web Push): PGlite 0.4.x, NU atinge nicio baza reala.
// Pleaca de la baza lui 20270312a (roluri Supabase, schelet chat) + 20270312a APLICATA, apoi machetele extensiilor (ca supabase_admin, ca pe
// Supabase): vault (decrypted_secret = textul in clar), pg_net (http_post pune cererea in net.http_request_queue, drepturile de pe productie:
// ALL pentru PUBLIC), pg_cron (cron.job + schedule / unschedule, INVOKER: username = rolul apelantului) si fn_verifica_secret EXACT ca pe
// live (aceeasi forma ca supabase/tests/sec_edge_poarta_schelet.sql, md5(prosrc) dbd1439c...). Secretul CHAT_PUSH_SECRET = 64 hex sintetic.
import { bazaChat, aplica as aplica312a, caRunner, citeste } from './20270312a_chat_web_baza.mjs'
export { ROOT, citeste } from './20270312a_chat_web_baza.mjs'

export const NUME = '20270313a_chat_web_push', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const F_TEST = 'supabase/tests/20270313a_chat_web_push.test.sql'
export const SECRET_PROBA = 'a3'.repeat(32)

const MACHETE = `
CREATE SCHEMA vault;
CREATE TABLE vault.secrets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, description text NOT NULL DEFAULT '', secret text NOT NULL,
  key_id uuid, nonce bytea, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE VIEW vault.decrypted_secrets AS SELECT id, name, description, secret, secret AS decrypted_secret, key_id, nonce, created_at, updated_at FROM vault.secrets;
CREATE FUNCTION vault.create_secret(new_secret text, new_name text DEFAULT NULL, new_description text DEFAULT '', new_key_id uuid DEFAULT NULL)
  RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = vault, pg_temp AS $f$
  INSERT INTO vault.secrets (name, description, secret, key_id) VALUES (new_name, new_description, new_secret, new_key_id) RETURNING id $f$;
CREATE FUNCTION vault.update_secret(secret_id uuid, new_secret text DEFAULT NULL, new_name text DEFAULT NULL, new_description text DEFAULT NULL,
  new_key_id uuid DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = vault, pg_temp AS $f$
  UPDATE vault.secrets SET secret = coalesce(new_secret, secret), name = coalesce(new_name, name), description = coalesce(new_description, description),
         updated_at = now() WHERE id = secret_id $f$;
REVOKE ALL ON ALL TABLES IN SCHEMA vault FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA vault FROM PUBLIC;
GRANT USAGE ON SCHEMA vault TO postgres, service_role;
GRANT SELECT, DELETE ON vault.secrets, vault.decrypted_secrets TO postgres, service_role;
GRANT EXECUTE ON FUNCTION vault.create_secret(text, text, text, uuid), vault.update_secret(uuid, text, text, text, uuid) TO postgres, service_role;

CREATE SCHEMA net;
CREATE TYPE net.http_method AS ENUM ('GET', 'POST', 'DELETE');
CREATE TABLE net.http_request_queue (id bigserial NOT NULL, method net.http_method NOT NULL, url text NOT NULL, headers jsonb, body bytea,
  timeout_milliseconds integer NOT NULL);
CREATE UNLOGGED TABLE net._http_response (id bigint, status_code integer, content_type text, headers jsonb, content text, timed_out boolean,
  error_msg text, created timestamptz NOT NULL DEFAULT now());
GRANT ALL ON net.http_request_queue, net._http_response TO PUBLIC;
GRANT ALL ON SEQUENCE net.http_request_queue_id_seq TO PUBLIC;
GRANT USAGE ON SCHEMA net TO PUBLIC;
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}'::jsonb, params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds integer DEFAULT 5000)
  RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = net, pg_temp AS $f$
  INSERT INTO net.http_request_queue (method, url, headers, body, timeout_milliseconds)
  VALUES ('POST', url, headers, convert_to(body::text, 'UTF8'), timeout_milliseconds) RETURNING id $f$;
REVOKE ALL ON FUNCTION net.http_post(text, jsonb, jsonb, jsonb, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION net.http_post(text, jsonb, jsonb, jsonb, integer) TO postgres, service_role;

CREATE SCHEMA cron;
CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, schedule text NOT NULL, command text NOT NULL, nodename text NOT NULL DEFAULT 'localhost',
  nodeport integer NOT NULL DEFAULT 5432, database text NOT NULL DEFAULT current_database(), username text NOT NULL DEFAULT current_user,
  active boolean NOT NULL DEFAULT true, jobname text, CONSTRAINT jobname_username_uniq UNIQUE (jobname, username));
CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $f$
  INSERT INTO cron.job (jobname, schedule, command) VALUES (job_name, schedule, command)
  ON CONFLICT (jobname, username) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING jobid $f$;
CREATE FUNCTION cron.unschedule(job_name text) RETURNS boolean LANGUAGE plpgsql AS $f$
BEGIN
  DELETE FROM cron.job WHERE jobname = job_name AND username = current_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'could not find valid entry for job ''%''', job_name; END IF;
  RETURN true;
END $f$;
GRANT USAGE ON SCHEMA cron TO postgres;
GRANT SELECT, INSERT, UPDATE, DELETE ON cron.job TO postgres;
GRANT USAGE ON SEQUENCE cron.job_jobid_seq TO postgres;
GRANT EXECUTE ON FUNCTION cron.schedule(text, text, text), cron.unschedule(text) TO postgres;
`
// verificatorul de secret, creat de postgres, exact ca pe live (corp, configuratie, DEFINER, ACL {postgres=X/postgres,service_role=X/postgres})
const VERIFICA_SECRET = `
CREATE FUNCTION public.fn_verifica_secret(p_nume text, p_secret text) RETURNS boolean LANGUAGE sql SECURITY DEFINER
  SET search_path TO 'public', 'vault', 'pg_temp' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets s
    WHERE s.name IN (p_nume, p_nume || '_VECHI')
      AND length(coalesce(p_secret,'')) = length(s.decrypted_secret)
      AND p_secret = s.decrypted_secret
  );
$function$;
REVOKE ALL ON FUNCTION public.fn_verifica_secret(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_verifica_secret(text,text) TO service_role;
`

// baza: chat-ul cu 20270312a aplicata + machetele + secretul (secret = false: fara CHAT_PUSH_SECRET)
export async function bazaPush({ secret = true, icu = false } = {}) {
  const db = await bazaChat({ icu })
  await aplica312a(db)
  await db.exec('RESET ROLE')
  await db.exec('SET SESSION AUTHORIZATION supabase_admin')
  await db.exec(MACHETE)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  await db.exec(VERIFICA_SECRET)
  const r = (await db.query(`SELECT md5(prosrc) AS h, proacl::text AS acl FROM pg_proc WHERE oid = 'public.fn_verifica_secret(text,text)'::regprocedure`)).rows[0]
  if (r.h !== 'dbd1439c7c2102841c7c457f4a7e95f9' || r.acl !== '{postgres=X/postgres,service_role=X/postgres}') throw new Error('bazaPush: fn_verifica_secret nu e ca pe live: ' + JSON.stringify(r))
  if (secret) await db.exec(`SELECT vault.create_secret('${SECRET_PROBA}', 'CHAT_PUSH_SECRET', 'apelul trigger -> chat-push (proba locala)')`)
  return db
}
export const aplica = (db, text = citeste(F_MIG), o) => caRunner(db, NUME, text, o)
export const revino = (db, text = citeste(F_REV), o) => caRunner(db, NUME_REV, text, o)
export { caRunner }
