# -*- coding: utf-8 -*-
"""업무비서의 글 정리를 준의 ChatGPT 요금제로 처리(설계 docs/156). OpenAI 공식 방식(Sign in with ChatGPT).
  python chatgpt_pc.py --login    브라우저에서 ChatGPT 로그인·허용(준이 직접, 처음 한 번)
  python chatgpt_pc.py --check    쓸 수 있는 모델과 짧은 물음 1개로 되는지 확인. 거래 내용은 안 보냄
  python chatgpt_pc.py --logout   연결 끊기(로그인 정보 지움)
  pythonw chatgpt_pc.py --work    업무비서 서버가 둔 일감을 가져가 묻고 답을 돌려줌(--install이 등록한 작업 예약이 켬)
  python chatgpt_pc.py --install  이 컴퓨터가 켜져 있는 동안 저절로 돌게 등록. 되돌리기 --uninstall
규칙(OpenAI 약관): 요청은 이 컴퓨터에서만 보내고, 로그인 정보는 이 컴퓨터에만 둠(윈도우 계정으로 잠가 저장). 서버·저장소·기록에 남기지 않음.
파이썬 기본 기능만 씀."""
import base64
import concurrent.futures
import contextlib
import hashlib
import hmac
import http.server
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
KEEP = os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~/.local/share'), 'AIBiseoChatGPT')   # 바탕화면 폴더와 따로(복사·동기화로 새지 않게)
AUTH = 'https://auth.openai.com'
API = 'https://api.openai.com/v1'
APP = 'AI Biseo'
PORTS = (1455, 1457, 1461)
PLAN = 'chatgpt.tokens.use.direct'
SCOPE = 'openid profile email offline_access resource.invoke ' + PLAN
DEAD = ('invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused')


class Stop(Exception):
    """준에게 보일 까닭. kind = login(다시 로그인) / quota(한도) / no(이 계정은 안 됨) / busy(잠시 뒤) / bad(요청 형식)"""
    def __init__(self, kind, msg):
        super().__init__(msg)
        self.kind = kind


# ---- 로그인 정보: 윈도우 계정으로 잠가 이 컴퓨터에만 ----
def seal(data, back=False):
    if os.name != 'nt':
        return data
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [('n', wintypes.DWORD), ('p', ctypes.POINTER(ctypes.c_char))]
    buf = ctypes.create_string_buffer(data, len(data))
    src, out = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    fn = crypt.CryptUnprotectData if back else crypt.CryptProtectData
    if not fn(ctypes.byref(src), None, None, None, None, 1, ctypes.byref(out)):
        raise OSError(f'윈도우 잠금 실패 {ctypes.get_last_error()}')
    try:
        return ctypes.string_at(out.p, out.n)
    finally:
        free = ctypes.WinDLL('kernel32').LocalFree
        free.argtypes = [ctypes.c_void_p]
        free(ctypes.cast(out.p, ctypes.c_void_p))


def load():
    try:
        with open(os.path.join(KEEP, 'login.dat'), 'rb') as f:
            return json.loads(seal(f.read(), True))
    except FileNotFoundError:
        return {}


def save(d):
    os.makedirs(KEEP, mode=0o700, exist_ok=True)
    p = os.path.join(KEEP, 'login.dat')
    fd = os.open(p + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(seal(json.dumps(d).encode()))
    os.replace(p + '.new', p)


@contextlib.contextmanager
def only_one(name, wait=30):
    """두 프로그램이 로그인 정보를 동시에 새로 받지 않게(새로 받으면 옛것은 못 씀)"""
    os.makedirs(KEEP, mode=0o700, exist_ok=True)
    f, end = open(os.path.join(KEEP, name + '.lock'), 'a+'), time.time() + wait
    try:
        while True:
            try:
                f.seek(0)
                if os.name == 'nt':
                    import msvcrt
                    msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.time() >= end:
                    raise Stop('busy', '다른 창에서 이미 실행 중입니다') from None
                time.sleep(0.3)
        yield
    finally:
        f.close()


# ---- 통신 ----
def call(url, form=None, body=None, token=None, timeout=30):
    """응답(열린 채). 실패는 HTTPError 그대로"""
    h = {'User-Agent': 'ai-biseo-pc/1'}
    data = None
    if form is not None:
        data, h['Content-Type'] = urllib.parse.urlencode(form).encode(), 'application/x-www-form-urlencoded'
    if body is not None:
        data, h['Content-Type'] = json.dumps(body).encode(), 'application/json'
    if token:
        h['Authorization'] = 'Bearer ' + token
    return urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h), timeout=timeout)


