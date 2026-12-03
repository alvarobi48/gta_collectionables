-- Checks that the rules in schema.sql behave as intended, by acting as a visitor, two users and an admin.
-- Run it in the Supabase SQL Editor after schema.sql. It changes nothing: every row it creates is undone
-- before it finishes. The result is one line: "OK: n checks passed" or a list of what failed.
-- (tests/schema.test.mjs runs this same file against a local Postgres.)

do $selftest$
declare
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid();
  passed int := 0;
  failed text := '';
  n bigint;
  flag boolean;
  j jsonb;
begin
  begin
    -- ---------- setup (as the database owner) ----------
    insert into auth.users (id, email) values
      (u1, 'selftest-1-' || u1 || '@example.invalid'),
      (u2, 'selftest-2-' || u2 || '@example.invalid'),
      (adm, 'selftest-a-' || adm || '@example.invalid');
    insert into private.admins (user_id) values (adm);
    insert into public.photos (item_id, status, public_path, uploader, approved_at)
      values ('selftest-approved', 'approved', 'selftest-approved/' || gen_random_uuid(), adm, now());
    -- for the account-deletion checks at the end; named so the photo counts below do not see it
    insert into public.photos (item_id, status, public_path, uploader, approved_at)
      values ('kept-selftest', 'approved', 'kept-selftest/' || gen_random_uuid(), u2, now());

    -- ---------- user 1 ----------
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', u1::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);

    begin
      insert into public.photos (id, item_id, submission_path) values (p1, 'selftest-item', u1 || '/' || p1);
      passed := passed + 1;
    exception when others then
      failed := failed || E'\n- a user could not submit a pending photo: ' || sqlerrm;
    end;

    begin
      insert into public.photos (item_id, status, public_path) values ('selftest-x1', 'approved', 'selftest-x1/a');
      failed := failed || E'\n- a user could insert an already approved photo';
    exception
      when insufficient_privilege then passed := passed + 1;
      when others then failed := failed || E'\n- approved insert failed for the wrong reason: ' || sqlerrm;
    end;

    begin
      insert into public.photos (item_id, submission_path, uploader) values ('selftest-x2', u2 || '/x', u2);
      failed := failed || E'\n- a user could submit in another user''s name';
    exception
      when insufficient_privilege then passed := passed + 1;
      when others then failed := failed || E'\n- impersonated insert failed for the wrong reason: ' || sqlerrm;
    end;

    begin
      insert into public.photos (item_id, submission_path) values ('selftest-x3', u2 || '/x');
      failed := failed || E'\n- a user could point a submission at another user''s folder';
    exception
      when insufficient_privilege then passed := passed + 1;
      when others then failed := failed || E'\n- foreign-folder insert failed for the wrong reason: ' || sqlerrm;
    end;

    begin
      insert into public.photos (item_id, submission_path) values ('selftest-item', u1 || '/dup');
      failed := failed || E'\n- a user could have two pending photos for one collectible';
    exception
      when insufficient_privilege or unique_violation then passed := passed + 1;
      when others then failed := failed || E'\n- duplicate insert failed for the wrong reason: ' || sqlerrm;
    end;

    update public.photos set status = 'approved', public_path = 'selftest-item/self' where id = p1;
    get diagnostics n = row_count;
    if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user could approve their own photo'; end if;

    select count(*) into n from public.photos where id = p1;
    if n = 1 then passed := passed + 1; else failed := failed || E'\n- a user cannot see their own pending photo'; end if;

    select public.am_i_admin() into flag;
    if not flag then passed := passed + 1; else failed := failed || E'\n- a normal user is reported as admin'; end if;

    -- ---------- user 2 ----------
    perform set_config('request.jwt.claim.sub', u2::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);

    select count(*) into n from public.photos where id = p1;
    if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user can see another user''s pending photo'; end if;

    delete from public.photos where id = p1;
    get diagnostics n = row_count;
    if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user could delete another user''s photo'; end if;

    -- ---------- visitor without an account ----------
    reset role;
    set local role anon;
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '', true);

    select count(*) into n from public.photos where item_id like 'selftest-%';
    if n = 1 then passed := passed + 1; else failed := failed || E'\n- a visitor sees ' || n || ' selftest photos instead of only the approved one'; end if;

    begin
      insert into public.photos (item_id, submission_path, uploader) values ('selftest-x4', 'x/y', u1);
      failed := failed || E'\n- a visitor without an account could submit a photo';
    exception
      when insufficient_privilege then passed := passed + 1;
      when others then failed := failed || E'\n- visitor insert failed for the wrong reason: ' || sqlerrm;
    end;

    -- ---------- admin ----------
    reset role;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', adm::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

    select public.am_i_admin() into flag;
    if flag then passed := passed + 1; else failed := failed || E'\n- the admin is not reported as admin'; end if;

    select count(*) into n from public.photos where id = p1 and status = 'pending';
    if n = 1 then passed := passed + 1; else failed := failed || E'\n- the admin cannot see a pending photo'; end if;

    update public.photos
      set status = 'approved', public_path = 'selftest-item/' || p1, submission_path = null, approved_at = now()
      where id = p1;
    get diagnostics n = row_count;
    if n = 1 then passed := passed + 1; else failed := failed || E'\n- the admin could not approve a photo'; end if;

    reset role;
    set local role anon;
    select count(*) into n from public.photos where item_id like 'selftest-%';
    if n = 2 then passed := passed + 1; else failed := failed || E'\n- an approved photo is not visible to visitors'; end if;

    -- ---------- limits (user 1 again) ----------
    reset role;
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', u1::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);

    begin
      for i in 1..20 loop
        p1 := gen_random_uuid();
        insert into public.photos (id, item_id, submission_path) values (p1, 'selftest-limit-' || i, u1 || '/' || p1);
      end loop;
      passed := passed + 1;
    exception when others then
      failed := failed || E'\n- a user could not have 20 pending photos: ' || sqlerrm;
    end;

    begin
      p1 := gen_random_uuid();
      insert into public.photos (id, item_id, submission_path) values (p1, 'selftest-limit-21', u1 || '/' || p1);
      failed := failed || E'\n- the limit of 20 pending photos per user is not enforced';
    exception
      when raise_exception then passed := passed + 1;
      when others then failed := failed || E'\n- the 21st pending photo failed for the wrong reason: ' || sqlerrm;
    end;

    delete from public.photos where item_id = 'selftest-limit-1' and status = 'pending';
    get diagnostics n = row_count;
    if n = 1 then passed := passed + 1; else failed := failed || E'\n- a user could not withdraw their own pending photo'; end if;

    -- ---------- storage ----------
    begin
      -- Supabase refuses DELETE on storage tables from SQL unless this is set (its Storage API sets it
      -- for its own deletes), because deleting a row leaves the file behind. Here the rows are made up
      -- and everything is undone at the end, so setting it for this transaction lets the delete rules
      -- below be checked for what they are.
      perform set_config('storage.allow_delete_query', 'true', true);

      -- user 1
      begin
        insert into storage.objects (bucket_id, name, owner_id) values ('submissions', u1 || '/selftest-1', u1::text);
        passed := passed + 1;
      exception when insufficient_privilege then
        failed := failed || E'\n- a user could not upload into their own submissions folder';
      end;

      begin
        insert into storage.objects (bucket_id, name, owner_id) values ('submissions', u2 || '/selftest-2', u1::text);
        failed := failed || E'\n- a user could upload into another user''s folder';
      exception when insufficient_privilege then
        passed := passed + 1;
      end;

      begin
        insert into storage.objects (bucket_id, name, owner_id) values ('photos', 'selftest-item/hack', u1::text);
        failed := failed || E'\n- a normal user could upload into the public photos bucket';
      exception when insufficient_privilege then
        passed := passed + 1;
      end;

      begin
        for i in 2..25 loop
          insert into storage.objects (bucket_id, name, owner_id) values ('submissions', u1 || '/selftest-' || i, u1::text);
        end loop;
        passed := passed + 1;
      exception when insufficient_privilege then
        failed := failed || E'\n- a user could not store 25 submissions';
      end;

      begin
        insert into storage.objects (bucket_id, name, owner_id) values ('submissions', u1 || '/selftest-26', u1::text);
        failed := failed || E'\n- the limit of 25 stored submissions per user is not enforced';
      exception when insufficient_privilege then
        passed := passed + 1;
      end;

      -- user 2
      perform set_config('request.jwt.claim.sub', u2::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
      select count(*) into n from storage.objects where bucket_id = 'submissions' and name like u1 || '/%';
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user can read another user''s submitted files'; end if;
      delete from storage.objects where bucket_id = 'submissions' and name like u1 || '/%';
      get diagnostics n = row_count;
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user could delete another user''s submitted files'; end if;

      -- visitor
      reset role;
      set local role anon;
      select count(*) into n from storage.objects where bucket_id = 'submissions' and name like u1 || '/%';
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- a visitor can read submitted files'; end if;

      -- admin
      reset role;
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', adm::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
      select count(*) into n from storage.objects where bucket_id = 'submissions' and name like u1 || '/%';
      if n = 25 then passed := passed + 1; else failed := failed || E'\n- the admin cannot read submitted files'; end if;
      begin
        insert into storage.objects (bucket_id, name, owner_id) values ('photos', 'selftest-item/ok', adm::text);
        passed := passed + 1;
      exception when insufficient_privilege then
        failed := failed || E'\n- the admin could not upload into the public photos bucket';
      end;
      delete from storage.objects where bucket_id = 'submissions' and name = u1 || '/selftest-1';
      get diagnostics n = row_count;
      if n = 1 then passed := passed + 1; else failed := failed || E'\n- the admin could not delete a submitted file'; end if;
    exception when others then
      failed := failed || E'\n- the storage checks could not run: ' || sqlerrm;
    end;

    -- ---------- progress ----------
    begin
      -- user 1
      reset role;
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', u1::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);

      select public.sync_progress('{"selftest-a": [1, 100], "selftest-b": [1, 100]}'::jsonb) into j;
      if j -> 'selftest-a' ->> 0 = '1' and j -> 'selftest-b' ->> 0 = '1' then passed := passed + 1;
      else failed := failed || E'\n- progress was not stored: ' || j::text; end if;

      select public.sync_progress('{"selftest-a": [0, 50]}'::jsonb) into j;
      if j -> 'selftest-a' ->> 0 = '1' then passed := passed + 1;
      else failed := failed || E'\n- an older change overwrote a newer mark'; end if;

      select public.sync_progress('{"selftest-a": [0, 200]}'::jsonb) into j;
      if j -> 'selftest-a' ->> 0 = '0' and j -> 'selftest-b' ->> 0 = '1' then passed := passed + 1;
      else failed := failed || E'\n- a newer change did not win, or touched another mark: ' || j::text; end if;

      select public.sync_progress('{"selftest-c": [1, 99999999999999999]}'::jsonb) into j;
      if (j -> 'selftest-c' ->> 1)::numeric < extract(epoch from now()) * 1000 + 600000 then passed := passed + 1;
      else failed := failed || E'\n- a mark dated in the far future was stored as sent'; end if;

      begin
        perform public.sync_progress('{"Not An Id": [1, 1]}'::jsonb);
        failed := failed || E'\n- a malformed id was accepted as progress';
      exception when others then passed := passed + 1;
      end;
      begin
        perform public.sync_progress('{"selftest-d": "yes"}'::jsonb);
        failed := failed || E'\n- a malformed mark was accepted as progress';
      exception when others then passed := passed + 1;
      end;

      begin
        update public.progress set marks = '{"selftest-x": [1, 1]}'::jsonb;
        get diagnostics n = row_count;
        if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user could write their progress row directly'; end if;
      exception when insufficient_privilege then passed := passed + 1;
      end;

      -- user 2
      perform set_config('request.jwt.claim.sub', u2::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);

      select count(*) into n from public.progress;
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- a user can read another user''s progress'; end if;

      select public.sync_progress('{}'::jsonb) into j;
      if j = '{}'::jsonb then passed := passed + 1; else failed := failed || E'\n- a new user''s progress is not empty: ' || j::text; end if;

      begin
        insert into public.progress (user_id, marks) values (u1, '{}'::jsonb) on conflict (user_id) do update set marks = '{}'::jsonb;
        failed := failed || E'\n- a user could overwrite another user''s progress';
      exception when insufficient_privilege then passed := passed + 1;
      end;

      -- visitor
      reset role;
      set local role anon;
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '', true);
      begin
        perform public.sync_progress('{}'::jsonb);
        failed := failed || E'\n- a visitor without an account could store progress';
      exception when others then passed := passed + 1;
      end;
      begin
        select count(*) into n from public.progress;
        if n = 0 then passed := passed + 1; else failed := failed || E'\n- a visitor can read progress'; end if;
      exception when insufficient_privilege then passed := passed + 1;
      end;
      begin
        perform public.delete_my_account();
        failed := failed || E'\n- a visitor without an account could call delete_my_account';
      exception when others then passed := passed + 1;
      end;
    exception when others then
      failed := failed || E'\n- the progress checks could not run: ' || sqlerrm;
    end;

    -- ---------- deleting an account (user 2) ----------
    begin
      reset role;
      set local role authenticated;
      perform set_config('request.jwt.claim.sub', u2::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
      perform public.delete_my_account();
      reset role;

      select count(*) into n from auth.users where id = u2;
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- delete_my_account left the account in place'; end if;
      select count(*) into n from auth.users where id in (u1, adm);
      if n = 2 then passed := passed + 1; else failed := failed || E'\n- delete_my_account removed somebody else''s account'; end if;
      select count(*) into n from public.progress where user_id = u2;
      if n = 0 then passed := passed + 1; else failed := failed || E'\n- delete_my_account left the progress behind'; end if;
      select count(*) into n from public.progress where user_id = u1;
      if n = 1 then passed := passed + 1; else failed := failed || E'\n- delete_my_account removed another user''s progress'; end if;
      select count(*) into n from public.photos where item_id = 'kept-selftest' and uploader is null and status = 'approved';
      if n = 1 then passed := passed + 1; else failed := failed || E'\n- an approved photo did not survive its author''s account, or kept the author'; end if;
    exception when others then
      failed := failed || E'\n- the account-deletion checks could not run: ' || sqlerrm;
    end;

    -- Leave through an exception so that everything above is rolled back.
    raise exception using errcode = 'ZZ999', message =
      case when failed = '' then 'OK: ' || passed || ' checks passed. Nothing was changed.'
           else 'FAILED (' || passed || ' checks passed):' || failed end;
  exception
    when sqlstate 'ZZ999' then
      perform set_config('selftest.result', sqlerrm, false);
    when others then
      perform set_config('selftest.result', 'COULD NOT RUN: ' || sqlerrm, false);
  end;
end;
$selftest$;

select current_setting('selftest.result') as result;
