// Baza probelor locale pentru 20270327a (Chat Web Gazpet, etapa 3): PGlite 0.4.x (PostgreSQL 17.5), NU atinge nicio baza reala.
// Pleaca de la baza lui 20270313a (roluri Supabase, schelet chat, 20270312a APLICATA, machetele vault / pg_net / pg_cron, secretul de proba),
// adauga date sintetice "de azi" (NU reale) si aplica 20270313a + 20270314a prin runner (marcajul legat de txid), ca pe productie.
import { bazaPush, aplica as aplica313, citeste, caRunner } from './20270313a_chat_web_push_baza.mjs'
export { ROOT, citeste } from './20270313a_chat_web_push_baza.mjs'
export { caRunner }

export const NUME = '20270327a_chat_direct_audio_mentiuni', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const F_TEST = 'supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql'
export const F_VECTORI = 'supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json'
export const F_AUDIO = 'supabase/tests/fixtures/20270327a_chat_audio_tipuri.json'

// date "de azi" (sintetice): 2 grupuri, membri, mesaje, o poza; un owner (01)
export const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 4) i;
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT id, email, 'AZI ' || right(id::text, 2), 'manager_santier', right(id::text, 2) = '01' FROM auth.users WHERE id::text LIKE 'd0000000-%';
INSERT INTO public.internal_chats (id, name, chat_type, is_general, created_by, created_at, updated_at) VALUES
  (1, 'General', 'group', true, 'd0000000-0000-4000-8000-000000000001', '2026-01-01', '2026-12-01'),
  (2, 'Santier', 'group', false, 'd0000000-0000-4000-8000-000000000001', '2026-02-01', '2026-12-02');
SELECT setval('public.internal_chats_id_seq', 2);
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 1 + (i % 2), ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i < 3 THEN 'admin' ELSE 'member' END, '2026-01-01', '2026-12-01' FROM generate_series(1, 4) i;
INSERT INTO public.chat_messages (chat_id, sender_id, content, created_at, imagine_path)
  SELECT 1 + (i % 2), ('d0000000-0000-4000-8000-' || lpad((1 + i % 4)::text, 12, '0'))::uuid, 'mesaj ' || i, timestamptz '2026-11-01' + i * interval '1 hour',
         CASE WHEN i = 5 THEN '2/173500000005_abc.jpg' END FROM generate_series(1, 9) i;
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', '2/173500000005_abc.jpg', 'd0000000-0000-4000-8000-000000000002');
UPDATE public.internal_chats SET updated_at = timestamptz '2026-12-01' + (id - 1) * interval '1 day';
`
export const aplica314 = db => caRunner(db, '20270314a_chat_documente', citeste('supabase/migrations/20270314a_chat_documente.sql'))
export const revino314 = db => caRunner(db, '20270314a_chat_documente_ROLLBACK', citeste('supabase/revenire/20270314a_chat_documente_ROLLBACK.sql'))
export const revino313 = db => caRunner(db, '20270313a_chat_web_push_ROLLBACK', citeste('supabase/revenire/20270313a_chat_web_push_ROLLBACK.sql'))
export const revino312 = db => caRunner(db, '20270312a_chat_web_baza_ROLLBACK', citeste('supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql'))
export { aplica313 }

// baza de pornire: 12a + (13a) + (14a) aplicate, cu datele "de azi"
export async function bazaEt3({ cu313 = true, cu314 = true } = {}) {
  const db = await bazaPush()
  await db.exec('RESET ROLE')
  await db.exec(DATE_AZI)
  if (cu313) await aplica313(db)
  if (cu314) await aplica314(db)
  await db.exec('RESET ROLE')
  return db
}
export const aplica = (db, text = citeste(F_MIG), o) => caRunner(db, NUME, text, o)
export const revino = (db, text = citeste(F_REV), o) => caRunner(db, NUME_REV, text, o)