def err_of(e):
    """(코드, 글). 모르는 모양이면 상태 번호와 앞부분만"""
    try:
        raw = e.read().decode('utf-8', 'replace')
    except OSError:
        raw = ''
    try:
        d = json.loads(raw)
    except ValueError:
        return '', raw[:200]
    x = d.get('error') if isinstance(d, dict) else None
    if isinstance(x, dict):
        return str(x.get('code') or ''), str(x.get('message') or '')[:200]
    if isinstance(x, str):
        return x, str(d.get('error_description') or '')[:200]
    return '', str(d.get('detail') if isinstance(d, dict) and d.get('detail') else raw)[:200]


def stop_of(status, code, msg):
    tail = f' ({status} {code or msg})'.replace(' )', ')')
    if code == 'subscription_sharing_usage_limit_exceeded' or status == 429:
        return Stop('quota', 'ChatGPT 사용 한도에 닿았습니다' + tail)
    if code == 'subscription_sharing_user_not_eligible':
        return Stop('no', '이 ChatGPT 계정으로는 쓸 수 없습니다' + tail)
    if status == 401:
        return Stop('login', 'ChatGPT에 다시 로그인해야 합니다' + tail)
    if status == 403:
        return Stop('no', 'OpenAI가 허용하지 않았습니다' + tail)
    if status in (400, 404, 422):
        return Stop('bad', '요청 형식을 OpenAI가 받지 않았습니다' + tail + (' ' + msg if code else ''))
    return Stop('busy', 'OpenAI가 잠시 응답하지 않습니다' + tail)


# ---- 로그인 ----
def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def same(a, b):
    return hmac.compare_digest(str(a or '').encode(), str(b).encode())


def claims(id_token):
    p = id_token.split('.')[1]
    return json.loads(base64.urlsafe_b64decode(p + '=' * (-len(p) % 4)))


def check_id(id_token, client, nonce, now=time.time):
    """토큰을 OpenAI 주소(TLS)에서 바로 받았으므로 내용만 확인(OIDC 3.1.3.7)"""
    c = claims(id_token)
    aud = c.get('aud')
    if c.get('iss', '').rstrip('/') != AUTH or client not in (aud if isinstance(aud, list) else [aud]) or c.get('exp', 0) < now() - 60 \
            or not same(c.get('nonce'), nonce) or not c.get('sub'):
        raise Stop('login', '로그인 확인 정보가 맞지 않아 저장하지 않았습니다')
    return c


def wait_back(srv, secs=300):
    """브라우저가 돌아올 때까지. 주소의 물음 부분만 dict로"""
    srv.got, end = None, time.time() + secs
    srv.timeout = 1
    while srv.got is None and time.time() < end:
        srv.handle_request()
    if srv.got is None:
        raise Stop('login', '5분 안에 로그인이 끝나지 않았습니다. 다시 실행해 주세요')
    return srv.got


class Back(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        ok = u.path == '/auth/callback' and same(q.get('state'), self.server.state)
        text = '이 창을 닫고 프로그램 창을 확인해 주세요.' if ok else '업무비서 로그인 주소가 아닙니다.'
        out = f'<!doctype html><meta charset="utf-8"><title>업무비서</title><p style="font:20px sans-serif;margin:40px">{text}</p>'.encode()
        self.send_response(200 if ok else 404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(out)))
        self.end_headers()
        self.wfile.write(out)
        if ok:
            self.server.got = q

    def log_message(self, *a):   # 주소에 코드가 있어 화면에 안 남김
        pass


def listen(state):
    for p in PORTS:
        try:
            s = http.server.HTTPServer(('127.0.0.1', p), Back)
            s.state = state
            return s
        except OSError:
            continue
    raise Stop('busy', '로그인에 쓸 자리(포트)가 모두 사용 중입니다')


