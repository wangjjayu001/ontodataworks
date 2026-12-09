"""Verify local HTTPS, redirects and cookie/CSRF without changing business data."""
import argparse
import http.cookiejar
import json
from pathlib import Path
import ssl
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    root = parser.parse_args().root
    checks = []

    def check(name, success):
        assert success, name
        checks.append({'name': name, 'passed': True})
        print('PASS ' + name, flush=True)

    context = ssl.create_default_context(cafile=str(root / 'local/tls/root-ca.crt'))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=context))
    for host in ('localhost', '127.0.0.1'):
        with opener.open('https://' + host + '/api/health', timeout=10) as reply:
            check('verified_tls_health_' + host, reply.status == 200 and json.load(reply)['status'] == 'ok')
    redirects = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        redirects.open('http://127.0.0.1:19090/?workspace=3', timeout=10)
        raise AssertionError('HTTP must redirect')
    except urllib.error.HTTPError as exc:
        check('http_308_preserves_query', exc.code == 308 and exc.headers['Location'] == 'https://127.0.0.1/?workspace=3')

    jar = http.cookiejar.CookieJar()
    opener.add_handler(urllib.request.HTTPCookieProcessor(jar))

    def call(path, body=None, csrf=None, origin='https://localhost', expected=200):
        headers = {'Origin': origin, 'Content-Type': 'application/json'}
        if csrf:
            headers['X-CSRF-Token'] = csrf
        request = urllib.request.Request('https://localhost/api' + path, headers=headers,
                                         data=json.dumps(body).encode() if body is not None else None)
        try:
            response = opener.open(request, timeout=20)
        except urllib.error.HTTPError as exc:
            response = exc
        assert response.status == expected, (path, response.status)
        return response, json.load(response)

    credentials = json.loads((root / 'local/credentials.json').read_text('utf-8-sig'))
    reply, login = call('/auth/login', {'username': credentials['admin_username'], 'password': credentials['admin_password']})
    del credentials
    csrf = login['csrf']
    cookie = reply.headers['Set-Cookie'].lower()
    check('secure_session_cookie', all(item in cookie for item in ('secure', 'httponly', 'samesite=strict')))
    try:
        _, me = call('/auth/me')
        check('https_authenticated_session', bool(me['workspaces']))
        wid = me['workspaces'][0]['id']
        _, models = call(f'/workspaces/{wid}/agent/models')
        check('https_model_directory', bool(models['data']['models']))
        call('/auth/logout', {}, expected=403)
        check('missing_csrf_rejected', True)
        call('/auth/logout', {}, csrf=csrf, origin='https://example.invalid', expected=403)
        check('foreign_origin_rejected', True)
    finally:
        call('/auth/logout', {}, csrf=csrf)
    check('https_csrf_logout', True)
    out = root / 'evidence/local-https-acceptance.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({'passed': True, 'checks': checks}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
