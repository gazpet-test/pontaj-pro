-- Curatarea fixture-urilor probei pe clona 20270313a (chemata de supabase/tests/20270313a_chat_web_push_clona.sh, si la eroare / intrerupere;
-- rulata si pe PGlite in supabase/tests/pglite/20270313a_chat_web_push_local.mjs t4, cu migrarea aplicata SI revenita).
-- Parametrii vin din setarile sesiunii, puse de script inainte (fara text lipit in SQL): c313a.ep (endpoint-ul rularii), c313a.u1 / c313a.u2
-- (conturile rularii), c313a.grup (numele grupului), c313a.mail (tiparul e-mailurilor rularii). Sterge DOAR randurile rularii; tabelele push
-- se ating doar daca exista (migrarea poate fi deja revenita). Mesajele grupului (cu sarcinile lor, CASCADE) se sterg inaintea grupului.
DO $c$
DECLARE
  v_u uuid[] := ARRAY[current_setting('c313a.u1')::uuid, current_setting('c313a.u2')::uuid];
  v_ep text := current_setting('c313a.ep');
  v_grup text := current_setting('c313a.grup');
  v_mail text := current_setting('c313a.mail');
BEGIN
  IF v_ep !~ '^https://fcm[.]googleapis[.]com/fcm/send/c313a-[0-9a-f]{6}$' OR v_grup !~ '^TEST-CHAT-313A-[0-9a-f]{6}$'
     OR v_mail !~ '^c313a-[0-9a-f]{6}-%@example[.]invalid$' THEN
    RAISE EXCEPTION 'curatare 20270313a: parametrii rularii lipsesc sau nu au forma asteptata';
  END IF;
  IF to_regclass('public.chat_push_abonamente') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.chat_push_abonamente WHERE endpoint = $1' USING v_ep;
    EXECUTE 'DELETE FROM public.chat_push_setari WHERE user_id = ANY ($1)' USING v_u;
  END IF;
  DELETE FROM public.chat_messages WHERE chat_id IN (SELECT c.id FROM public.internal_chats c WHERE c.name = v_grup);
  DELETE FROM public.internal_chats WHERE name = v_grup;
  DELETE FROM public.profiles p USING auth.users u WHERE p.id = u.id AND u.id = ANY (v_u) AND u.email LIKE v_mail;
  DELETE FROM auth.users WHERE id = ANY (v_u) AND email LIKE v_mail;
END $c$;