def login(show=webbrowser.open, wait=wait_back):
    old = load()
    host = old.get('host') or 'urn:uuid:' + str(uuid.uuid4())
    if not old.get('host'):
        save({**old, 'host': host})
    known = old.get('client')
    state, nonce, ver = secrets.token_urlsafe(32), secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    srv = listen(state)
    try:
        back = f'http://127.0.0.1:{srv.server_port}/auth/callback'
        q = {'client_id': known or 'dynamic_agent_client', 'ext_agent_host_id': host, 'response_type': 'code', 'redirect_uri': back, 'scope': SCOPE, 'resource': API,
             'state': state, 'nonce': nonce, 'code_challenge_method': 'S256', 'code_challenge': b64(hashlib.sha256(ver.encode()).digest())}
        if not known:
            q['agent_name_hint'] = APP
        url = AUTH + '/api/accounts/authorize?' + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)
        print('브라우저에서 ChatGPT에 로그인하고 허용을 눌러 주세요. 창이 안 열리면 아래 주소를 여세요.\n' + url, flush=True)
        show(url)
        got = wait(srv)
    finally:
        srv.server_close()
    if got.get('error') or not got.get('code'):
        raise Stop('login', '허용하지 않아 연결하지 않았습니다' if got.get('error') == 'access_denied' else f"로그인이 끝나지 않았습니다 ({got.get('error', '코드 없음')})")
    client = got.get('client_id') or known
    if not client or client == 'dynamic_agent_client' or (known and client != known):
        raise Stop('login', '연결 번호가 맞지 않아 저장하지 않았습니다')
    save({**old, 'host': host, 'client': client})
    try:
        with call(AUTH + '/api/accounts/oauth/token', form={'grant_type': 'authorization_code', 'client_id': client, 'code': got['code'], 'code_verifier': ver, 'redirect_uri': back, 'resource': API}) as r:
            t = json.loads(r.read())
    except urllib.error.HTTPError as e:
        code, msg = err_of(e)
        raise Stop('login', f'로그인 정보를 받지 못했습니다 ({e.code} {code or msg})') from None
    c = check_id(t.get('id_token', ''), client, nonce)
    scope = (t.get('scope') or got.get('scope') or '').split()
    if PLAN not in scope:
        raise Stop('no', '로그인은 됐지만 요금제 사용이 허용되지 않았습니다. 다시 실행해 사용 허용을 켜 주세요')
    with only_one('token'):
        save({'host': host, 'client': client, 'sub': c['sub'], 'access': t['access_token'], 'refresh': t.get('refresh_token'), 'exp': time.time() + float(t.get('expires_in') or 3600), 'scope': scope})
    say('로그인했습니다. 정보는 이 컴퓨터에만 잠가서 저장했습니다.')


def token(force=False):
    """쓸 수 있는 열쇠. 5분 안에 끝나면 새로 받음"""
    with only_one('token'):
        d = load()
        if not d.get('access'):
            raise Stop('login', 'ChatGPT 로그인이 필요합니다')
        if not force and d['exp'] - time.time() > 300:
            return d['access']
        if not d.get('refresh'):
            raise Stop('login', 'ChatGPT에 다시 로그인해야 합니다')
        try:
            with call(AUTH + '/api/accounts/oauth/token', form={'grant_type': 'refresh_token', 'client_id': d['client'], 'refresh_token': d['refresh'], 'resource': API}) as r:
                t = json.loads(r.read())
        except urllib.error.HTTPError as e:
            code, msg = err_of(e)
            if code in DEAD:
                save({k: d[k] for k in ('host', 'client', 'sub') if k in d})
                raise Stop('login', f'ChatGPT에 다시 로그인해야 합니다 ({code})') from None
            raise Stop('busy', f'로그인 정보를 새로 받지 못했습니다 ({e.code} {code or msg})') from None
        except OSError as e:
            raise Stop('busy', f'인터넷 연결을 확인해 주세요 ({e})') from None
        save({**d, 'access': t['access_token'], 'refresh': t.get('refresh_token') or d['refresh'], 'exp': time.time() + float(t.get('expires_in') or 3600)})
        return t['access_token']


