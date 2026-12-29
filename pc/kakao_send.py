# -*- coding: utf-8 -*-
"""업무비서 [카톡 전송]을 컴퓨터 카카오톡으로 보냄(설계 docs/145). 업무비서 화면이 biseo-kakao:<표 번호>로 이 프로그램을 켬.
  pythonw kakao_send.py biseo-kakao:<표>   글을 서버에서 한 번 받아 정해진 방에 넣고 Enter를 한 번 누름
  python  kakao_send.py --install          이 컴퓨터에 주소(biseo-kakao:) 등록. 되돌리기 --uninstall
  python  kakao_send.py --check "방 이름"   방을 찾아 열고 입력칸이 있는지만 봄. 글은 넣지도 보내지도 않음
주소에는 표 번호만 옴. 글·방 이름은 이미 승인된 연결 코드로 서버에서만 받으므로 다른 웹이 이 주소를 불러도 글을 보낼 수 없음.
방 창의 제목이 똑같고 입력칸이 비어 있을 때만 넣음. 결과를 모르면 '모름'으로 알림. 글 내용은 기록에 남기지 않음"""
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEME, PROC = 'biseo-kakao', 'kakaotalk.exe'
INPUT, HOLDER = ('RICHEDIT50W', 'RichEdit20W'), ('', '메시지 입력', '메시지를 입력하세요')
OPEN_WAIT, SENT_WAIT = 6, 8


class Stop(Exception):
    """전송하지 않고 끝냄. 글 = 준에게 보일 이유"""


def flat(t):
    return re.sub(r'\s+', ' ', str(t or '')).strip()


def body(t):
    return re.sub(r'\s+', '', str(t or ''))


def ticket(arg):
    m = re.fullmatch(SCHEME + r':(?://)?([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})/?', str(arg or '').strip())
    return m and m[1].lower()


# ---- 카톡 창 다루기. w = 창 도구(진짜는 Win, 시험은 가짜) ----
def rooms(w, room):
    """열려 있는 그 방 창 [(창, 입력칸)]"""
    out = []
    for h in w.tops():
        if w.shown(h) and flat(w.title(h)) == flat(room):
            box = [k for k in w.kids(h) if w.cls(k) in INPUT and not w.readonly(k)]
            if len(box) == 1:
                out.append((h, box[0]))
    return out


def one_room(w, room):
    got = rooms(w, room)
    if len(got) > 1:
        raise Stop(f'「{room}」 이름의 카톡 창이 여러 개라 전송하지 않았습니다')
    return got[0] if got else None


def open_room(w, room):
    """방 창이 없으면 채팅 목록의 찾기 칸으로 엶. 제목이 똑같지 않으면 쓰지 않음(준이 연 창일 수 있어 닫지도 않음)"""
    got = one_room(w, room)
    if got:
        return got
    main = next((h for h in w.tops() if flat(w.title(h)) == '카카오톡' and any(w.title(k).startswith('OnlineMainView') for k in w.kids(h))), None)
    if not main:
        raise Stop('컴퓨터 카카오톡이 켜져 있지 않거나 로그인되어 있지 않습니다')
    kids = w.kids(main)
    if any(w.title(k).startswith('LockModeView') and w.styled(k) for k in kids):
        raise Stop('컴퓨터 카카오톡이 잠겨 있습니다. 잠금을 풀고 다시 눌러 주세요')
    view = next((k for k in kids if w.title(k).startswith('ChatRoomListView')), None)
    find = next((k for k in w.kids(view) if w.cls(k) == 'Edit'), None) if view else None
    if not find:
        raise Stop(f'컴퓨터 카카오톡에서 「{room}」 방을 열어 둔 뒤 다시 눌러 주세요')
    was = w.text(find)
    try:
        w.settext(find, room)
        w.sleep(1.2)
        w.enter(find)
        end = w.now() + OPEN_WAIT
        while w.now() < end:
            w.sleep(0.3)
            got = one_room(w, room)
            if got:
                return got
    finally:
        w.settext(find, was)
    raise Stop(f'컴퓨터 카카오톡에서 「{room}」 방을 찾지 못했습니다. 그 방을 열어 둔 뒤 다시 눌러 주세요')


