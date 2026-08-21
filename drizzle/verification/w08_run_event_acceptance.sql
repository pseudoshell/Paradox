BEGIN;

DO $w08_run_event_verification$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_workspace_id uuid := '01900000-0000-7000-8000-000000002001';
  test_chat_id uuid := '01900000-0000-7000-8000-000000003001';
  test_user_msg_id uuid := '01900000-0000-7000-8000-000000004001';
  test_assistant_msg_id uuid := '01900000-0000-7000-8000-000000004002';
  test_run_id uuid := '01900000-0000-7000-8000-000000005001';
  test_event_1_id uuid := '01900000-0000-7000-8000-000000006001';
  test_event_2_id uuid := '01900000-0000-7000-8000-000000006002';
  test_event_3_id uuid := '01900000-0000-7000-8000-000000006003';
  read_result record;
  transition_result record;
  event_count integer;
BEGIN
  SELECT id INTO target_auth_user_id FROM auth.users LIMIT 1;
  SELECT id INTO test_actor_id FROM public.actors WHERE auth_user_id = target_auth_user_id LIMIT 1;

  IF target_auth_user_id IS NULL OR test_actor_id IS NULL THEN
    RAISE EXCEPTION 'No auth user/actor available for verification fixture';
  END IF;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
  VALUES (test_workspace_id, test_actor_id, 'organization', 'W08 Test Workspace');

  INSERT INTO public.memberships (workspace_id, actor_id, role, status)
  VALUES (test_workspace_id, test_actor_id, 'owner', 'active');

  INSERT INTO public.chats (id, workspace_id, created_by_actor_id, title, model_id, mode)
  VALUES (test_chat_id, test_workspace_id, test_actor_id, 'W08 Test Chat', 'gemini-2.5-flash', 'chat');

  INSERT INTO public.messages (id, workspace_id, chat_id, author_actor_id, position, role, status, content)
  VALUES (test_user_msg_id, test_workspace_id, test_chat_id, test_actor_id, 0, 'user', 'completed', 'Hello W08');

  INSERT INTO public.messages (id, workspace_id, chat_id, author_actor_id, position, role, status, content)
  VALUES (test_assistant_msg_id, test_workspace_id, test_chat_id, NULL, 1, 'assistant', 'accepted', '');

  -- Insert initial generation run
  INSERT INTO public.generation_runs (
    id, workspace_id, chat_id, initiated_by_actor_id, request_message_id,
    output_message_id, operation_type, status, idempotency_key, request_hash,
    provider, model_id, attempt, next_event_sequence
  ) VALUES (
    test_run_id, test_workspace_id, test_chat_id, test_actor_id, test_user_msg_id,
    test_assistant_msg_id, 'chat', 'queued', 'w08-idempotency-key-1',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'google', 'gemini-2.5-flash', 1, 1
  );

  -- 1. Test run_read RPC
  SELECT * INTO read_result FROM public.run_read(test_workspace_id, test_actor_id, test_run_id);
  IF read_result.id <> test_run_id OR read_result.status <> 'queued' THEN
    RAISE EXCEPTION 'run_read returned unexpected run state';
  END IF;

  -- 2. Test run_transition: queued -> running
  SELECT * INTO transition_result FROM public.run_transition(
    test_workspace_id, test_actor_id, test_run_id, test_event_1_id,
    'queued', 'running', 'run.started', 'paradox.chat', 'event-start-1',
    'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
    1, NULL, '{"started": true}'::jsonb, NULL, NULL, NULL, NULL, NULL
  );
  IF transition_result.run_status <> 'running' OR transition_result.event_sequence <> 1 THEN
    RAISE EXCEPTION 'run_transition to running failed';
  END IF;

  -- 3. Test run_append_event: append message.delta
  PERFORM public.run_append_event(
    test_workspace_id, test_actor_id, test_run_id, test_event_2_id,
    'message.delta', 'paradox.chat', 'event-delta-1', 1, NULL,
    '{"delta": "Hello world"}'::jsonb
  );

  SELECT count(*) INTO event_count FROM public.run_events
  WHERE workspace_id = test_workspace_id AND run_id = test_run_id;
  IF event_count <> 2 THEN
    RAISE EXCEPTION 'run_events count mismatch after append';
  END IF;

  -- 4. Test run_transition: running -> succeeded
  SELECT * INTO transition_result FROM public.run_transition(
    test_workspace_id, test_actor_id, test_run_id, test_event_3_id,
    'running', 'succeeded', 'run.succeeded', 'paradox.chat', 'event-complete-1',
    'b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1',
    1, NULL, '{"tokens": 15}'::jsonb, '{"final": true}'::jsonb,
    '{"promptTokens": 5, "completionTokens": 10}'::jsonb,
    'Hello world', NULL, NULL
  );
  IF transition_result.run_status <> 'succeeded' OR transition_result.output_message_status <> 'completed' THEN
    RAISE EXCEPTION 'run_transition to succeeded failed';
  END IF;

END
$w08_run_event_verification$;

ROLLBACK;