def logout():
    d = load()
    sure = not d.get('refresh')
    if d.get('refresh'):
        try:
            with call(AUTH + '/.well-known/openid-configuration') as r:
                url = json.loads(r.read())['revocation_endpoint']
            if not url.startswith(AUTH + '/'):
                raise ValueError(url)
            call(url, form={'token': d['refresh'], 'token_type_hint': 'refresh_token', 'client_id': d['client']}).close()
            sure = True
        except (OSError, ValueError, KeyError):
            pass
    save({k: d[k] for k in ('host', 'client') if k in d})
    print('연결을 끊었습니다.' if sure else '이 컴퓨터의 로그인 정보는 지웠습니다. ChatGPT 설정에서도 AI Biseo 연결을 끊어 주세요.')


# ---- 물어보기 ----
def models(tok):
    try:
        with call(API + '/models', token=tok) as r:
            d = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise stop_of(e.code, *err_of(e)) from None
    except OSError as e:
        raise Stop('busy', f'인터넷 연결을 확인해 주세요 ({e})') from None
    return d


def strict_ok(s):
    """엄격 형식에 맞는 틀인지: 모든 묶음에 additionalProperties false, 모든 칸이 required"""
    if isinstance(s, list):
        return all(strict_ok(x) for x in s)
    if not isinstance(s, dict):
        return True
    if isinstance(s.get('properties'), dict) and (s.get('additionalProperties') is not False or set(s.get('required') or []) != set(s['properties'])):
        return False
    return all(strict_ok(v) for v in s.values())


def events(lines):
    """흘러오는 답(SSE)을 하나씩"""
    buf = []
    for raw in lines:
        s = raw.decode('utf-8', 'replace').rstrip('\r\n')
        if s.startswith('data:'):
            buf.append(s[5:].lstrip(' '))
        elif not s and buf:
            x, buf = '\n'.join(buf), []
            if x != '[DONE]':
                yield json.loads(x)


def ask(tok, model, system, user, schema=None, name='answer', effort='low', limit=45, clock=time.time):
    """(답 글, 쓴 양). response.completed까지 와야 성공"""
    body = {'model': model, 'instructions': system, 'input': [{'role': 'user', 'content': [{'type': 'input_text', 'text': user}]}], 'store': False, 'stream': True}
    if effort:
        body['reasoning'] = {'effort': effort}
    if schema:
        body['text'] = {'format': {'type': 'json_schema', 'name': name, 'schema': schema, 'strict': strict_ok(schema)}}
    end, parts = clock() + limit, []
    try:
        with call(API + '/responses', body=body, token=tok, timeout=limit) as r:
            for ev in events(r):
                k = ev.get('type')
                if k == 'response.output_text.delta':
                    parts.append(ev.get('delta') or '')
                elif k == 'response.completed':
                    res = ev.get('response') or {}
                    text = ''.join(c.get('text') or '' for o in res.get('output') or [] if o.get('type') == 'message' for c in o.get('content') or [] if c.get('type') == 'output_text')
                    text = text or ''.join(parts)
                    if not text:
                        raise Stop('bad', '답이 비었습니다')
                    return text, res.get('usage') or {}
                elif k in ('response.failed', 'error'):
                    x = (ev.get('response') or {}).get('error') or ev.get('error') or ev
                    code = str(x.get('code') or '')
                    raise stop_of(401 if code == 'subscription_sharing_invalid_user' else 503, code, str(x.get('message') or '')[:200])
                elif k == 'response.incomplete':
                    raise Stop('bad', '답이 중간에 잘렸습니다')
                if clock() > end:
                    raise Stop('busy', f'{limit}초 안에 답이 오지 않았습니다')
    except urllib.error.HTTPError as e:
        raise stop_of(e.code, *err_of(e)) from None
    except (OSError, ValueError) as e:
        raise Stop('busy', f'연결이 끊겼습니다 ({type(e).__name__})') from None
    raise Stop('busy', '답이 끝나기 전에 연결이 끊겼습니다')


