-- copy-school.sql — run in the PROD project's SQL editor.
-- Copies ONE school (all its data, logins included) from DEV into PROD, using dblink.
-- INSERT-ONLY, all-or-nothing (a DO block is one transaction): any conflict rolls everything back.
--
-- 1. Set DEV_PASSWORD below (the wlyl-dev database password; letters+digits is easiest).
-- 2. Run once with v_apply := false (dry run). It ends with an ERROR that starts with
--    "DRY RUN OK" and lists what would be copied. That error is expected; nothing is written.
-- 3. Change v_apply to true and run again to do the real copy.

create extension if not exists dblink;

do $copy$
declare
  v_apply   boolean := false;   -- <<< false = dry run, true = real copy
  v_school  int     := 147;
  v_conn    text    := 'host=aws-1-ap-south-1.pooler.supabase.com port=5432 dbname=postgres '
                       || 'user=postgres.hiiusazavhjxawctnomj password=DEV_PASSWORD sslmode=require';
  v_json    text;
  v_n       int;
  v_cols    text;
  v_dropped text;
  v_school_row json;
  v_code    text;
  v_report  text := '';
  v_chk     int;
  tbls      text[];
  remaining text[];
  ordered   text[] := '{}';
  nxt       text;
  t         text;
  c         text;
  s         text;
  v_missing text;
begin
  -- school row from dev
  select j into v_json from dblink(v_conn,
    format('select row_to_json(s)::text from schools s where id = %s', v_school)) as x(j text);
  if v_json is null then raise exception 'School % not found in dev', v_school; end if;
  v_school_row := v_json::json;
  v_code := v_school_row->>'school_code';

  if exists (select 1 from schools where id = v_school or school_code = v_code) then
    raise exception 'Prod already has a clashing school (id % or code %). Aborting.', v_school, v_code;
  end if;

  -- tables in dev that carry school_id
  select array_agg(tn order by tn) into tbls from dblink(v_conn, $q$
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
    where c.table_schema='public' and c.column_name='school_id'$q$) as x(tn text);

  -- tables that exist in dev but not in prod must have no data for this school
  for t in select unnest(tbls) except
           select table_name::text from information_schema.tables where table_schema='public' loop
    select j into v_json from dblink(v_conn, format('select count(*)::text from %I where school_id=%s', t, v_school)) as x(j text);
    if v_json::int > 0 then v_missing := coalesce(v_missing || ', ', '') || t; end if;
  end loop;
  if v_missing is not null then
    raise exception 'These tables have data in dev but do not exist in prod (deploy latest app/migrations to prod first): %', v_missing;
  end if;
  select array_agg(x) into tbls from unnest(tbls) x
    where exists (select 1 from information_schema.tables where table_schema='public' and table_name=x);

  -- order tables parents-first using prod's foreign keys
  remaining := tbls;
  while coalesce(array_length(remaining,1),0) > 0 loop
    nxt := null;
    select r into nxt from unnest(remaining) r
    where not exists (
      select 1 from pg_constraint k join pg_class p on p.oid = k.confrelid
      where k.contype='f' and k.conrelid = to_regclass(format('public.%I', r))
        and k.confrelid <> k.conrelid and p.relname = any(remaining) and p.relname <> r)
    limit 1;
    if nxt is null then nxt := remaining[1]; end if;
    ordered := ordered || nxt;
    remaining := array_remove(remaining, nxt);
  end loop;

  -- 1) the school itself
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema='public' and table_name='schools'
    and column_name in (select json_object_keys(v_school_row));
  execute format('insert into schools (%s) select %s from json_populate_record(null::schools, $1)', v_cols, v_cols)
    using v_school_row;
  select string_agg(k, ', ') into v_dropped from json_object_keys(v_school_row) k
    where k not in (select column_name from information_schema.columns where table_schema='public' and table_name='schools');
  v_report := v_report || format(E'schools: 1 row%s\n', case when v_dropped is not null then ' (columns not in prod, dropped: '||v_dropped||')' else '' end);

  -- 2) every school-scoped table
  foreach t in array ordered loop
    select j into v_json from dblink(v_conn,
      format('select coalesce(json_agg(x), ''[]''::json)::text from %I x where school_id = %s', t, v_school)) as x(j text);
    v_n := json_array_length(v_json::json);
    continue when v_n = 0;

    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
    from information_schema.columns
    where table_schema='public' and table_name=t
      and column_name in (select json_object_keys((v_json::json)->0));
    select string_agg(k, ', ') into v_dropped from json_object_keys((v_json::json)->0) k
      where k not in (select column_name from information_schema.columns where table_schema='public' and table_name=t);

    execute format('insert into %I (%s) select %s from json_populate_recordset(null::%I, $1)', t, v_cols, v_cols, t)
      using v_json::json;

    execute format('select count(*) from %I where school_id = %s', t, v_school) into v_chk;
    if v_chk <> v_n then raise exception 'Count mismatch in %: dev %, prod %', t, v_n, v_chk; end if;
    v_report := v_report || format(E'%s: %s rows%s\n', t, v_n, case when v_dropped is not null then ' (dropped cols: '||v_dropped||')' else '' end);
  end loop;

  -- 3) bump serial sequences past the copied ids so new inserts in prod don't collide
  foreach t in array array['schools'] || ordered loop
    for c in select column_name::text from information_schema.columns where table_schema='public' and table_name=t loop
      s := pg_get_serial_sequence(format('public.%I', t), c);
      if s is not null then
        execute format('select setval(%L, greatest((select coalesce(max(%I),1) from %I), (select last_value from %s)))', s, c, t, s);
      end if;
    end loop;
  end loop;

  if not v_apply then
    raise exception E'DRY RUN OK (nothing written). Would copy:\n%', v_report;
  else
    raise notice E'COPIED:\n%', v_report;
  end if;
end
$copy$;
