DROP POLICY IF EXISTS artifacts_select_member ON public.artifacts;
DROP POLICY IF EXISTS artifact_versions_select_member ON public.artifact_versions;
DROP POLICY IF EXISTS file_objects_select_member ON public.file_objects;
REVOKE SELECT ON TABLE public.artifacts FROM authenticated;
REVOKE SELECT ON TABLE public.artifact_versions FROM authenticated;
REVOKE SELECT ON TABLE public.file_objects FROM authenticated;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