def names(d):
    """모델 목록에서 이름만. 화면에 보이지 않게 표시된 것은 뺌"""
    rows = d.get('data') or d.get('models') or [] if isinstance(d, dict) else []
    return [str(m.get('id') or m.get('slug')) for m in rows if isinstance(m, dict) and (m.get('id') or m.get('slug')) and m.get('visibility') not in ('hide', 'hidden', 'none')]


def say(line):
    """화면과 기록에 같이. 로그인 정보·물은 글·답은 안 적음"""
    print(line, flush=True)
    d = os.path.join(HERE, '기록')
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, time.strftime('%Y%m') + '.txt'), 'a', encoding='utf-8') as f:
        f.write(time.strftime('%m/%d %H:%M ') + line + '\n')


def check(model=None):
    tok = token()
    ms = names(models(tok))
    say('쓸 수 있는 모델: ' + (', '.join(ms) or '목록이 비었음'))
    use = [model] if model else ms
    if not use:
        raise Stop('no', '쓸 수 있는 모델이 없습니다')
    schema = {'type': 'object', 'additionalProperties': False, 'required': ['answer'], 'properties': {'answer': {'type': 'integer'}}}
    good = 0
    for m in use:
        t0 = time.time()
        try:
            text, used = ask(tok, m, 'JSON으로만 답한다.', '17 더하기 25는?', schema)
            ok = json.loads(text).get('answer') == 42
            good += ok
            say(f"{m}: {'됨' if ok else '답이 틀림 ' + text[:80]} · {time.time() - t0:.1f}초 · 사용량 {used.get('total_tokens', '?')}")
        except Stop as e:
            say(f'{m}: 안 됨 · {e}')
            if e.kind in ('login', 'quota'):
                break
    return 0 if good else 1


# ---- 일하기 ----
MODEL, SAME = 'gpt-6-luna', 3   # 서버가 모델을 안 적었을 때 / 한꺼번에 묻는 수
REST = {'login': 60, 'no': 3600, 'quota': 1800}   # 못 하는 상태를 다시 확인할 때까지(초)
TASK = '업무비서_ChatGPT'


def server():
    """(주소, 열쇠, 연결 코드). 출고증프로그램 설정에서 읽기만 함"""
    with open(os.path.join(HERE, 'chatgpt_pc.json'), encoding='utf-8-sig') as f:
        path = json.load(f)['config']
    with open(os.path.join(HERE, path), encoding='utf-8-sig') as f:
        c = json.load(f)
    return c['supabase_url'].rstrip('/'), c['anon_key'], c['device_token']


