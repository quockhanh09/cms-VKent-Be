CREATE OR REPLACE FUNCTION vkent_exec_sql(p_sql text, p_params jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  q text;
  val jsonb;
  lit text;
  i int;
  n int;
  result jsonb;
  param_count int;
BEGIN
  IF p_sql IS NULL OR btrim(p_sql) = '' THEN
    RETURN jsonb_build_object('data', '[]'::jsonb, 'rowCount', 0);
  END IF;

  q := btrim(p_sql);
  q := regexp_replace(q, ';\s*$', '');

  param_count := CASE WHEN jsonb_typeof(p_params) = 'array' THEN jsonb_array_length(p_params) ELSE 0 END;

  FOR i IN 0 .. param_count - 1 LOOP
    val := p_params -> i;
    IF val IS NULL OR jsonb_typeof(val) = 'null' THEN
      lit := 'NULL';
    ELSIF jsonb_typeof(val) = 'boolean' THEN
      lit := val #>> '{}';
    ELSIF jsonb_typeof(val) IN ('number', 'integer') THEN
      lit := val #>> '{}';
    ELSE
      lit := quote_literal(val #>> '{}');
    END IF;
    q := replace(q, '##VKENT_Q' || i || '##', lit);
  END LOOP;

  IF q ~* '^\s*(WITH|SELECT|VALUES|TABLE)' THEN
    EXECUTE format('SELECT COALESCE(jsonb_agg(t), %L::jsonb) FROM (%s) t', '[]', q)
      INTO result;
    RETURN jsonb_build_object('data', result, 'rowCount', jsonb_array_length(result));
  ELSIF position('RETURNING' in upper(q)) > 0 THEN
    EXECUTE format('WITH vkent_exec_q AS (%s) SELECT COALESCE(jsonb_agg(t), %L::jsonb) FROM vkent_exec_q t', q, '[]')
      INTO result;
    RETURN jsonb_build_object('data', result, 'rowCount', jsonb_array_length(result));
  ELSE
    EXECUTE q;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN jsonb_build_object('data', '[]'::jsonb, 'rowCount', n);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION vkent_exec_sql(text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION vkent_exec_sql(text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION vkent_exec_sql(text, jsonb) TO service_role;