def deliver(w, room, text):
    """(결과, 안내). sent = 입력칸이 비워짐까지 봄. Enter는 한 번뿐"""
    if not flat(room) or not flat(text):
        return 'fail', '글이나 방 이름이 비어 있습니다'
    try:
        if not w.tops():
            raise Stop('컴퓨터 카카오톡이 켜져 있지 않습니다')
        h, box = open_room(w, room)
        if flat(w.text(box)) not in HOLDER:
            raise Stop('입력칸에 쓰던 글이 있어 전송하지 않았습니다. 지우고 다시 눌러 주세요')
        w.put(box, text.replace('\r\n', '\n').replace('\n', '\r\n'))
        w.sleep(0.4)
        if body(w.text(box)) != body(text) or one_room(w, room) != (h, box):
            if body(w.text(box)) == body(text):
                w.put(box, '')
            raise Stop('카톡방에 글이 그대로 들어가지 않아 전송하지 않았습니다. 카톡방을 봐 주세요')
    except Stop as e:
        return 'fail', str(e)
    w.enter(box)
    end = w.now() + SENT_WAIT
    left = None
    while w.now() < end:
        w.sleep(0.3)
        if not w.alive(box):
            return 'unsure', '카톡방 창이 닫혀 전송됐는지 확인하지 못했습니다'
        left = w.text(box)
        if flat(left) in HOLDER:
            return 'sent', f'「{room}」 방에 전송했습니다'
    if left is not None and body(left) == body(text):
        if len(re.findall(r'\r\n|\r|\n', left)) > len(re.findall(r'\r\n|\r|\n', text)):
            return 'fail', '카톡이 Enter를 줄바꿈으로 받아 전송되지 않았습니다. 카톡방에서 [전송]을 눌러 주세요'
        return 'fail', '글이 카톡방 입력칸에 남아 있습니다. 카톡에서 직접 전송해 주세요'
    return 'unsure', '전송됐는지 확인하지 못했습니다. 카톡방을 봐 주세요'