def rpc(srv, name, body):
    url, key, code = srv
    req = urllib.request.Request(f'{url}/rest/v1/rpc/{name}', data=json.dumps({'p_token': code, **body}).encode(),
                                 headers={'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'User-Agent': 'ai-biseo-pc/1'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read() or b'null')


def one_job(srv, job, box):
    """일감 1개. box = {'state', 'until'} 못 하는 상태를 함께 적음"""
    t0 = time.time()
    limit = min(max(int(job.get('limit') or 37), 5), 120)
    model = job.get('model') or MODEL
    try:
        try:
            text, used = ask(token(), model, job['system'], job['user'], job.get('schema'), job.get('name') or 'answer', limit=limit)
        except Stop as e:
            if e.kind != 'login':
                raise
            text, used = ask(token(True), model, job['system'], job['user'], job.get('schema'), job.get('name') or 'answer', limit=max(5, limit - int(time.time() - t0)))   # 열쇠가 먼저 끝난 것일 수 있어 한 번만 새로 받음
        res, line = {'text': text, 'model': model, 'use': {k: used.get(k) for k in ('input_tokens', 'output_tokens')}}, f"됨 · {used.get('total_tokens', '?')}"
    except Stop as e:
        res, line = {'kind': e.kind}, f'안 됨 · {e}'
        if e.kind in REST:
            box.update(state=e.kind, until=time.time() + REST[e.kind])
    except Exception as e:   # 뜻밖의 오류도 서버가 기다리지 않게 알림
        res, line = {'kind': 'busy'}, f'안 됨 · {type(e).__name__}'
    try:
        kept = rpc(srv, 'gpt_done_pc', {'p_id': job['id'], 'p_res': res})
    except (OSError, ValueError) as e:
        kept = None
        line += f' · 돌려주지 못함({type(e).__name__})'
    say(f"{job.get('name') or '-'} {model} {time.time() - t0:.1f}초 {line}" + ('' if kept or kept is None else ' · 늦어서 안 받음'))


def work(secs=None, srv=None, sleep=time.sleep, pool=None):
    srv = srv or server()
    pool = pool or concurrent.futures.ThreadPoolExecutor(SAME)
    box, going, end, bad = {'state': 'ok', 'until': 0}, set(), time.time() + secs if secs else None, 0
    if not load().get('access'):
        box.update(state='login', until=time.time() + REST['login'])
    say('시작')
    while not end or time.time() < end:
        if box['state'] != 'ok' and time.time() >= box['until']:
            box.update(state='ok' if load().get('access') else 'login', until=time.time() + REST['login'])
        going = {f for f in going if not f.done()}
        if len(going) >= SAME:
            concurrent.futures.wait(going, timeout=2, return_when=concurrent.futures.FIRST_COMPLETED)
            continue
        try:
            r = rpc(srv, 'gpt_take_pc', {'p_state': box['state']})
            bad = 0
        except (OSError, ValueError) as e:
            bad += 1
            if bad in (1, 20):
                say(f'서버에 닿지 않음({type(e).__name__} {getattr(e, "code", "")})')
            sleep(min(5 * bad, 60))
            continue
        if r.get('job'):
            going.add(pool.submit(one_job, srv, r['job'], box))
            continue
        sleep(r.get('wait') or 30)
    concurrent.futures.wait(going)
    return 0


XML = """<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><TimeTrigger><StartBoundary>2026-01-01T00:00:00</StartBoundary><Repetition><Interval>PT5M</Interval></Repetition></TimeTrigger></Triggers>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
<Actions><Exec><Command>{exe}</Command><Arguments>"{me}" --work</Arguments><WorkingDirectory>{here}</WorkingDirectory></Exec></Actions>
</Task>"""


def install(off=False):
    """작업 예약: 5분마다 켜져 있는지 보고 없으면 켬. 이미 돌면 그대로"""
    import subprocess
    from xml.sax.saxutils import escape
    if off:
        subprocess.run(['schtasks', '/End', '/TN', TASK], capture_output=True)
        r = subprocess.run(['schtasks', '/Delete', '/TN', TASK, '/F'], capture_output=True)
    else:
        server()   # 설정을 못 읽으면 여기서 멈춤
        exe = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
        p = os.path.join(KEEP, 'task.xml')
        os.makedirs(KEEP, exist_ok=True)
        with open(p, 'w', encoding='utf-16') as f:
            f.write(XML.format(exe=escape(exe if os.path.exists(exe) else sys.executable), me=escape(os.path.abspath(__file__)), here=escape(HERE)))
        r = subprocess.run(['schtasks', '/Create', '/TN', TASK, '/XML', p, '/F'], capture_output=True)
        if not r.returncode:
            r = subprocess.run(['schtasks', '/Run', '/TN', TASK], capture_output=True)
        os.remove(p)
    say(('등록을 지웠습니다' if off else '등록했습니다. 컴퓨터가 켜져 있는 동안 저절로 돕니다') if not r.returncode else '작업 예약 실패: ' + (r.stderr or b'').decode('mbcs' if os.name == 'nt' else 'utf-8', 'replace').strip())
    return r.returncode


def main(a):
    try:
        if a[:1] == ['--login']:
            login()
            return check()
        if a[:1] == ['--check'] and len(a) <= 2:
            return check(*a[1:])
        if a[:1] == ['--work'] and len(a) <= 2:
            with only_one('work', 0):
                return work(int(a[1]) if len(a) == 2 else None)
        if a in (['--install'], ['--uninstall']):
            return install(a == ['--uninstall'])
        if a == ['--logout']:
            logout()
            return 0
        print(__doc__)
        return 2
    except Stop as e:
        say(str(e))
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
