// Bind each user action to the exact versions and server-issued references on screen.
export function requirementCommand(run, requirement, action, extra = {}) {
  const r = requirement;
  const frame = r.query_frame_ref || r.query_frame?.ref || (r.query_frame && {
    id: r.query_frame.id || r.query_frame.frame_id,
    revision: r.query_frame.revision,
    content_hash: r.query_frame.content_hash || r.query_frame_hash
  });
  const gate = r.gate_result_ref || r.gate?.ref || (r.gate && {
    id: r.gate.id || r.gate.gate_id, content_hash: r.gate.content_hash
  });
  return {
    ...extra,
    expected_run_version: run.run_version,
    expected_requirement_version: r.requirement_version,
    intent_frame_hash: r.intent_frame_hash || r.intent_frame?.content_hash,
    bundle_id: r.bundle?.bundle_id ?? extra.bundle_id,
    bundle_content_hash: r.bundle_content_hash,
    metric_card_hash: r.metric_card_hash,
    query_frame_ref: frame,
    query_frame_hash: frame?.content_hash || r.query_frame_hash,
    sql_hash: r.sql_hash || r.preview?.sql_hash || r.sql_preview?.sql_hash,
    gate_result_ref: gate,
    authorization_id: r.authorization?.id || r.authorization?.authorization_id,
    acknowledgement: action === 'authorize' ? true : undefined
  };
}