# ---- 윈도우 ----
class Win:
    """창 글자·키는 그 창에만 보냄(마우스·화면 앞뒤는 안 건드림). 답 없는 창은 5초 뒤 포기"""
    def __init__(self, proc=PROC):
        import ctypes
        from ctypes import wintypes as t
        self.c, self.proc = ctypes, proc
        self.u, self.k = ctypes.WinDLL('user32', use_last_error=True), ctypes.WinDLL('kernel32', use_last_error=True)
        self.PROC = ctypes.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)
        u, k, P = self.u, self.k, ctypes.POINTER
        for f, a, r in ((u.EnumWindows, [self.PROC, t.LPARAM], t.BOOL), (u.EnumChildWindows, [t.HWND, self.PROC, t.LPARAM], t.BOOL),
                        (u.GetClassNameW, [t.HWND, t.LPWSTR, ctypes.c_int], ctypes.c_int), (u.GetWindowTextW, [t.HWND, t.LPWSTR, ctypes.c_int], ctypes.c_int),
                        (u.IsWindowVisible, [t.HWND], t.BOOL), (u.IsWindow, [t.HWND], t.BOOL), (u.GetWindowLongW, [t.HWND, ctypes.c_int], t.LONG),
                        (u.GetWindowThreadProcessId, [t.HWND, P(t.DWORD)], t.DWORD), (u.PostMessageW, [t.HWND, t.UINT, t.WPARAM, t.LPARAM], t.BOOL),
                        (u.SendMessageTimeoutW, [t.HWND, t.UINT, t.WPARAM, ctypes.c_void_p, t.UINT, t.UINT, P(ctypes.c_size_t)], ctypes.c_ssize_t),
                        (k.OpenProcess, [t.DWORD, t.BOOL, t.DWORD], t.HANDLE), (k.CloseHandle, [t.HANDLE], t.BOOL),
                        (k.QueryFullProcessImageNameW, [t.HANDLE, t.DWORD, t.LPWSTR, P(t.DWORD)], t.BOOL)):
            f.argtypes, f.restype = a, r
        self.names, self.DWORD = {}, t.DWORD

    now, sleep = staticmethod(time.monotonic), staticmethod(time.sleep)

    def _enum(self, f, *a):
        out = []
        f(*a, self.PROC(lambda h, _: out.append(h) or True), 0)
        return out

    def _exe(self, h):
        pid = self.DWORD()
        self.u.GetWindowThreadProcessId(h, self.c.byref(pid))
        if pid.value not in self.names:
            p, b, n = self.k.OpenProcess(0x1000, False, pid.value), self.c.create_unicode_buffer(1024), self.DWORD(1024)
            ok = p and self.k.QueryFullProcessImageNameW(p, 0, b, self.c.byref(n))
            if p:
                self.k.CloseHandle(p)
            self.names[pid.value] = os.path.basename(b.value).lower() if ok else ''
        return self.names[pid.value]

    def tops(self):
        return [h for h in self._enum(self.u.EnumWindows) if self._exe(h) == self.proc]

    def kids(self, h):
        return self._enum(self.u.EnumChildWindows, h)

    def cls(self, h):
        b = self.c.create_unicode_buffer(256)
        self.u.GetClassNameW(h, b, 256)
        return b.value

    def title(self, h):
        b = self.c.create_unicode_buffer(512)
        self.u.GetWindowTextW(h, b, 512)
        return b.value

    def shown(self, h):
        return bool(self.u.IsWindowVisible(h))

    def styled(self, h):
        return bool(self.u.GetWindowLongW(h, -16) & 0x10000000)

    def readonly(self, h):
        return bool(self.u.GetWindowLongW(h, -16) & 0x800)

    def alive(self, h):
        return bool(self.u.IsWindow(h))

    def _send(self, h, msg, wp, lp):
        r = self.c.c_size_t()
        if not self.u.SendMessageTimeoutW(h, msg, wp, lp, 2, 5000, self.c.byref(r)):
            raise Stop('컴퓨터 카카오톡이 응답하지 않습니다. 카톡방을 확인해 주세요')
        return r.value

    def text(self, h):
        n = self._send(h, 0x0E, 0, None) + 1
        b = self.c.create_unicode_buffer(n + 1)
        self._send(h, 0x0D, n + 1, self.c.cast(b, self.c.c_void_p))
        return b.value

    def settext(self, h, s):
        self._send(h, 0x0C, 0, self.c.cast(self.c.c_wchar_p(s), self.c.c_void_p))

    def put(self, h, s):
        """입력칸 글을 통째로 바꿔 넣음. WM_SETTEXT로 넣으면 글은 보여도 카톡 [전송]이 안 켜져 Enter가 먹지 않음(12/30 실제 확인)"""
        self._send(h, 0xB1, 0, -1)
        self._send(h, 0xC2, 1, self.c.cast(self.c.c_wchar_p(s), self.c.c_void_p))

    def enter(self, h):
        self.u.PostMessageW(h, 0x100, 0x0D, 0x001C0001)
        self.u.PostMessageW(h, 0x101, 0x0D, 0xC01C0001 - (1 << 32))


# ---- 서버·기록 ----
def config():
    with open(os.path.join(HERE, 'kakao_send.json'), encoding='utf-8-sig') as f:
        path = json.load(f)['config']
    with open(os.path.join(HERE, path), encoding='utf-8-sig') as f:
        return json.load(f)


def rpc(cfg, name, args, tries=1):
    req = urllib.request.Request(cfg['supabase_url'].rstrip('/') + '/rest/v1/rpc/' + name, data=json.dumps({'p_token': cfg['device_token'], **args}).encode(),
                                 headers={'apikey': cfg['anon_key'], 'Authorization': 'Bearer ' + cfg['anon_key'], 'Content-Type': 'application/json'}, method='POST')
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return json.loads(r.read().decode() or 'null')
        except urllib.error.HTTPError as e:
            raise RuntimeError(f'서버 {e.code}') from None
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(2)


