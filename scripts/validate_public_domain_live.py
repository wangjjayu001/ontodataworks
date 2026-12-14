"""Verify guest login, isolation and the assigned HTTPS tunnel."""
from __future__ import annotations

import argparse
import http.cookiejar
import hashlib
import json
from pathlib import Path
import ssl
import urllib.error
import urllib.request

LEGACY_BASE = 'https://ontodataworks.loca.lt'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--base', help='HTTPS origin. Defaults to the current managed tunnel URL.')
    args = parser.parse_args()
    root = args.root
    base = (args.base or (root / 'local/public-domain-url.txt').read_text(encoding='utf-8-sig').strip()).rstrip('/')
    from urllib.parse import urlsplit
    parsed = urlsplit(base)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        raise ValueError('Use only an HTTPS origin for --base.')
    reminder_headers = {'bypass-tunnel-reminder': 'true'} if base == LEGACY_BASE else {}
    context = ssl.create_default_context()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                         urllib.request.HTTPSHandler(context=context),
                                         urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    checks = []

    def call(path, body=None, csrf=None, expected=200, method=None):
        headers = {'Origin': base, 'Content-Type': 'application/json', **reminder_headers}
        if csrf:
            headers['X-CSRF-Token'] = csrf
        request = urllib.request.Request(base + '/api' + path, headers=headers,
                                         data=json.dumps(body).encode() if body is not None else None,
                                         method=method)
        try:
            response = opener.open(request, timeout=20)
        except urllib.error.HTTPError as exc:
            response = exc
        assert response.status == expected, (path, response.status, response.read(256))
        return response, json.load(response)

    home_request = urllib.request.Request(base + '/', headers=reminder_headers)
    with opener.open(home_request, timeout=20) as home:
        assert home.status == 200 and '<div id="root"></div>' in home.read().decode('utf-8')
    checks.append('public_https_homepage')
    _, health = call('/health')
    assert health['status'] == 'ok'
    checks.append('public_https_api_health')
    assert call('/guest/status')[1]['available'] is True
    checks.append('public_guest_ready')
    response, login = call('/auth/guest', {})
    csrf = login['csrf']
    cookie = response.headers['Set-Cookie'].lower()
    assert all(part in cookie for part in ('secure', 'httponly', 'samesite=strict'))
    checks.append('public_guest_session')
    _, identity = call('/auth/me')
    assert identity['workspaces']
    workspace_id = identity['workspaces'][0]['id']
    capabilities = identity.get('capabilities', {})
    assert identity['user']['role'] == 'guest' and capabilities.get('model_inference') is True
    assert capabilities.get('smart_query_input') is True
    _, catalog = call(f'/workspaces/{workspace_id}/agent/models')
    assert catalog['data']['models'], 'No model is available in the guest workspace.'
    checks.append('public_guest_models_loaded')
    _, sources = call(f'/workspaces/{workspace_id}/datasources')
    assert sources and all({'host', 'port', 'database', 'username', 'secret'}.isdisjoint(source) for source in sources)
    checks.append('public_guest_connection_details_hidden')
    assert capabilities.get('workspace_edit') is True and capabilities.get('create_workspace') is False
    _, semantic_assets = call(f'/workspaces/{workspace_id}/semantic/assets')
    assert semantic_assets['data']['items'], 'The guest semantic asset list is empty.'
    checks.append('public_guest_semantic_assets_loaded')
    _, conversations = call(f"/workspaces/{workspace_id}/agent/conversations")
    history = conversations['data']['conversations']
    assert history and any(item.get('runs') for item in history), 'The guest workspace has no conversation history.'
    run_id = next(item['runs'][-1]['run_id'] for item in history if item.get('runs'))
    _, historical_run = call(f'/workspaces/{workspace_id}/agent/runs/{run_id}')
    assert historical_run['data']['run']['id'] == run_id
    checks.append('public_guest_agent_history_read_only')
    _, demo = call('/guest/snapshot')
    assert demo['workspace_id'] == workspace_id
    data = demo['data']
    assert data['assets'] and len(data['assets']) == data['summary']['tables']
    assert data['summary']['copy_verified'] is True
    assert hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()).hexdigest() == demo['content_hash']
    for asset in data['assets']:
        preview = asset['preview']
        assert preview['mode'] == 'synthetic_preview_only'
        assert set(preview['columns']).isdisjoint(preview['hidden_columns'])
        for row in preview['rows']:
            assert set(row) == set(preview['columns'])
            assert all(value in (False, 1200, 25600, '2025-01-01', '示例状态', '示例地区', '示例分类') for value in row.values())
    checks.append('public_guest_snapshot_and_simulated_query')
    _, before = call(f'/workspaces/{workspace_id}/documents/domain')
    smoke = call(f'/workspaces/{workspace_id}/documents/domain', {'code': 'guest_public_smoke', 'name': '访客编辑验收'}, csrf=csrf, expected=200)[1]
    assert smoke['name'] == '访客编辑验收'
    call(f"/workspaces/{workspace_id}/documents/domain/{smoke['id']}", {'code': 'guest_public_smoke', 'name': '访客编辑验收通过', 'revision': smoke['revision']}, csrf=csrf, method='PUT')
    assert any(row['id'] == smoke['id'] and row['name'] == '访客编辑验收通过' for row in call(f'/workspaces/{workspace_id}/documents/domain')[1])
    call(f"/workspaces/{workspace_id}/documents/domain/{smoke['id']}", csrf=csrf, method='DELETE', expected=200)
    assert len(before) == len(call(f'/workspaces/{workspace_id}/documents/domain')[1])
    checks.append('public_guest_workspace_create_edit_delete')
    assets = call(f'/workspaces/{workspace_id}/assets')[1]
    asset = next(row for row in assets if row.get('state') == 'active')
    sql = f'SELECT COUNT(*) AS row_count FROM "{asset["namespace"]}"."{asset["table_name"]}"'
    _, result = call(f'/workspaces/{workspace_id}/queries', {'datasource_id': asset['datasource_id'], 'sql': sql}, csrf=csrf, method='POST')
    row_count_index = result['columns'].index('row_count')
    assert result['row_count'] == 1 and int(result['rows'][0][row_count_index]) >= 0
    _, readonly = call(f'/workspaces/{workspace_id}/queries', {'datasource_id': asset['datasource_id'], 'sql': f'INSERT INTO "{asset["namespace"]}"."{asset["table_name"]}" DEFAULT VALUES'}, csrf=csrf, method='POST', expected=400)
    _, after_write_attempt = call(f'/workspaces/{workspace_id}/queries', {'datasource_id': asset['datasource_id'], 'sql': sql}, csrf=csrf, method='POST')
    assert after_write_attempt['rows'][0][row_count_index] == result['rows'][0][row_count_index]
    checks.append('public_guest_sql_reads_private_copy_and_rejects_writes')
    for method, path, body in [('GET', '/users', None), ('POST', '/workspaces', {'name':'访客越权创建'}), ('GET', f'/workspaces/3/overview', None),
                               ('POST', f'/workspaces/{workspace_id}/agent/runs/{run_id}/cancel', {}),
                               ('POST', f'/workspaces/3/documents/domain', {'code':'cross','name':'跨空间修改'})]:
        request_headers = {'Origin': base, 'Content-Type': 'application/json', **reminder_headers, 'X-CSRF-Token': csrf}
        request = urllib.request.Request(base + '/api' + path, method=method, headers=request_headers,
                                         data=json.dumps(body).encode() if body is not None else None)
        try:
            reply = opener.open(request, timeout=15)
        except urllib.error.HTTPError as exc:
            reply = exc
        assert reply.status == 403, (method, path, reply.status)
    checks.append('public_guest_cross_space_and_history_mutation_denied')
    for headers in ({'Origin': 'https://untrusted.example'}, {'Sec-Fetch-Site': 'cross-site'}):
        request = urllib.request.Request(base + '/api/guest/snapshot', headers={**reminder_headers, **headers})
        try:
            reply = opener.open(request, timeout=15)
        except urllib.error.HTTPError as exc:
            reply = exc
        assert reply.status == 403
        reply.close()
    checks.append('public_guest_cross_origin_read_denied')
    _, unavailable = call('/guest/status', expected=200)
    assert unavailable['available']
    call('/auth/logout', {}, expected=403)
    checks.append('public_missing_csrf_rejected')
    call('/auth/logout', {}, csrf, expected=200)
    call('/guest/snapshot', expected=401)
    checks.append('public_authenticated_logout')
    out = root / 'evidence/public-domain-acceptance.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({'url': base, 'passed': True, 'checks': checks}, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'url': base, 'passed': True, 'checks': checks}))


if __name__ == '__main__':
    main()