def log(line):
    try:
        d = os.path.join(HERE, '기록')
        os.makedirs(d, exist_ok=True)
        now = dt.datetime.now()
        with open(os.path.join(d, now.strftime('%Y%m') + '.txt'), 'a', encoding='utf-8') as f:
            f.write(now.strftime('%m/%d %H:%M:%S ') + line + '\n')
    except OSError:
        pass


def tell(msg):
    if os.name == 'nt':
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, msg, '업무비서 카톡 전송', 0x40 | 0x40000)


def lock(wait=40):
    """두 글이 같은 입력칸에 섞이지 않게 하나씩. 꺼지면 저절로 풀림"""
    f, end = open(os.path.join(HERE, '실행중.lock'), 'a+'), time.monotonic() + wait
    while True:
        try:
            f.seek(0)
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return f
        except OSError:
            if time.monotonic() > end:
                f.close()
                return None
            time.sleep(0.3)


def run(arg, w=None, call=rpc, cfg=None, say=tell):
    tid = ticket(arg)
    if not tid:
        log('잘못된 주소라 하지 않음')
        return 2
    held = lock()
    if not held:
        say('앞의 카톡 전송이 끝나지 않아 보내지 않았습니다. 잠시 뒤 다시 눌러 주세요')
        return 1
    try:
        try:
            cfg = cfg or config()
            job = call(cfg, 'kakao_take_pc', {'p_id': tid})
        except Exception as e:   # 글을 받지 못함 = 전송 안 됨
            log(f'표 받기 실패: {type(e).__name__} {e}'[:200])
            say('서버에서 글을 받지 못해 보내지 않았습니다. 인터넷을 확인하고 다시 눌러 주세요')
            return 1
        if not job or not job.get('ok'):
            log('이미 썼거나 시간이 지난 표라 하지 않음')
            return 1
        try:
            res, msg = deliver(w or Win(), job.get('room') or '', job.get('text') or '')
        except Exception as e:
            res, msg = 'unsure', str(e) if isinstance(e, Stop) else '컴퓨터 카톡을 다루다 멈췄습니다. 카톡방을 봐 주세요'
            log(f'오류: {type(e).__name__} {e}'[:200])
        log(f"{job.get('what') or '글'} → {res} {msg}")
        try:
            call(cfg, 'kakao_done_pc', {'p_id': tid, 'p_res': res, 'p_msg': msg}, 3)
        except Exception as e:
            log(f'결과 알리기 실패: {type(e).__name__}')
            say(f'{msg}\n(업무비서에는 결과를 알리지 못했습니다)')
        return 0 if res == 'sent' else 1
    finally:
        held.close()


def install(off=False):
    import winreg
    key = 'Software\\Classes\\' + SCHEME
    if off:
        for k in ('\\shell\\open\\command', '\\shell\\open', '\\shell', ''):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key + k)
            except FileNotFoundError:
                pass
        print('등록을 지웠습니다')
        return 0
    exe = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    if not os.path.exists(exe):
        print('pythonw.exe가 없습니다')
        return 1
    config()   # 설정이 읽히는지 먼저 봄
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as k:
        winreg.SetValueEx(k, '', 0, winreg.REG_SZ, 'URL:업무비서 카톡 전송')
        winreg.SetValueEx(k, 'URL Protocol', 0, winreg.REG_SZ, '')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key + '\\shell\\open\\command') as k:
        winreg.SetValueEx(k, '', 0, winreg.REG_SZ, f'"{exe}" "{os.path.abspath(__file__)}" "%1"')
    print('등록했습니다:', SCHEME)
    return 0


def check(room, w=None):
    w = w or Win()
    try:
        h, box = open_room(w, room)
        t = w.text(box)
        print(f"방 창 찾음: 창 {w.cls(h)}, 입력칸 {w.cls(box)}, {'비어 있음' if t == '' else '안내 글: ' + t if flat(t) in HOLDER else '쓰던 글 있음(' + str(len(t)) + '자)'}")
        return 0
    except Stop as e:
        print('안 됨:', e)
        return 1


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['--install'] or a[:1] == ['--uninstall']:
        sys.exit(install(a[0] == '--uninstall'))
    if a[:1] == ['--check'] and len(a) == 2:
        sys.exit(check(a[1]))
    sys.exit(run(a[0] if a else ''))
